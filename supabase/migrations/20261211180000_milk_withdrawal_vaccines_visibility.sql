-- Milk withdrawal can be recorded for medicine, vaccine, or deworming events.
-- Keep the entered dates authoritative; this database function gives no
-- veterinary advice or automatic duration.
create or replace function public.record_treatment_withdrawal_event(
  p_animal_id uuid, p_event_date date, p_kind text, p_title text,
  p_cost numeric, p_next_due_date date, p_category_id uuid, p_account_id uuid,
  p_medicine text, p_vet text, p_notes text, p_symptoms text, p_diagnosis text,
  p_severity text, p_current_condition text, p_medicine_type text, p_dosage text,
  p_route text, p_treatment_start_date date, p_treatment_end_date date,
  p_withdrawal_starts_on date, p_withdrawal_until date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_event_id uuid;
  v_withdrawal_id uuid;
  v_starts date;
  v_after jsonb;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if (p_withdrawal_until is null and p_withdrawal_starts_on is not null)
     or (p_withdrawal_until is not null and p_kind not in ('treatment','vaccine','deworming')) then
    raise exception 'MILK_WITHDRAWAL_DATES_INVALID' using errcode = 'P0001';
  end if;
  v_starts := coalesce(p_withdrawal_starts_on, p_event_date);
  if p_withdrawal_until is not null and (p_event_date is null or v_starts is null
     or v_starts < p_event_date or p_withdrawal_until < v_starts
     or v_starts > public.farm_today() or p_withdrawal_until > public.farm_today() + 3650) then
    raise exception 'MILK_WITHDRAWAL_DATES_INVALID' using errcode = 'P0001';
  end if;
  if p_withdrawal_until is not null and exists (
    select 1 from public.month_locks ml
    where ml.month >= date_trunc('month', v_starts)::date
      and ml.month <= date_trunc('month', p_withdrawal_until)::date
  ) then
    raise exception 'MONTH_LOCKED' using errcode = 'P0001';
  end if;
  v_event_id := public.record_detailed_health_event(
    p_animal_id,p_event_date,p_kind,p_title,p_cost,p_next_due_date,p_category_id,p_account_id,
    p_medicine,p_vet,p_notes,p_symptoms,p_diagnosis,p_severity,p_current_condition,
    p_medicine_type,p_dosage,p_route,p_treatment_start_date,p_treatment_end_date
  );
  if p_withdrawal_until is not null then
    insert into public.milk_withdrawal_periods(health_event_id,animal_id,starts_on,until_date)
      values(v_event_id,p_animal_id,v_starts,p_withdrawal_until)
      returning id into v_withdrawal_id;
    select to_jsonb(w) into v_after from public.milk_withdrawal_periods w where w.id=v_withdrawal_id;
    insert into public.milk_withdrawal_audit(withdrawal_id,actor_id,reason,before_row,after_row)
      values(v_withdrawal_id,auth.uid(),case when p_kind='treatment' then 'Treatment withdrawal period recorded'
        else initcap(p_kind) || ' milk withdrawal period recorded' end,null,v_after);
    perform public.reconcile_milk_withdrawal_dispositions(v_starts,p_withdrawal_until);
  end if;
  return v_event_id;
end $$;

-- A small public-safe overview powers the dashboard and herd badges. It returns
-- only active animal identity and expiry, never clinical details.
create or replace function public.milk_withdrawal_overview(p_date date)
returns table(animal_id uuid, tag text, name text, withdrawal_until date)
language sql stable security invoker set search_path = public, pg_temp as $$
  select a.id, a.tag, a.name, max(w.until_date)
  from public.milk_withdrawal_periods w
  join public.animals a on a.id = w.animal_id
  where p_date is not null
    and a.life_status = 'active'
    and w.voided_at is null
    and w.starts_on <= p_date
    and w.until_date >= p_date
  group by a.id, a.tag, a.name
  order by a.tag
$$;
revoke all on function public.milk_withdrawal_overview(date) from public, anon, authenticated;
grant execute on function public.milk_withdrawal_overview(date) to authenticated;
do $$ begin
  if private.demo_access_enabled() then
    grant execute on function public.milk_withdrawal_overview(date) to anon;
  end if;
end $$;

-- Include the source event category in the held-animal report payload so the
-- on-screen table and exports distinguish treatment, vaccine, and deworming.
create or replace function public.milk_withdrawal_report_distribution(p_from date, p_to date)
returns table(report_date date, milk_shift text, withheld_litres numeric, held_animals jsonb)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  perform public.assert_report_period(p_from,p_to);
  return query
  select s.milk_date, s.shift, max(d.litres),
    case when s.mode = 'total' then jsonb_build_array(jsonb_build_object(
      'tag','All shift production', 'litres',d.litres,
      'until',(select max(w.until_date) from public.milk_withdrawal_periods w
        where w.voided_at is null and w.starts_on <= s.milk_date and w.until_date >= s.milk_date),
      'event_types',(select coalesce(jsonb_agg(distinct he.kind order by he.kind),'[]'::jsonb)
        from public.milk_withdrawal_periods w join public.health_events he on he.id=w.health_event_id
        where w.voided_at is null and w.starts_on <= s.milk_date and w.until_date >= s.milk_date)
    )) else coalesce(jsonb_agg(jsonb_build_object(
      'tag',a.tag,'litres',am.litres,'until',w.until_date,'event_types',w.event_types
    ) order by a.tag) filter (where am.animal_id is not null),'[]'::jsonb) end
  from public.milk_dispositions d
  join public.milk_shifts s on s.id=d.shift_id
  left join public.animal_milk am on am.shift_id=s.id and exists (
    select 1 from public.milk_withdrawal_periods p
    where p.animal_id=am.animal_id and p.voided_at is null
      and p.starts_on <= s.milk_date and p.until_date >= s.milk_date
  )
  left join public.animals a on a.id=am.animal_id
  left join lateral (
    select max(p.until_date) until_date,
      coalesce(jsonb_agg(distinct he.kind order by he.kind),'[]'::jsonb) event_types
    from public.milk_withdrawal_periods p
    join public.health_events he on he.id=p.health_event_id
    where p.animal_id=am.animal_id and p.voided_at is null
      and p.starts_on <= s.milk_date and p.until_date >= s.milk_date
  ) w on true
  where d.disposition_type='withheld' and s.milk_date between p_from and p_to
  group by s.milk_date,s.shift,s.mode,d.litres
  order by s.milk_date,case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end;
end $$;
