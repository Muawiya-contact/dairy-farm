-- Company delivery prices are snapshots for reconciliation only. The company
-- slip remains the single receivable, and each slip can be settled once.

-- Preserve the readings used to price a delivery so later edits to a shift's
-- quality fields cannot rewrite an old company's printed statement.
alter table public.milk_deliveries
  add column company_fat_percent numeric(4,2),
  add column company_snf_percent numeric(4,2),
  add column company_lr numeric(5,2),
  add constraint milk_deliveries_company_fat_check check (
    company_fat_percent is null or (company_fat_percent > 0 and company_fat_percent <= 15)
  ),
  add constraint milk_deliveries_company_snf_check check (
    company_snf_percent is null or (company_snf_percent > 0 and company_snf_percent <= 20)
  ),
  add constraint milk_deliveries_company_lr_check check (
    company_lr is null or (company_lr > 0 and company_lr <= 50)
  );

create table public.company_rate_bands (
  id uuid primary key default gen_random_uuid(),
  rate_id uuid not null references public.customer_rates(id) on delete cascade,
  metric text not null check (metric in ('fat_percent', 'snf_percent', 'lr')),
  min_value numeric(6,2) not null,
  max_value numeric(6,2) not null,
  adjustment_per_litre numeric(10,2) not null,
  created_at timestamptz not null default now(),
  constraint company_rate_band_range check (
    min_value >= 0 and max_value > min_value and
    ((metric = 'fat_percent' and max_value <= 15) or
     (metric = 'snf_percent' and max_value <= 20) or
     (metric = 'lr' and max_value <= 50))
  ),
  constraint company_rate_band_adjustment check (abs(adjustment_per_litre) <= 1000000)
);
create index company_rate_bands_rate_metric_idx on public.company_rate_bands(rate_id, metric, min_value);
alter table public.company_rate_bands enable row level security;
create policy company_rate_bands_owner_all on public.company_rate_bands for all to authenticated
  using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
revoke all on public.company_rate_bands from public, anon;
grant select, insert, update, delete on public.company_rate_bands to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select, insert, update, delete on public.company_rate_bands to anon;
    create policy company_rate_bands_demo_all on public.company_rate_bands for all to anon
      using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
  end if;
end $$;
create trigger subscription_write_guard before insert or update or delete on public.company_rate_bands
  for each row execute function private.guard_subscription_write();

-- A rate row defines [effective_from, next effective_from). Bands can only
-- change before that schedule has been used by a saved company delivery.
create or replace function public.trg_company_rate_band_guard()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_rate_id uuid := coalesce(new.rate_id, old.rate_id); v_customer uuid; v_from date; v_to date;
begin
  if tg_op = 'UPDATE' and new.rate_id is distinct from old.rate_id then
    raise exception 'COMPANY_RATE_BAND_IDENTITY_IMMUTABLE' using errcode = 'P0001';
  end if;
  select customer_id, effective_from into v_customer, v_from
    from public.customer_rates where id = v_rate_id for update;
  if not found then raise exception 'COMPANY_RATE_NOT_FOUND' using errcode = 'P0001'; end if;
  select min(effective_from) into v_to from public.customer_rates
    where customer_id = v_customer and effective_from > v_from;
  if exists (select 1 from public.month_locks
      where month = date_trunc('month', v_from)::date) then
    raise exception 'COMPANY_RATE_MONTH_LOCKED' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.milk_deliveries d where d.customer_id = v_customer and d.rate is not null
      and d.delivery_date >= v_from and (v_to is null or d.delivery_date < v_to)) then
    raise exception 'COMPANY_RATE_ALREADY_USED' using errcode = 'P0001';
  end if;
  if tg_op <> 'DELETE' and exists (
    select 1 from public.company_rate_bands b
    where b.rate_id = v_rate_id and b.metric = new.metric and b.id <> coalesce(new.id, old.id)
      and numrange(b.min_value, b.max_value, '[)') && numrange(new.min_value, new.max_value, '[)')
  ) then
    raise exception 'COMPANY_RATE_BAND_OVERLAP' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger company_rate_band_guard before insert or update or delete on public.company_rate_bands
  for each row execute function public.trg_company_rate_band_guard();

create function public.trg_company_rate_month_lock()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_kind text; v_day date;
begin
  if tg_op = 'DELETE' then v_day := old.effective_from; else v_day := new.effective_from; end if;
  if tg_op <> 'DELETE' then
    select kind into v_kind from public.customers where id = new.customer_id;
  else
    select kind into v_kind from public.customers where id = old.customer_id;
  end if;
  if v_kind = 'company' and exists (select 1 from public.month_locks
      where month = date_trunc('month', v_day)::date) then
    raise exception 'COMPANY_RATE_MONTH_LOCKED' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger company_rate_month_lock before insert or update or delete on public.customer_rates
  for each row execute function public.trg_company_rate_month_lock();

-- Keep an immutable owner-only audit trail for chart changes and settlements.
create table private.company_rate_chart_audit (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  rate_id uuid,
  entity text not null check (entity in ('rate', 'quality_band')),
  action text not null check (action in ('insert', 'update', 'delete')),
  before_row jsonb,
  after_row jsonb,
  actor_id uuid,
  changed_at timestamptz not null default clock_timestamp()
);
revoke all on private.company_rate_chart_audit from public, anon, authenticated;
create trigger subscription_write_guard before insert or update or delete on private.company_rate_chart_audit
  for each row execute function private.guard_subscription_write();

create function public.trg_company_rate_chart_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_rate_id uuid; v_customer uuid; v_before jsonb; v_after jsonb;
begin
  if tg_table_name = 'customer_rates' then
    if tg_op <> 'INSERT' then v_rate_id := old.id; v_customer := old.customer_id; v_before := to_jsonb(old); end if;
    if tg_op <> 'DELETE' then v_rate_id := new.id; v_customer := new.customer_id; v_after := to_jsonb(new); end if;
    if not exists (select 1 from public.customers where id = v_customer and kind = 'company') then
      return null;
    end if;
    insert into private.company_rate_chart_audit(customer_id, rate_id, entity, action, before_row, after_row, actor_id)
      values (v_customer, v_rate_id, 'rate', lower(tg_op), v_before, v_after, auth.uid());
  else
    if tg_op <> 'INSERT' then v_rate_id := old.rate_id; v_before := to_jsonb(old); end if;
    if tg_op <> 'DELETE' then v_rate_id := new.rate_id; v_after := to_jsonb(new); end if;
    select customer_id into v_customer from public.customer_rates where id = v_rate_id;
    if v_customer is null or not exists (select 1 from public.customers where id = v_customer and kind = 'company') then
      return null;
    end if;
    insert into private.company_rate_chart_audit(customer_id, rate_id, entity, action, before_row, after_row, actor_id)
      values (v_customer, v_rate_id, 'quality_band', lower(tg_op), v_before, v_after, auth.uid());
  end if;
  return null;
end $$;
revoke all on function public.trg_company_rate_chart_audit() from public, anon, authenticated;
create trigger company_rate_chart_audit after insert or update or delete on public.customer_rates
  for each row execute function public.trg_company_rate_chart_audit();
create trigger company_rate_band_audit after insert or update or delete on public.company_rate_bands
  for each row execute function public.trg_company_rate_chart_audit();

-- Keep the same history protections as customer rates, while permitting
-- company schedules. Date keys remain immutable and used rates remain locked.
create or replace function public.trg_customer_rate_history()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_opening date; v_kind text; v_next date; v_existing_rate numeric;
begin
  if tg_op = 'DELETE' then
    raise exception 'RATE_HISTORY_IMMUTABLE: rate history delete nahi ho sakti' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and (new.customer_id is distinct from old.customer_id
                            or new.effective_from is distinct from old.effective_from) then
    raise exception 'RATE_IDENTITY_IMMUTABLE: rate ki tareekh aur customer nahi badal sakte' using errcode = 'P0001';
  end if;
  select opening_date, kind into v_opening, v_kind from public.customers where id = new.customer_id for update;
  if v_kind = 'free' then
    raise exception 'RATE_KIND_NOT_CHARGEABLE: is customer ka litre rate nahi hota' using errcode = 'P0001';
  end if;
  if new.effective_from < v_opening then
    raise exception 'RATE_BEFORE_CUSTOMER_OPENING: opening se pehle rate nahi ho sakta' using errcode = 'P0001';
  end if;
  if new.effective_from > public.farm_today() + 365 then
    raise exception 'RATE_TOO_FAR_AHEAD: aik saal se aage ka rate nahi ho sakta' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.rate = old.rate then return new; end if;
  if tg_op = 'INSERT' then
    select rate into v_existing_rate from public.customer_rates
      where customer_id = new.customer_id and effective_from = new.effective_from;
    if found and v_existing_rate = new.rate then return new; end if;
  end if;
  select min(effective_from) into v_next from public.customer_rates
    where customer_id = new.customer_id and effective_from > new.effective_from;
  if exists (select 1 from public.milk_deliveries d where d.customer_id = new.customer_id
      and (v_kind <> 'company' or d.rate is not null)
      and d.delivery_date >= new.effective_from and (v_next is null or d.delivery_date < v_next)) then
    raise exception 'RATE_ALREADY_USED: saved delivery ki rate history nahi badal sakte' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.company_rate_on_values(
  p_customer uuid, p_day date, p_fat numeric, p_snf numeric, p_lr numeric
) returns numeric language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_rate_id uuid; v_base numeric; v_adjustment numeric := 0; v_result numeric;
begin
  select id, rate into v_rate_id, v_base from public.customer_rates
    where customer_id = p_customer and effective_from <= p_day order by effective_from desc limit 1;
  if v_rate_id is null then return null; end if;
  select coalesce(sum(b.adjustment_per_litre), 0) into v_adjustment
  from public.company_rate_bands b
  where b.rate_id = v_rate_id and (
    (b.metric = 'fat_percent' and p_fat is not null and p_fat >= b.min_value
      and (p_fat < b.max_value or (b.max_value = 15 and p_fat = b.max_value))) or
    (b.metric = 'snf_percent' and p_snf is not null and p_snf >= b.min_value
      and (p_snf < b.max_value or (b.max_value = 20 and p_snf = b.max_value))) or
    (b.metric = 'lr' and p_lr is not null and p_lr >= b.min_value
      and (p_lr < b.max_value or (b.max_value = 50 and p_lr = b.max_value)))
  );
  v_result := round(v_base + v_adjustment, 2);
  if v_result <= 0 or v_result > 1000000 then
    raise exception 'COMPANY_RATE_RESULT_INVALID' using errcode = 'P0001';
  end if;
  return v_result;
end $$;
revoke all on function public.company_rate_on_values(uuid,date,numeric,numeric,numeric) from public, anon, authenticated;
grant execute on function public.company_rate_on_values(uuid,date,numeric,numeric,numeric) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.company_rate_on_values(uuid,date,numeric,numeric,numeric) to anon;
  end if;
end $$;

create or replace function public.save_company_rate_chart(
  p_customer uuid, p_rate numeric, p_effective_from date, p_bands jsonb default '[]'::jsonb
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_kind text; v_opening date; v_rate_id uuid; v_band jsonb;
  v_metric_max numeric; v_band_min numeric; v_band_max numeric; v_adjustment numeric;
  v_best_case numeric := 0; v_worst_case numeric := 0;
  v_backfilled integer := 0; v_locked_skipped integer := 0; v_previous_override text;
begin
  if current_user = 'anon' then
    if not private.demo_access_enabled() then raise exception 'NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.is_app_owner() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_rate is null or p_rate <= 0 or p_rate > 1000000 or p_rate <> round(p_rate, 2)
     or p_effective_from is null or jsonb_typeof(coalesce(p_bands, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_bands, '[]'::jsonb)) > 100 then
    raise exception 'COMPANY_RATE_INVALID' using errcode = 'P0001';
  end if;
  select kind, opening_date into v_kind, v_opening from public.customers where id = p_customer for update;
  if not found or v_kind <> 'company' then raise exception 'COMPANY_RATE_CUSTOMER_INVALID' using errcode = 'P0001'; end if;
  if p_effective_from < v_opening or p_effective_from > public.farm_today() + 365 then
    raise exception 'COMPANY_RATE_DATE_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.month_locks where month = date_trunc('month', p_effective_from)::date) then
    raise exception 'COMPANY_RATE_MONTH_LOCKED' using errcode = 'P0001';
  end if;
  for v_band in select * from jsonb_array_elements(coalesce(p_bands, '[]'::jsonb)) loop
    if jsonb_typeof(v_band) <> 'object' or (v_band->>'metric') not in ('fat_percent','snf_percent','lr')
       or jsonb_typeof(v_band->'min_value') is distinct from 'number'
       or jsonb_typeof(v_band->'max_value') is distinct from 'number'
       or jsonb_typeof(v_band->'adjustment_per_litre') is distinct from 'number' then
      raise exception 'COMPANY_RATE_BAND_INVALID' using errcode = 'P0001';
    end if;
    v_band_min := (v_band->>'min_value')::numeric;
    v_band_max := (v_band->>'max_value')::numeric;
    v_adjustment := (v_band->>'adjustment_per_litre')::numeric;
    v_metric_max := case v_band->>'metric' when 'fat_percent' then 15 when 'snf_percent' then 20 else 50 end;
    if v_band_min <> round(v_band_min, 2) or v_band_max <> round(v_band_max, 2)
       or v_adjustment <> round(v_adjustment, 2) then
      raise exception 'COMPANY_RATE_BAND_PRECISION' using errcode = 'P0001';
    end if;
    if v_band_min < 0 or v_band_max <= v_band_min or v_band_max > v_metric_max
       or abs(v_adjustment) > 1000000 then
      raise exception 'COMPANY_RATE_BAND_INVALID' using errcode = 'P0001';
    end if;
  end loop;
  select coalesce(sum(greatest(max_adjustment, 0)), 0), coalesce(sum(least(min_adjustment, 0)), 0)
    into v_best_case, v_worst_case
    from (select metric, max(adjustment_per_litre) as max_adjustment,
                 min(adjustment_per_litre) as min_adjustment
          from jsonb_to_recordset(coalesce(p_bands, '[]'::jsonb)) as x(
            metric text, min_value numeric, max_value numeric, adjustment_per_litre numeric)
          group by metric) as metric_extremes;
  if p_rate + v_worst_case <= 0 or p_rate + v_best_case > 1000000 then
    raise exception 'COMPANY_RATE_RESULT_INVALID' using errcode = 'P0001';
  end if;
  insert into public.customer_rates(customer_id, rate, effective_from)
    values (p_customer, p_rate, p_effective_from)
    on conflict (customer_id, effective_from) do update set rate = excluded.rate
    returning id into v_rate_id;
  delete from public.company_rate_bands where rate_id = v_rate_id;
  insert into public.company_rate_bands(rate_id, metric, min_value, max_value, adjustment_per_litre)
    select v_rate_id, x.metric, x.min_value, x.max_value, x.adjustment_per_litre
    from jsonb_to_recordset(coalesce(p_bands, '[]'::jsonb)) as x(
      metric text, min_value numeric, max_value numeric, adjustment_per_litre numeric
    );
  -- Add snapshots to older company deliveries that predate rate tracking. The
  -- chart is configured before this update, so quality adjustments are included.
  -- Locked months are deliberately skipped and reported, so one historical
  -- lock cannot make an otherwise valid chart save fail part-way through.
  select min(effective_from) into v_opening from public.customer_rates
    where customer_id = p_customer and effective_from > p_effective_from;
  select count(*)::integer into v_locked_skipped
    from public.milk_deliveries d
    join public.month_locks ml on ml.month = date_trunc('month', d.delivery_date)::date
    where d.customer_id = p_customer and d.rate is null
      and d.delivery_date >= p_effective_from and (v_opening is null or d.delivery_date < v_opening);
  v_previous_override := current_setting('app.company_delivery_snapshot_override', true);
  perform set_config('app.company_delivery_snapshot_override', 'on', true);
  update public.milk_deliveries d set rate = public.company_rate_on_values(
      d.customer_id, d.delivery_date,
      (select s.fat_percent from public.milk_shifts s where s.milk_date = d.delivery_date and s.shift = d.shift),
      (select s.snf_percent from public.milk_shifts s where s.milk_date = d.delivery_date and s.shift = d.shift),
      (select s.lr from public.milk_shifts s where s.milk_date = d.delivery_date and s.shift = d.shift))
    where d.customer_id = p_customer and d.rate is null and d.delivery_date >= p_effective_from
      and (v_opening is null or d.delivery_date < v_opening)
      and not exists (select 1 from public.month_locks ml
        where ml.month = date_trunc('month', d.delivery_date)::date);
  get diagnostics v_backfilled = row_count;
  perform set_config('app.company_delivery_snapshot_override', coalesce(v_previous_override, ''), true);
  return jsonb_build_object('rate_id', v_rate_id, 'backfilled_count', v_backfilled,
    'locked_skipped_count', v_locked_skipped);
end $$;
revoke all on function public.save_company_rate_chart(uuid,numeric,date,jsonb) from public, anon, authenticated;
grant execute on function public.save_company_rate_chart(uuid,numeric,date,jsonb) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.save_company_rate_chart(uuid,numeric,date,jsonb) to anon;
  end if;
end $$;

-- New company deliveries save both the applied rate and the readings that
-- produced it. Ordinary edits preserve those snapshots; moving a delivery to
-- a different date/shift/customer takes a fresh snapshot for that destination.
create or replace function public.trg_delivery_amount()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare v_kind text; v_fat numeric; v_snf numeric; v_lr numeric; v_rate numeric; v_same_company_delivery boolean := false;
begin
  select kind into v_kind from public.customers where id = new.customer_id for update;
  if v_kind = 'free' then
    new.rate := null; new.amount_override := null; new.amount := 0; new.receipt_account_id := null;
    new.company_fat_percent := null; new.company_snf_percent := null; new.company_lr := null;
  elsif v_kind = 'company' then
    if tg_op = 'UPDATE' then
      v_same_company_delivery := new.delivery_date = old.delivery_date and new.shift = old.shift
        and new.customer_id = old.customer_id;
    end if;
    if current_setting('app.company_delivery_snapshot_override', true) = 'on' then
      select fat_percent, snf_percent, lr into v_fat, v_snf, v_lr from public.milk_shifts
        where milk_date = new.delivery_date and shift = new.shift;
      v_rate := public.company_rate_on_values(new.customer_id, new.delivery_date, v_fat, v_snf, v_lr);
      new.rate := v_rate;
      new.company_fat_percent := case when v_rate is null then null else v_fat end;
      new.company_snf_percent := case when v_rate is null then null else v_snf end;
      new.company_lr := case when v_rate is null then null else v_lr end;
    elsif v_same_company_delivery then
      new.rate := old.rate;
      new.company_fat_percent := old.company_fat_percent;
      new.company_snf_percent := old.company_snf_percent;
      new.company_lr := old.company_lr;
    else
      select fat_percent, snf_percent, lr into v_fat, v_snf, v_lr from public.milk_shifts
        where milk_date = new.delivery_date and shift = new.shift;
      v_rate := public.company_rate_on_values(new.customer_id, new.delivery_date, v_fat, v_snf, v_lr);
      new.rate := v_rate;
      new.company_fat_percent := case when v_rate is null then null else v_fat end;
      new.company_snf_percent := case when v_rate is null then null else v_snf end;
      new.company_lr := case when v_rate is null then null else v_lr end;
    end if;
    new.amount_override := null; new.amount := 0; new.receipt_account_id := null;
  else
    new.company_fat_percent := null; new.company_snf_percent := null; new.company_lr := null;
    if new.amount_override < 0 then raise exception 'MILK_AMOUNT_OVERRIDE_INVALID' using errcode = 'P0001'; end if;
    if new.amount_override is not null and v_kind <> 'cash' then
      raise exception 'MILK_AMOUNT_OVERRIDE_CASH_ONLY' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' then
      new.rate := coalesce(new.rate, public.rate_on(new.customer_id, new.delivery_date));
    elsif new.delivery_date <> old.delivery_date or new.customer_id <> old.customer_id then
      new.rate := public.rate_on(new.customer_id, new.delivery_date);
    end if;
    if new.rate is null or new.rate <= 0 then
      raise exception 'RATE_MISSING: is customer ka sahi rate darj nahi (%).', new.delivery_date using errcode = 'P0001';
    end if;
    new.amount := coalesce(new.amount_override, round(new.litres * new.rate, 2));
  end if;
  return new;
end $$;

alter table public.payments add column company_bill_id uuid references public.company_bills(id) on delete restrict;
create unique index payments_company_bill_once_idx on public.payments(company_bill_id) where company_bill_id is not null;

create or replace function public.trg_company_bill_settlement_guard()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if tg_op <> 'INSERT' and exists (select 1 from public.payments p where p.company_bill_id = old.id) then
    raise exception 'COMPANY_BILL_SETTLED_IMMUTABLE' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger company_bill_settlement_guard before update or delete on public.company_bills
  for each row execute function public.trg_company_bill_settlement_guard();

create or replace function public.trg_company_bill_payment_guard()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_reason text;
begin
  if tg_op = 'INSERT' then
    if new.company_bill_id is null then return new; end if;
    if current_setting('app.company_bill_settlement', true) is distinct from 'on'
       or new.kind <> 'payment' or new.delivery_id is not null
       or not exists (select 1 from public.company_bills b where b.id = new.company_bill_id
         and b.customer_id = new.customer_id and b.amount = new.amount) then
      raise exception 'COMPANY_BILL_PAYMENT_INVALID' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.company_bill_id is not null then
      v_reason := nullif(btrim(current_setting('app.payment_change_reason', true)), '');
      if v_reason is null then raise exception 'PAYMENT_REASON_REQUIRED: correction ki wajah likhein' using errcode = 'P0001'; end if;
    end if;
    return old;
  end if;
  if new.company_bill_id is distinct from old.company_bill_id then
    raise exception 'COMPANY_BILL_PAYMENT_IMMUTABLE' using errcode = 'P0001';
  end if;
  if old.company_bill_id is null then return new; end if;
  if new.company_bill_id is distinct from old.company_bill_id or new.customer_id is distinct from old.customer_id
     or new.kind is distinct from old.kind or new.payment_date is distinct from old.payment_date
     or new.amount is distinct from old.amount or new.method is distinct from old.method
     or new.account_id is distinct from old.account_id or new.delivery_id is distinct from old.delivery_id then
    raise exception 'COMPANY_BILL_PAYMENT_IMMUTABLE: pehle payment radd karein, phir dobara settle karein' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger company_bill_payment_guard before insert or update or delete on public.payments
  for each row execute function public.trg_company_bill_payment_guard();

create table private.company_bill_settlement_audit (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.company_bills(id) on delete restrict,
  payment_id uuid unique references public.payments(id) on delete set null,
  customer_id uuid not null references public.customers(id) on delete restrict,
  payment_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  account_id uuid not null references public.accounts(id) on delete restrict,
  actor_id uuid,
  settled_at timestamptz not null default clock_timestamp()
);
revoke all on private.company_bill_settlement_audit from public, anon, authenticated;
create trigger subscription_write_guard before insert or update or delete on private.company_bill_settlement_audit
  for each row execute function private.guard_subscription_write();

-- A deliberate, owner-invoked repricing is the only path that may replace
-- immutable delivery snapshots after a rate or shift-quality correction.
create table private.company_delivery_reprice_audit (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.milk_deliveries(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  delivery_date date not null,
  reason text not null check (char_length(btrim(reason)) >= 3),
  before_rate numeric(12,2),
  after_rate numeric(12,2),
  before_quality jsonb not null,
  after_quality jsonb not null,
  actor_id uuid,
  changed_at timestamptz not null default clock_timestamp()
);
create index company_delivery_reprice_audit_customer_date_idx
  on private.company_delivery_reprice_audit(customer_id, delivery_date desc);
revoke all on private.company_delivery_reprice_audit from public, anon, authenticated;
create trigger subscription_write_guard before insert or update or delete on private.company_delivery_reprice_audit
  for each row execute function private.guard_subscription_write();

create function public.trg_company_delivery_reprice_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('app.company_delivery_reprice', true) is distinct from 'on' then return null; end if;
  if old.rate is not distinct from new.rate
     and old.company_fat_percent is not distinct from new.company_fat_percent
     and old.company_snf_percent is not distinct from new.company_snf_percent
     and old.company_lr is not distinct from new.company_lr then
    return null;
  end if;
  insert into private.company_delivery_reprice_audit(delivery_id, customer_id, delivery_date,
      reason, before_rate, after_rate, before_quality, after_quality, actor_id)
    values (new.id, new.customer_id, new.delivery_date,
      btrim(current_setting('app.company_delivery_reprice_reason', true)), old.rate, new.rate,
      jsonb_build_object('fat', old.company_fat_percent, 'snf', old.company_snf_percent, 'lr', old.company_lr),
      jsonb_build_object('fat', new.company_fat_percent, 'snf', new.company_snf_percent, 'lr', new.company_lr),
      nullif(current_setting('request.jwt.claim.sub', true), '')::uuid);
  return null;
end $$;
revoke all on function public.trg_company_delivery_reprice_audit() from public, anon, authenticated;
create trigger company_delivery_reprice_audit after update on public.milk_deliveries
  for each row execute function public.trg_company_delivery_reprice_audit();

create function public.reprice_company_deliveries(
  p_customer uuid, p_from date, p_to date, p_reason text
) returns integer language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_kind text; v_changed integer := 0; v_row record; v_rate numeric;
  v_before_quality jsonb; v_after_quality jsonb;
  v_previous_setting text; v_previous_reprice text; v_previous_reason text;
begin
  if current_user = 'anon' then
    if not private.demo_access_enabled() then raise exception 'NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.is_app_owner() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to > public.farm_today()
     or char_length(btrim(coalesce(p_reason, ''))) < 3 or char_length(btrim(p_reason)) > 500 then
    raise exception 'COMPANY_REPRICE_INPUT_INVALID' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.customers where id = p_customer for update;
  if not found or v_kind <> 'company' then
    raise exception 'COMPANY_RATE_CUSTOMER_INVALID' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.month_locks ml
      where ml.month >= date_trunc('month', p_from)::date
        and ml.month <= date_trunc('month', p_to)::date) then
    raise exception 'COMPANY_REPRICE_MONTH_LOCKED' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.company_bills b
      join public.payments p on p.company_bill_id = b.id
      where b.customer_id = p_customer and b.from_date <= p_to and b.to_date >= p_from) then
    raise exception 'COMPANY_REPRICE_SETTLED_BILL' using errcode = 'P0001';
  end if;

  v_previous_setting := current_setting('app.company_delivery_snapshot_override', true);
  v_previous_reprice := current_setting('app.company_delivery_reprice', true);
  v_previous_reason := current_setting('app.company_delivery_reprice_reason', true);
  perform set_config('app.company_delivery_snapshot_override', 'on', true);
  perform set_config('app.company_delivery_reprice', 'on', true);
  perform set_config('app.company_delivery_reprice_reason', btrim(p_reason), true);
  for v_row in
    select d.id, d.customer_id, d.delivery_date, d.shift, d.rate,
      d.company_fat_percent, d.company_snf_percent, d.company_lr,
      s.fat_percent, s.snf_percent, s.lr
    from public.milk_deliveries d
    left join public.milk_shifts s on s.milk_date = d.delivery_date and s.shift = d.shift
    where d.customer_id = p_customer and d.delivery_date between p_from and p_to
    order by d.delivery_date, d.shift, d.id for update of d
  loop
    v_rate := public.company_rate_on_values(v_row.customer_id, v_row.delivery_date,
      v_row.fat_percent, v_row.snf_percent, v_row.lr);
    v_after_quality := case when v_rate is null then jsonb_build_object('fat', null, 'snf', null, 'lr', null)
      else jsonb_build_object('fat', v_row.fat_percent, 'snf', v_row.snf_percent, 'lr', v_row.lr) end;
    v_before_quality := jsonb_build_object('fat', v_row.company_fat_percent,
      'snf', v_row.company_snf_percent, 'lr', v_row.company_lr);
    if v_row.rate is distinct from v_rate or v_before_quality is distinct from v_after_quality then
      update public.milk_deliveries set rate = v_rate where id = v_row.id;
      v_changed := v_changed + 1;
    end if;
  end loop;
  perform set_config('app.company_delivery_snapshot_override', coalesce(v_previous_setting, ''), true);
  perform set_config('app.company_delivery_reprice', coalesce(v_previous_reprice, ''), true);
  perform set_config('app.company_delivery_reprice_reason', coalesce(v_previous_reason, ''), true);
  return v_changed;
end $$;
revoke all on function public.reprice_company_deliveries(uuid,date,date,text) from public, anon, authenticated;
grant execute on function public.reprice_company_deliveries(uuid,date,date,text) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.reprice_company_deliveries(uuid,date,date,text) to anon;
  end if;
end $$;

-- The database is the source of truth for company statement arithmetic. Return
-- the same compact JSON contract to the screen and PDF, with a hard row cap.
create function public.company_statement(p_customer uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_kind text; v_count integer; v_result jsonb;
begin
  if current_user = 'anon' then
    if not private.demo_access_enabled() then raise exception 'NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.is_app_owner() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to > public.farm_today() then
    raise exception 'COMPANY_STATEMENT_RANGE_INVALID' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.customers where id = p_customer;
  if not found or v_kind <> 'company' then raise exception 'COMPANY_RATE_CUSTOMER_INVALID' using errcode = 'P0001'; end if;
  select count(*)::integer into v_count from public.milk_deliveries
    where customer_id = p_customer and delivery_date between p_from and p_to;
  if v_count > 5000 then raise exception 'COMPANY_STATEMENT_TOO_LARGE' using errcode = 'P0001'; end if;

  with delivery_rows as (
    select d.id, d.delivery_date, d.shift, d.litres, d.company_fat_percent,
      d.company_snf_percent, d.company_lr, d.rate as applied_rate,
      base.rate as base_rate,
      case when base.rate is null then null else round(d.litres * base.rate, 2) end as gross,
      case when d.rate is null then null else round(d.litres * d.rate, 2) end as net
    from public.milk_deliveries d
    left join lateral (
      select r.rate from public.customer_rates r
      where r.customer_id = d.customer_id and r.effective_from <= d.delivery_date
      order by r.effective_from desc limit 1
    ) base on true
    where d.customer_id = p_customer and d.delivery_date between p_from and p_to
  ),
  delivery_json as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'date', delivery_date, 'shift', shift, 'litres', litres,
      'fat', company_fat_percent, 'snf', company_snf_percent, 'lr', company_lr,
      'baseRate', base_rate, 'appliedRate', applied_rate, 'gross', gross,
      'qualityAdjustment', case when gross is null or net is null then null else round(net - gross, 2) end,
      'net', net
    ) order by delivery_date, case shift when 'morning' then 1 when 'noon' then 2 else 3 end, id), '[]'::jsonb) as rows
    from delivery_rows
  ),
  bill_rows as (
    select b.id, b.from_date, b.to_date, b.litres, b.amount as net,
      case when p.id is null then 0::numeric else least(b.amount, p.amount) end as paid,
      case when p.id is null then null else p.payment_date end as payment_date,
      case when p.id is null then null else a.name end as account,
      not exists (select 1 from public.company_bills overlap where overlap.customer_id = p_customer
        and overlap.id <> b.id and overlap.from_date <= b.to_date and b.from_date <= overlap.to_date) as no_overlap,
      not exists (select 1 from delivery_rows d where d.delivery_date between b.from_date and b.to_date
        and d.applied_rate is null) as all_rated,
      exists (select 1 from delivery_rows d where d.delivery_date between b.from_date and b.to_date) as has_delivery
    from public.company_bills b
    left join public.payments p on p.company_bill_id = b.id and p.payment_date <= p_to
    left join public.accounts a on a.id = p.account_id
    where b.customer_id = p_customer and b.to_date between p_from and p_to
  ),
  bill_json as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'from', from_date, 'to', to_date, 'litres', litres, 'net', net,
      'paid', paid, 'outstanding', greatest(0, net - paid),
      'status', case when net = 0 then 'zero' when paid >= net then 'paid' else 'unpaid' end,
      'paymentDate', payment_date, 'account', account,
      'comparisonAdjustment', case when from_date < p_from or to_date > p_to or not no_overlap or not all_rated
        then null else round(net - coalesce((select sum(d.net) from delivery_rows d
          where d.delivery_date between from_date and to_date), 0), 2) end,
      'comparisonReason', case when from_date < p_from or to_date > p_to then 'partial_range'
        when not no_overlap then 'overlapping_slips' when not all_rated then 'missing_rate_history' else null end
    ) order by to_date, id), '[]'::jsonb) as rows from bill_rows
  ),
  totals as (
    select
      coalesce(sum(litres), 0) as litres,
      case when coalesce(sum(litres) filter (where company_fat_percent is not null and litres > 0), 0) = 0 then null
        else round(sum(company_fat_percent * litres) filter (where company_fat_percent is not null and litres > 0)
          / sum(litres) filter (where company_fat_percent is not null and litres > 0), 2) end as fat,
      case when coalesce(sum(litres) filter (where company_snf_percent is not null and litres > 0), 0) = 0 then null
        else round(sum(company_snf_percent * litres) filter (where company_snf_percent is not null and litres > 0)
          / sum(litres) filter (where company_snf_percent is not null and litres > 0), 2) end as snf,
      case when coalesce(sum(litres) filter (where company_lr is not null and litres > 0), 0) = 0 then null
        else round(sum(company_lr * litres) filter (where company_lr is not null and litres > 0)
          / sum(litres) filter (where company_lr is not null and litres > 0), 2) end as lr,
      coalesce(sum(litres) filter (where company_fat_percent is not null and litres > 0), 0) as fat_coverage,
      coalesce(sum(litres) filter (where company_snf_percent is not null and litres > 0), 0) as snf_coverage,
      coalesce(sum(litres) filter (where company_lr is not null and litres > 0), 0) as lr_coverage,
      coalesce(sum(gross), 0) as gross,
      coalesce(sum(net - gross) filter (where net is not null and gross is not null), 0) as quality_adjustment,
      coalesce(sum(net), 0) as calculated_net,
      coalesce(sum(litres) filter (where applied_rate is null), 0) as missing_rate_litres,
      coalesce(sum(litres) filter (where base_rate is null), 0) as missing_base_rate_litres
    from delivery_rows
  ),
  bill_totals as (
    select coalesce(sum(net), 0) as bill_net, coalesce(sum(paid), 0) as paid,
      coalesce(sum(greatest(0, net - paid)), 0) as outstanding
    from bill_rows
  ),
  comparisons as (
    select coalesce(sum(case when from_date >= p_from and to_date <= p_to and no_overlap and all_rated
      then round(net - coalesce((select sum(d.net) from delivery_rows d
        where d.delivery_date between from_date and to_date), 0), 2) else 0 end), 0) as bill_adjustment
    from bill_rows
  )
  select jsonb_build_object(
    'deliveries', delivery_json.rows, 'bills', bill_json.rows,
    'totals', jsonb_build_object(
      'litres', totals.litres, 'fat', totals.fat, 'snf', totals.snf, 'lr', totals.lr,
      'fatCoverageLitres', totals.fat_coverage, 'snfCoverageLitres', totals.snf_coverage, 'lrCoverageLitres', totals.lr_coverage,
      'gross', totals.gross, 'qualityAdjustment', totals.quality_adjustment, 'calculatedNet', totals.calculated_net,
      'billNet', bill_totals.bill_net, 'paid', bill_totals.paid, 'outstanding', bill_totals.outstanding,
      'billAdjustment', comparisons.bill_adjustment, 'missingRateLitres', totals.missing_rate_litres,
      'missingBaseRateLitres', totals.missing_base_rate_litres
    )
  ) into v_result
  from delivery_json, bill_json, totals, bill_totals, comparisons;
  return v_result;
end $$;
revoke all on function public.company_statement(uuid,date,date) from public, anon, authenticated;
grant execute on function public.company_statement(uuid,date,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.company_statement(uuid,date,date) to anon;
  end if;
end $$;

create function public.trg_company_bill_settlement_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.company_bill_id is not null then
    insert into private.company_bill_settlement_audit(bill_id, payment_id, customer_id, payment_date, amount, account_id, actor_id)
      values (new.company_bill_id, new.id, new.customer_id, new.payment_date, new.amount, new.account_id, auth.uid());
  end if;
  return null;
end $$;
revoke all on function public.trg_company_bill_settlement_audit() from public, anon, authenticated;
create trigger company_bill_settlement_audit after insert on public.payments
  for each row execute function public.trg_company_bill_settlement_audit();

create function public.settle_company_bill_once(
  p_bill_id uuid, p_payment_date date, p_account_id uuid
) returns uuid language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_bill public.company_bills%rowtype; v_opening date; v_customer_kind text;
  v_account public.accounts%rowtype; v_existing uuid; v_method text; v_payment uuid; v_balance numeric;
begin
  if current_user = 'anon' then
    if not private.demo_access_enabled() then raise exception 'NOT_ALLOWED' using errcode = '42501'; end if;
  elsif not private.is_app_owner() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select * into v_bill from public.company_bills where id = p_bill_id for update;
  if not found then raise exception 'COMPANY_BILL_NOT_FOUND' using errcode = 'P0001'; end if;
  select opening_date, kind into v_opening, v_customer_kind from public.customers where id = v_bill.customer_id;
  if v_customer_kind <> 'company' or v_bill.amount <= 0 then
    raise exception 'COMPANY_BILL_NOT_SETTLEABLE' using errcode = 'P0001';
  end if;
  select id into v_existing from public.payments where company_bill_id = p_bill_id;
  if v_existing is not null then return v_existing; end if;
  select balance into v_balance from public.customer_balances where customer_id = v_bill.customer_id;
  if coalesce(v_balance, 0) < v_bill.amount then
    raise exception 'COMPANY_BILL_EXCEEDS_BALANCE' using errcode = 'P0001';
  end if;
  if p_payment_date is null or p_payment_date < greatest(v_bill.to_date, v_opening)
     or p_payment_date > public.farm_today() then
    raise exception 'COMPANY_BILL_PAYMENT_DATE_INVALID' using errcode = 'P0001';
  end if;
  select * into v_account from public.accounts where id = p_account_id;
  if not found or not v_account.active or v_account.kind not in ('cash','bank')
     or v_account.opening_date > p_payment_date then
    raise exception 'COMPANY_BILL_ACCOUNT_INVALID' using errcode = 'P0001';
  end if;
  v_method := case when v_account.kind = 'cash' then 'cash' else 'bank' end;
  perform set_config('app.company_bill_settlement', 'on', true);
  insert into public.payments(customer_id, payment_date, amount, kind, method, account_id, company_bill_id, note)
    values (v_bill.customer_id, p_payment_date, v_bill.amount, 'payment', v_method, v_account.id, p_bill_id,
            'Company bill settlement') returning id into v_payment;
  return v_payment;
end $$;
revoke all on function public.settle_company_bill_once(uuid,date,uuid) from public;
grant execute on function public.settle_company_bill_once(uuid,date,uuid) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.settle_company_bill_once(uuid,date,uuid) to anon;
  end if;
end $$;
