-- Optional, shift-level milk quality readings. Null remains the explicit
-- "not measured" value so existing history and clients stay valid.
alter table public.milk_shifts
  add column fat_percent numeric(4,2),
  add column snf_percent numeric(4,2),
  add column lr numeric(4,2),
  add column temperature_c numeric(4,1),
  add constraint milk_shifts_fat_percent_check check (fat_percent is null or (fat_percent > 0 and fat_percent <= 15 and fat_percent = round(fat_percent, 2))),
  add constraint milk_shifts_snf_percent_check check (snf_percent is null or (snf_percent > 0 and snf_percent <= 20 and snf_percent = round(snf_percent, 2))),
  add constraint milk_shifts_lr_check check (lr is null or (lr > 0 and lr <= 50 and lr = round(lr, 2))),
  add constraint milk_shifts_temperature_c_check check (temperature_c is null or (temperature_c >= -5 and temperature_c <= 60 and temperature_c = round(temperature_c, 1)));

-- Replace the old arities rather than retaining ambiguous PostgREST overloads.
drop function public.save_milk_entry_with_dispositions(date,text,numeric,text,jsonb,jsonb,jsonb,timestamptz,text);
drop function public.correct_milk_entry_with_dispositions(date,text,numeric,text,jsonb,jsonb,jsonb,timestamptz,text,text);

create function public.save_milk_entry_with_dispositions(
  p_date date, p_shift text, p_total numeric, p_mode text,
  p_animals jsonb, p_deliveries jsonb, p_dispositions jsonb,
  p_expected_updated_at timestamptz, p_notes text,
  p_fat_percent numeric default null, p_snf_percent numeric default null,
  p_lr numeric default null, p_temperature_c numeric default null,
  p_clear_quality text[] default '{}'::text[]
) returns timestamptz language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_shift_id uuid;
  v_updated_at timestamptz;
  v_count integer;
  v_has_withdrawal boolean;
  v_held numeric := 0;
  v_existing public.milk_shifts%rowtype;
begin
  if coalesce(p_clear_quality, '{}'::text[]) <@ array['fat_percent','snf_percent','lr','temperature_c']::text[] is not true then
    raise exception 'MILK_QUALITY_INVALID' using errcode = 'P0001';
  end if;
  if (p_fat_percent is not null and (p_fat_percent <= 0 or p_fat_percent > 15 or p_fat_percent <> round(p_fat_percent,2)))
    or (p_snf_percent is not null and (p_snf_percent <= 0 or p_snf_percent > 20 or p_snf_percent <> round(p_snf_percent,2)))
    or (p_lr is not null and (p_lr <= 0 or p_lr > 50 or p_lr <> round(p_lr,2)))
    or (p_temperature_c is not null and (p_temperature_c < -5 or p_temperature_c > 60 or p_temperature_c <> round(p_temperature_c,1))) then
    raise exception 'MILK_QUALITY_INVALID' using errcode = 'P0001';
  end if;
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
    or (disposition_type = 'free' and coalesce(char_length(trim(recipient)),0) < 3 and coalesce(char_length(trim(note)),0) < 3)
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
      if exists (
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

  -- The checked save remains the authoritative guard for locks, dates, stale
  -- versions, receipts, stock and treatment hold allocation restrictions.
  v_updated_at := public.save_milk_entry_checked(p_date,p_shift,p_total,p_mode,p_animals,p_deliveries,p_expected_updated_at,p_notes);
  select * into v_existing from public.milk_shifts where milk_date=p_date and shift=p_shift for update;
  v_shift_id := v_existing.id;
  update public.milk_shifts set
    fat_percent = case when 'fat_percent' = any(coalesce(p_clear_quality, '{}'::text[])) then null else coalesce(p_fat_percent, v_existing.fat_percent) end,
    snf_percent = case when 'snf_percent' = any(coalesce(p_clear_quality, '{}'::text[])) then null else coalesce(p_snf_percent, v_existing.snf_percent) end,
    lr = case when 'lr' = any(coalesce(p_clear_quality, '{}'::text[])) then null else coalesce(p_lr, v_existing.lr) end,
    temperature_c = case when 'temperature_c' = any(coalesce(p_clear_quality, '{}'::text[])) then null else coalesce(p_temperature_c, v_existing.temperature_c) end
  where id=v_shift_id;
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

create function public.correct_milk_entry_with_dispositions(
  p_date date, p_shift text, p_total numeric, p_mode text,
  p_animals jsonb, p_deliveries jsonb, p_dispositions jsonb,
  p_expected_updated_at timestamptz, p_notes text, p_reason text,
  p_fat_percent numeric default null, p_snf_percent numeric default null,
  p_lr numeric default null, p_temperature_c numeric default null,
  p_clear_quality text[] default '{}'::text[]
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
  v_updated := public.save_milk_entry_with_dispositions(p_date,p_shift,p_total,p_mode,p_animals,p_deliveries,p_dispositions,p_expected_updated_at,p_notes,p_fat_percent,p_snf_percent,p_lr,p_temperature_c,p_clear_quality);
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

revoke all on function public.save_milk_entry_with_dispositions(date,text,numeric,text,jsonb,jsonb,jsonb,timestamptz,text,numeric,numeric,numeric,numeric,text[]) from public, anon, authenticated;
revoke all on function public.correct_milk_entry_with_dispositions(date,text,numeric,text,jsonb,jsonb,jsonb,timestamptz,text,text,numeric,numeric,numeric,numeric,text[]) from public, anon, authenticated;
grant execute on function public.save_milk_entry_with_dispositions(date,text,numeric,text,jsonb,jsonb,jsonb,timestamptz,text,numeric,numeric,numeric,numeric,text[]) to authenticated;
grant execute on function public.correct_milk_entry_with_dispositions(date,text,numeric,text,jsonb,jsonb,jsonb,timestamptz,text,text,numeric,numeric,numeric,numeric,text[]) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.save_milk_entry_with_dispositions(date,text,numeric,text,jsonb,jsonb,jsonb,timestamptz,text,numeric,numeric,numeric,numeric,text[]) to anon;
    grant execute on function public.correct_milk_entry_with_dispositions(date,text,numeric,text,jsonb,jsonb,jsonb,timestamptz,text,text,numeric,numeric,numeric,numeric,text[]) to anon;
  end if;
end $$;

-- Quality reporting remains a separate additive RPC contract, so established
-- daily-stock report consumers keep their current response shape.
create function public.milk_quality_daily(p_from date, p_to date)
returns table(
  report_date date, shift_count bigint,
  fat_coverage bigint, fat_percent numeric,
  snf_coverage bigint, snf_percent numeric,
  lr_coverage bigint, lr numeric,
  temperature_coverage bigint, temperature_avg_c numeric, temperature_min_c numeric, temperature_max_c numeric
) language sql stable security invoker set search_path = public, pg_temp as $$
  select s.milk_date, count(*)::bigint,
    count(*) filter (where s.fat_percent is not null)::bigint,
    round(sum(s.total_litres * s.fat_percent) filter (where s.fat_percent is not null) / nullif(sum(s.total_litres) filter (where s.fat_percent is not null),0),2),
    count(*) filter (where s.snf_percent is not null)::bigint,
    round(sum(s.total_litres * s.snf_percent) filter (where s.snf_percent is not null) / nullif(sum(s.total_litres) filter (where s.snf_percent is not null),0),2),
    count(*) filter (where s.lr is not null)::bigint,
    round(sum(s.total_litres * s.lr) filter (where s.lr is not null) / nullif(sum(s.total_litres) filter (where s.lr is not null),0),2),
    count(*) filter (where s.temperature_c is not null)::bigint,
    round(avg(s.temperature_c) filter (where s.temperature_c is not null),1),
    min(s.temperature_c) filter (where s.temperature_c is not null),
    max(s.temperature_c) filter (where s.temperature_c is not null)
  from public.milk_shifts s
  where s.milk_date between p_from and p_to
  group by s.milk_date order by s.milk_date;
$$;

create function public.milk_quality_summary(p_from date, p_to date)
returns table(
  shift_count bigint,
  fat_coverage bigint, fat_percent numeric,
  snf_coverage bigint, snf_percent numeric,
  lr_coverage bigint, lr numeric,
  temperature_coverage bigint, temperature_avg_c numeric, temperature_min_c numeric, temperature_max_c numeric
) language sql stable security invoker set search_path = public, pg_temp as $$
  select count(*)::bigint,
    count(*) filter (where s.fat_percent is not null)::bigint,
    round(sum(s.total_litres * s.fat_percent) filter (where s.fat_percent is not null) / nullif(sum(s.total_litres) filter (where s.fat_percent is not null),0),2),
    count(*) filter (where s.snf_percent is not null)::bigint,
    round(sum(s.total_litres * s.snf_percent) filter (where s.snf_percent is not null) / nullif(sum(s.total_litres) filter (where s.snf_percent is not null),0),2),
    count(*) filter (where s.lr is not null)::bigint,
    round(sum(s.total_litres * s.lr) filter (where s.lr is not null) / nullif(sum(s.total_litres) filter (where s.lr is not null),0),2),
    count(*) filter (where s.temperature_c is not null)::bigint,
    round(avg(s.temperature_c) filter (where s.temperature_c is not null),1),
    min(s.temperature_c) filter (where s.temperature_c is not null),
    max(s.temperature_c) filter (where s.temperature_c is not null)
  from public.milk_shifts s where s.milk_date between p_from and p_to;
$$;

revoke all on function public.milk_quality_daily(date,date), public.milk_quality_summary(date,date) from public, anon, authenticated;
grant execute on function public.milk_quality_daily(date,date), public.milk_quality_summary(date,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.milk_quality_daily(date,date), public.milk_quality_summary(date,date) to anon;
  end if;
end $$;
