-- Keep milk under a treatment withdrawal separate from sellable milk. The
-- entered dates come from the veterinarian or product label; the app does not
-- recommend or calculate medical treatment durations.
create table if not exists public.milk_withdrawal_periods (
  id uuid primary key default gen_random_uuid(),
  health_event_id uuid not null unique references public.health_events(id) on delete restrict,
  animal_id uuid not null references public.animals(id) on delete restrict,
  starts_on date not null,
  until_date date not null,
  voided_at timestamptz,
  void_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check (version > 0),
  constraint milk_withdrawal_dates_check check (until_date >= starts_on),
  constraint milk_withdrawal_void_reason_check check (
    (voided_at is null and void_reason is null) or
    (voided_at is not null and void_reason is not null and length(trim(void_reason)) between 3 and 500)
  )
);
create index if not exists milk_withdrawal_animal_dates_idx
  on public.milk_withdrawal_periods(animal_id, starts_on, until_date)
  where voided_at is null;
drop trigger if exists subscription_write_guard on public.milk_withdrawal_periods;
create trigger subscription_write_guard before insert or update or delete on public.milk_withdrawal_periods
  for each row execute function private.guard_subscription_write();

alter table public.milk_withdrawal_periods enable row level security;
drop policy if exists owner_all on public.milk_withdrawal_periods;
create policy owner_all on public.milk_withdrawal_periods for all to authenticated
  using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
revoke all on public.milk_withdrawal_periods from public, anon, authenticated;
grant select on public.milk_withdrawal_periods to authenticated;
drop policy if exists demo_read on public.milk_withdrawal_periods;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    create policy demo_read on public.milk_withdrawal_periods for select to anon
      using ((select private.demo_access_enabled()));
    grant select on public.milk_withdrawal_periods to anon;
  end if;
end $$;

create table if not exists public.milk_withdrawal_audit (
  id uuid primary key default gen_random_uuid(),
  withdrawal_id uuid not null references public.milk_withdrawal_periods(id) on delete restrict,
  actor_id uuid default auth.uid(),
  changed_at timestamptz not null default now(),
  reason text not null check (length(trim(reason)) between 3 and 500),
  before_row jsonb,
  after_row jsonb not null
);
create index if not exists milk_withdrawal_audit_period_idx
  on public.milk_withdrawal_audit(withdrawal_id, changed_at desc);
drop trigger if exists subscription_write_guard on public.milk_withdrawal_audit;
create trigger subscription_write_guard before insert or update or delete on public.milk_withdrawal_audit
  for each row execute function private.guard_subscription_write();
alter table public.milk_withdrawal_audit enable row level security;
drop policy if exists owner_read on public.milk_withdrawal_audit;
create policy owner_read on public.milk_withdrawal_audit for select to authenticated
  using ((select private.is_app_owner()));
revoke all on public.milk_withdrawal_audit from public, anon, authenticated;
grant select on public.milk_withdrawal_audit to authenticated;

-- A generated withheld disposition participates in the existing chiller
-- balance ledger while remaining distinct from sale, charity, farm use, and
-- wastage. It is written only by checked database functions.
alter table public.milk_dispositions
  drop constraint if exists milk_dispositions_disposition_type_check,
  drop constraint if exists milk_dispositions_category_check,
  drop constraint if exists milk_dispositions_check;
alter table public.milk_dispositions
  add constraint milk_dispositions_disposition_type_check
    check (disposition_type in ('free','internal','wastage','withheld')),
  add constraint milk_dispositions_category_check check (
    (disposition_type = 'free' and category in ('employee','friend','guest','charity','other')) or
    (disposition_type = 'internal' and category in ('owner_home','farm_use')) or
    (disposition_type = 'wastage' and category in ('spillage','spoiled','other')) or
    (disposition_type = 'withheld' and category = 'treatment_withdrawal')
  );

create or replace function public.reconcile_milk_withdrawal_dispositions(p_from date, p_to date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_shift record;
  v_hold numeric;
  v_opening numeric;
  v_allocated numeric;
  v_active boolean;
  v_until date;
  v_shift_id uuid;
begin
  if p_from is null or p_to is null or p_to < p_from then raise exception 'MILK_WITHDRAWAL_DATES_INVALID'; end if;
  for v_shift in
    select s.id, s.milk_date, s.shift, s.mode, s.total_litres
    from public.milk_shifts s where s.milk_date between p_from and p_to
    order by s.milk_date, case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end
    for update
  loop
    select exists (
      select 1 from public.milk_withdrawal_periods w
      where w.voided_at is null and w.starts_on <= v_shift.milk_date and w.until_date >= v_shift.milk_date
    ), max(w.until_date)
    into v_active, v_until
    from public.milk_withdrawal_periods w
    where w.voided_at is null and w.starts_on <= v_shift.milk_date and w.until_date >= v_shift.milk_date;
    if v_active and v_shift.mode = 'total' then
      v_hold := v_shift.total_litres;
    elsif v_active then
      select coalesce(sum(am.litres),0) into v_hold
      from public.animal_milk am where am.shift_id = v_shift.id and exists (
        select 1 from public.milk_withdrawal_periods w
        where w.animal_id = am.animal_id and w.voided_at is null
          and w.starts_on <= v_shift.milk_date and w.until_date >= v_shift.milk_date
      );
    else
      v_hold := 0;
    end if;
    select coalesce(sum(movement_litres),0) into v_opening from (
      select s.total_litres movement_litres from public.milk_shifts s
      where s.milk_date < v_shift.milk_date or (s.milk_date=v_shift.milk_date
        and case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end
          < case v_shift.shift when 'morning' then 1 when 'noon' then 2 else 3 end)
      union all
      select -d.litres from public.milk_deliveries d
      where d.delivery_date < v_shift.milk_date or (d.delivery_date=v_shift.milk_date
        and case d.shift when 'morning' then 1 when 'noon' then 2 else 3 end
          < case v_shift.shift when 'morning' then 1 when 'noon' then 2 else 3 end)
      union all
      select -d.litres from public.milk_dispositions d
      left join public.milk_shifts s on s.id=d.shift_id
      where d.milk_date < v_shift.milk_date or (d.milk_date=v_shift.milk_date and d.shift_id is not null
        and case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end
          < case v_shift.shift when 'morning' then 1 when 'noon' then 2 else 3 end)
    ) prior_stock;
    select coalesce((select sum(d.litres) from public.milk_deliveries d
                     where d.delivery_date=v_shift.milk_date and d.shift=v_shift.shift),0)
         + coalesce((select sum(d.litres) from public.milk_dispositions d
                     where d.shift_id=v_shift.id and d.disposition_type <> 'withheld'),0)
      into v_allocated;
    if v_allocated > v_opening + v_shift.total_litres - v_hold then
      raise exception 'MILK_WITHDRAWAL_ALLOCATION_CONFLICT'
        using errcode = 'P0001', detail = v_shift.milk_date::text || ' ' || v_shift.shift;
    end if;
    delete from public.milk_dispositions where shift_id=v_shift.id and disposition_type='withheld';
    if v_hold > 0 then
      insert into public.milk_dispositions(milk_date,shift_id,disposition_type,category,litres,note)
      values(v_shift.milk_date,v_shift.id,'withheld','treatment_withdrawal',v_hold,
        'Vet/label milk withdrawal hold through ' || to_char(v_until,'YYYY-MM-DD'));
    end if;
  end loop;
end $$;
revoke all on function public.reconcile_milk_withdrawal_dispositions(date,date) from public, anon, authenticated;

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
  if p_withdrawal_until is null and p_withdrawal_starts_on is not null
     or p_withdrawal_until is not null and p_kind <> 'treatment' then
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
      values(v_withdrawal_id,auth.uid(),'Treatment withdrawal period recorded',null,v_after);
    perform public.reconcile_milk_withdrawal_dispositions(v_starts,p_withdrawal_until);
  end if;
  return v_event_id;
end $$;

create or replace function public.correct_milk_withdrawal(
  p_withdrawal_id uuid, p_expected_version integer, p_starts_on date,
  p_until_date date, p_void boolean, p_reason text
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_period public.milk_withdrawal_periods%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_from date;
  v_to date;
  v_event_date date;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_expected_version is null or p_reason is null or length(trim(p_reason)) not between 3 and 500 then
    raise exception 'MILK_WITHDRAWAL_CORRECTION_REASON' using errcode = 'P0001';
  end if;
  select * into v_period from public.milk_withdrawal_periods where id=p_withdrawal_id for update;
  if v_period.id is null or v_period.version <> p_expected_version then
    raise exception 'MILK_WITHDRAWAL_STALE' using errcode = 'P0001';
  end if;
  select event_date into v_event_date from public.health_events where id=v_period.health_event_id;
  if not p_void and (p_starts_on is null or p_until_date is null or v_event_date is null
     or p_starts_on < v_event_date or p_until_date < p_starts_on
     or p_starts_on > public.farm_today() or p_until_date > public.farm_today() + 3650) then
    raise exception 'MILK_WITHDRAWAL_DATES_INVALID' using errcode = 'P0001';
  end if;
  v_before := to_jsonb(v_period);
  v_from := least(v_period.starts_on, coalesce(p_starts_on,v_period.starts_on));
  v_to := greatest(v_period.until_date, coalesce(p_until_date,v_period.until_date));
  if exists (
    select 1 from public.month_locks ml
    where ml.month >= date_trunc('month', v_from)::date
      and ml.month <= date_trunc('month', v_to)::date
  ) then
    raise exception 'MONTH_LOCKED' using errcode = 'P0001';
  end if;
  update public.milk_withdrawal_periods
  set starts_on=case when p_void then starts_on else p_starts_on end,
      until_date=case when p_void then until_date else p_until_date end,
      voided_at=case when p_void then clock_timestamp() else null end,
      void_reason=case when p_void then trim(p_reason) else null end,
      updated_by=auth.uid(), updated_at=clock_timestamp(), version=version+1
  where id=p_withdrawal_id returning * into v_period;
  v_after := to_jsonb(v_period);
  insert into public.milk_withdrawal_audit(withdrawal_id,actor_id,reason,before_row,after_row)
    values(p_withdrawal_id,auth.uid(),trim(p_reason),v_before,v_after);
  perform public.reconcile_milk_withdrawal_dispositions(v_from,v_to);
  return v_period.version;
end $$;

create or replace function public.milk_withdrawal_animals(p_date date)
returns table(animal_id uuid, tag text, name text, withdrawal_until date, period_count bigint)
language sql stable security invoker set search_path = public, pg_temp as $$
  select a.id,a.tag,a.name,max(w.until_date),count(*)
  from public.milk_withdrawal_periods w join public.animals a on a.id=w.animal_id
  where p_date is not null and w.voided_at is null and w.starts_on <= p_date and w.until_date >= p_date
  group by a.id,a.tag,a.name order by a.tag
$$;

create or replace function public.milk_withdrawal_report_distribution(p_from date, p_to date)
returns table(report_date date, milk_shift text, withheld_litres numeric, held_animals jsonb)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  perform public.assert_report_period(p_from,p_to);
  return query
  select s.milk_date,s.shift,max(d.litres),
    case when s.mode='total' then jsonb_build_array(jsonb_build_object('tag','All shift production','litres',d.litres,
        'until',(select max(w.until_date) from public.milk_withdrawal_periods w
          where w.voided_at is null and w.starts_on <= s.milk_date and w.until_date >= s.milk_date)))
      else coalesce(jsonb_agg(jsonb_build_object('tag',a.tag,'litres',am.litres,'until',w.until_date)
        order by a.tag) filter (where am.animal_id is not null),'[]'::jsonb) end
  from public.milk_dispositions d
  join public.milk_shifts s on s.id=d.shift_id
  left join public.animal_milk am on am.shift_id=s.id and exists (
    select 1 from public.milk_withdrawal_periods p
    where p.animal_id=am.animal_id and p.voided_at is null
      and p.starts_on <= s.milk_date and p.until_date >= s.milk_date
  )
  left join public.animals a on a.id=am.animal_id
  left join lateral (
    select max(p.until_date) until_date from public.milk_withdrawal_periods p
    where p.animal_id=am.animal_id and p.voided_at is null
      and p.starts_on <= s.milk_date and p.until_date >= s.milk_date
  ) w on true
  where d.disposition_type='withheld' and s.milk_date between p_from and p_to
  group by s.milk_date,s.shift,s.mode,d.litres
  order by s.milk_date,case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end;
end $$;

create or replace function public.save_milk_entry_with_dispositions(
  p_date date, p_shift text, p_total numeric, p_mode text,
  p_animals jsonb, p_deliveries jsonb, p_dispositions jsonb,
  p_expected_updated_at timestamptz, p_notes text
) returns timestamptz language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_shift_id uuid;
  v_updated_at timestamptz;
  v_count integer;
  v_has_withdrawal boolean;
  v_held numeric := 0;
begin
  if jsonb_typeof(p_dispositions) is distinct from 'array' then
    raise exception 'MILK_DISPOSITION_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_dispositions) d
      where jsonb_typeof(d) <> 'object' or d->>'disposition_type' is null or d->>'category' is null or d->>'litres' is null) then
    raise exception 'MILK_DISPOSITION_INVALID' using errcode = 'P0001';
  end if;
  select count(*) into v_count from jsonb_to_recordset(p_dispositions) as d(disposition_type text, category text, litres numeric, recipient text, note text)
  where litres is null or litres <= 0 or litres > 5000 or litres <> round(litres,2)
    or (disposition_type = 'free' and category not in ('employee','friend','guest','charity','other'))
    or (disposition_type = 'internal' and category not in ('owner_home','farm_use'))
    or (disposition_type = 'wastage' and category not in ('spillage','spoiled','other'))
    or disposition_type not in ('free','internal','wastage')
    or (disposition_type = 'wastage' and char_length(trim(coalesce(note,''))) not between 3 and 500)
    or (disposition_type = 'free' and
      coalesce(char_length(trim(recipient)),0) < 3 and coalesce(char_length(trim(note)),0) < 3)
    or (recipient is not null and char_length(trim(recipient)) > 200)
    or (note is not null and char_length(trim(note)) > 500);
  if v_count > 0 then raise exception 'MILK_DISPOSITION_INVALID' using errcode = 'P0001'; end if;
  select exists (select 1 from public.milk_withdrawal_periods w
    where w.voided_at is null and w.starts_on <= p_date and w.until_date >= p_date)
    into v_has_withdrawal;
  if v_has_withdrawal then
    if p_mode = 'total' then
      v_held := p_total;
    else
      if p_date = public.farm_today() and exists (
        select 1 from public.milk_withdrawal_animals(p_date) w
        join public.animals a on a.id=w.animal_id
        where a.life_status='active' and a.milking_status='milking'
          and not exists (select 1 from jsonb_to_recordset(p_animals) as x(animal_id uuid, litres numeric) where x.animal_id=w.animal_id)
      ) then
        raise exception 'MILK_WITHDRAWAL_ANIMAL_ENTRY_REQUIRED' using errcode = 'P0001';
      end if;
      select coalesce(sum(x.litres),0) into v_held
      from jsonb_to_recordset(p_animals) as x(animal_id uuid, litres numeric)
      where exists (select 1 from public.milk_withdrawal_periods w
        where w.animal_id=x.animal_id and w.voided_at is null
          and w.starts_on <= p_date and w.until_date >= p_date);
    end if;
  end if;
  v_updated_at := public.save_milk_entry_checked(p_date,p_shift,p_total,p_mode,p_animals,p_deliveries,p_expected_updated_at,p_notes);
  select id into v_shift_id from public.milk_shifts where milk_date=p_date and shift=p_shift;
  delete from public.milk_dispositions where shift_id=v_shift_id;
  insert into public.milk_dispositions(milk_date,shift_id,disposition_type,category,litres,recipient,note)
    select p_date,v_shift_id,d.disposition_type,d.category,d.litres,
      nullif(trim(d.recipient),''),nullif(trim(d.note),'')
    from jsonb_to_recordset(p_dispositions) as d(disposition_type text,category text,litres numeric,recipient text,note text);
  if v_held > 0 then
    insert into public.milk_dispositions(milk_date,shift_id,disposition_type,category,litres,note)
      values(p_date,v_shift_id,'withheld','treatment_withdrawal',v_held,
        'Treatment withdrawal milk held; sale resumes after ' ||
          to_char((select max(until_date) from public.milk_withdrawal_periods w
            where w.voided_at is null and w.starts_on <= p_date and w.until_date >= p_date),'YYYY-MM-DD'));
  end if;
  select updated_at into v_updated_at from public.milk_shifts where id=v_shift_id;
  return v_updated_at;
end $$;

create or replace function public.correct_milk_entry_with_dispositions(
  p_date date, p_shift text, p_total numeric, p_mode text,
  p_animals jsonb, p_deliveries jsonb, p_dispositions jsonb,
  p_expected_updated_at timestamptz, p_notes text, p_reason text
) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_shift public.milk_shifts%rowtype; v_before jsonb; v_after jsonb; v_updated timestamptz;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or length(trim(coalesce(p_reason,''))) not between 3 and 500 then
    raise exception 'MILK_CORRECTION_REASON' using errcode = 'P0001';
  end if;
  select * into v_shift from public.milk_shifts where milk_date=p_date and shift=p_shift for update;
  if v_shift.id is null or v_shift.updated_at is distinct from p_expected_updated_at then
    raise exception 'MILK_STALE: yeh shift badal chuki hai' using errcode = 'P0001';
  end if;
  select jsonb_build_object(
    'shift',to_jsonb(v_shift),
    'animals',coalesce((select jsonb_agg(to_jsonb(a) order by a.animal_id) from public.animal_milk a where a.shift_id=v_shift.id),'[]'::jsonb),
    'deliveries',coalesce((select jsonb_agg(to_jsonb(d) order by d.customer_id) from public.milk_deliveries d where d.delivery_date=p_date and d.shift=p_shift),'[]'::jsonb),
    'dispositions',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from public.milk_dispositions d where d.shift_id=v_shift.id),'[]'::jsonb)
  ) into v_before;
  v_updated := public.save_milk_entry_with_dispositions(p_date,p_shift,p_total,p_mode,p_animals,p_deliveries,p_dispositions,p_expected_updated_at,p_notes);
  select jsonb_build_object(
    'shift',to_jsonb(s),
    'animals',coalesce((select jsonb_agg(to_jsonb(a) order by a.animal_id) from public.animal_milk a where a.shift_id=s.id),'[]'::jsonb),
    'deliveries',coalesce((select jsonb_agg(to_jsonb(d) order by d.customer_id) from public.milk_deliveries d where d.delivery_date=p_date and d.shift=p_shift),'[]'::jsonb),
    'dispositions',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from public.milk_dispositions d where d.shift_id=s.id),'[]'::jsonb)
  ) into v_after from public.milk_shifts s where s.id=v_shift.id;
  insert into private.milk_entry_audit(shift_id,milk_date,shift,before_row,after_row,reason,actor_id)
    values(v_shift.id,p_date,p_shift,v_before,v_after,trim(p_reason),auth.uid());
  return v_updated;
end $$;

revoke all on function public.record_treatment_withdrawal_event(uuid,date,text,text,numeric,date,uuid,uuid,text,text,text,text,text,text,text,text,text,text,date,date,date,date) from public, anon;
grant execute on function public.record_treatment_withdrawal_event(uuid,date,text,text,numeric,date,uuid,uuid,text,text,text,text,text,text,text,text,text,text,date,date,date,date) to authenticated;
revoke all on function public.correct_milk_withdrawal(uuid,integer,date,date,boolean,text) from public, anon, authenticated;
grant execute on function public.correct_milk_withdrawal(uuid,integer,date,date,boolean,text) to authenticated;
revoke all on function public.milk_withdrawal_animals(date), public.milk_withdrawal_report_distribution(date,date) from public, anon, authenticated;
grant execute on function public.milk_withdrawal_animals(date), public.milk_withdrawal_report_distribution(date,date) to authenticated;
revoke all on function public.record_treatment_withdrawal_event(uuid,date,text,text,numeric,date,uuid,uuid,text,text,text,text,text,text,text,text,text,text,date,date,date,date) from public, anon;
drop policy if exists demo_read on public.milk_withdrawal_audit;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.record_treatment_withdrawal_event(uuid,date,text,text,numeric,date,uuid,uuid,text,text,text,text,text,text,text,text,text,text,date,date,date,date) to anon;
    grant execute on function public.correct_milk_withdrawal(uuid,integer,date,date,boolean,text) to anon;
    grant execute on function public.milk_withdrawal_animals(date), public.milk_withdrawal_report_distribution(date,date) to anon;
    create policy demo_read on public.milk_withdrawal_audit for select to anon
      using ((select private.demo_access_enabled()));
    grant select on public.milk_withdrawal_audit to anon;
  end if;
end $$;

create or replace function public.trg_milk_distribution_allocation_check()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_date date;
  v_shift text;
  v_total numeric;
  v_allocated numeric;
  v_required_hold numeric;
  v_saved_hold numeric;
  v_mode text;
  v_shift_id uuid;
  v_any_hold boolean;
  v_opening numeric;
begin
  -- Serialize this check with the daily chiller guard and any concurrent
  -- treatment-period reconciliation so a sale cannot race a new milk hold.
  perform pg_advisory_xact_lock(59429, 1);
  if tg_table_name = 'milk_shifts' then
    if tg_op = 'DELETE' then v_date := old.milk_date; v_shift := old.shift;
    else v_date := new.milk_date; v_shift := new.shift; end if;
  elsif tg_table_name = 'milk_deliveries' then
    if tg_op = 'DELETE' then v_date := old.delivery_date; v_shift := old.shift;
    else v_date := new.delivery_date; v_shift := new.shift; end if;
  elsif tg_table_name = 'animal_milk' then
    if tg_op = 'DELETE' then v_shift_id := old.shift_id;
    else v_shift_id := new.shift_id; end if;
    select milk_date, shift into v_date, v_shift from public.milk_shifts where id=v_shift_id;
    if v_date is null then return null; end if;
  else
    if tg_op = 'DELETE' then
      if old.shift_id is null then return null; end if;
      v_date := old.milk_date; v_shift_id := old.shift_id;
    else
      if new.shift_id is null then return null; end if;
      v_date := new.milk_date; v_shift_id := new.shift_id;
    end if;
    select shift into v_shift from public.milk_shifts where id=v_shift_id;
  end if;
  select id,total_litres,mode into v_shift_id,v_total,v_mode
    from public.milk_shifts where milk_date=v_date and shift=v_shift;
  if v_total is null then return null; end if;
  select exists (select 1 from public.milk_withdrawal_periods w
    where w.voided_at is null and w.starts_on<=v_date and w.until_date>=v_date) into v_any_hold;
  if v_any_hold and v_mode='total' then
    v_required_hold := v_total;
  elsif v_any_hold then
    select coalesce(sum(am.litres),0) into v_required_hold from public.animal_milk am
      where am.shift_id=v_shift_id and exists (select 1 from public.milk_withdrawal_periods w
        where w.animal_id=am.animal_id and w.voided_at is null and w.starts_on<=v_date and w.until_date>=v_date);
  else
    v_required_hold := 0;
  end if;
  select coalesce(sum(litres),0) into v_saved_hold from public.milk_dispositions
    where shift_id=v_shift_id and disposition_type='withheld';
  if v_saved_hold <> v_required_hold then raise exception 'MILK_WITHDRAWAL_HOLD_MISMATCH' using errcode='P0001'; end if;
  select coalesce(sum(movement_litres),0) into v_opening from (
    select s.total_litres movement_litres from public.milk_shifts s
    where s.milk_date < v_date or (s.milk_date=v_date
      and case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end
        < case v_shift when 'morning' then 1 when 'noon' then 2 else 3 end)
    union all
    select -d.litres from public.milk_deliveries d
    where d.delivery_date < v_date or (d.delivery_date=v_date
      and case d.shift when 'morning' then 1 when 'noon' then 2 else 3 end
        < case v_shift when 'morning' then 1 when 'noon' then 2 else 3 end)
    union all
    select -d.litres from public.milk_dispositions d
    left join public.milk_shifts s on s.id=d.shift_id
    where d.milk_date < v_date or (d.milk_date=v_date and d.shift_id is not null
      and case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end
        < case v_shift when 'morning' then 1 when 'noon' then 2 else 3 end)
  ) prior_stock;
  select coalesce((select sum(litres) from public.milk_deliveries where delivery_date=v_date and shift=v_shift),0)
       + coalesce((select sum(litres) from public.milk_dispositions where shift_id=v_shift_id and disposition_type <> 'withheld'),0)
    into v_allocated;
  if v_allocated > v_opening+v_total-v_required_hold then raise exception 'MILK_WITHDRAWAL_ALLOCATION_BLOCKED' using errcode='P0001'; end if;
  return null;
end $$;

-- Reinstall the final-state check on every table that can change production,
-- animal attribution, sales, or non-sale allocations. Earlier chiller carry-
-- forward migrations removed the former per-shift distribution triggers.
drop trigger if exists milk_shift_distribution_check on public.milk_shifts;
drop trigger if exists milk_delivery_distribution_check on public.milk_deliveries;
drop trigger if exists milk_disposition_distribution_check on public.milk_dispositions;
drop trigger if exists milk_animal_withdrawal_distribution_check on public.animal_milk;
create constraint trigger milk_shift_distribution_check after insert or update or delete on public.milk_shifts
  deferrable initially deferred for each row execute function public.trg_milk_distribution_allocation_check();
create constraint trigger milk_delivery_distribution_check after insert or update or delete on public.milk_deliveries
  deferrable initially deferred for each row execute function public.trg_milk_distribution_allocation_check();
create constraint trigger milk_disposition_distribution_check after insert or update or delete on public.milk_dispositions
  deferrable initially deferred for each row execute function public.trg_milk_distribution_allocation_check();
create constraint trigger milk_animal_withdrawal_distribution_check after insert or update or delete on public.animal_milk
  deferrable initially deferred for each row execute function public.trg_milk_distribution_allocation_check();

revoke all on function public.milk_withdrawal_report_distribution(date,date) from public,anon,authenticated;
grant execute on function public.milk_withdrawal_report_distribution(date,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant execute on function public.milk_withdrawal_report_distribution(date,date) to anon;
  end if;
end $$;
