-- Withdrawal periods cannot begin before the treatment record they belong to.
-- Keep this guard in the database as well as the form so RPC callers cannot
-- create a milk hold that predates its health event.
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
