-- Cash sale corrections retain the original delivery UUID, adjust its linked
-- receipt atomically, and keep an immutable before/after audit record.
alter table public.milk_deliveries
  add column amount_override numeric(12,2) check (amount_override is null or amount_override >= 0);

create or replace function public.trg_delivery_amount() returns trigger
language plpgsql set search_path = public as $$
declare k text;
begin
  select kind into k from public.customers where id = new.customer_id;
  if k in ('free','company') then
    new.amount_override := null;
    new.rate := null;
    new.amount := 0;
  else
    if k <> 'cash' and new.amount_override is not null then
      raise exception 'CASH_SALE_ONLY' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' then
      new.rate := coalesce(new.rate, public.rate_on(new.customer_id, new.delivery_date));
    elsif new.delivery_date <> old.delivery_date or new.customer_id <> old.customer_id then
      new.rate := public.rate_on(new.customer_id, new.delivery_date);
    elsif new.amount_override is not distinct from old.amount_override
      and (new.litres is distinct from old.litres or new.rate is distinct from old.rate) then
      -- Ordinary shift corrections still calculate from quantity x rate.
      new.amount_override := null;
    end if;
    if new.rate is null then
      raise exception 'RATE_MISSING: is customer ka rate set nahi (%).', new.delivery_date using errcode = 'P0001';
    end if;
    new.amount := coalesce(new.amount_override, round(new.litres * new.rate, 2));
  end if;
  return new;
end $$;

-- The edit RPC has an empty search_path; qualify dependencies in its receipt
-- trigger so nested trigger execution remains safe and independent of callers.
create or replace function public.trg_cash_delivery_payment() returns trigger
language plpgsql set search_path = '' as $$
declare k text; galla uuid;
begin
  select kind into k from public.customers where id = new.customer_id;
  if k <> 'cash' then return new; end if;
  select id into galla from public.accounts where is_farm_cash;
  if galla is null then raise exception 'NO_FARM_CASH: farm galla account nahi bana' using errcode = 'P0001'; end if;
  if new.amount = 0 then
    delete from public.payments where delivery_id = new.id;
  else
    insert into public.payments (customer_id, payment_date, amount, kind, method, account_id, delivery_id, note)
    values (new.customer_id, new.delivery_date, new.amount, 'payment', 'cash', galla, new.id, 'Naqd sale')
    on conflict (delivery_id) do update set amount = excluded.amount, payment_date = excluded.payment_date,
      account_id = coalesce(nullif(current_setting('app.cash_sale_account_id', true), '')::uuid, public.payments.account_id);
  end if;
  return new;
end $$;

create or replace function public.trg_payment_check() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select kind from public.customers where id = new.customer_id) = 'free' then
    raise exception 'FREE_CUSTOMER: muft doodh wale se wusooli nahi hoti' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.trg_month_lock() returns trigger
language plpgsql set search_path = '' as $$
declare d_new date; d_old date;
begin
  if tg_op <> 'DELETE' then d_new := (to_jsonb(new) ->> tg_argv[0])::date; end if;
  if tg_op <> 'INSERT' then d_old := (to_jsonb(old) ->> tg_argv[0])::date; end if;
  if exists (select 1 from public.month_locks m
             where m.month = date_trunc('month', d_new)::date
                or m.month = date_trunc('month', d_old)::date) then
    raise exception 'MONTH_LOCKED: yeh maheena band hai, pehle kholein' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create table private.cash_sale_edit_audit (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  original_sale_date date not null,
  customer_id uuid not null,
  previous_litres numeric(10,2) not null,
  updated_litres numeric(10,2) not null,
  previous_rate numeric(10,2) not null,
  updated_rate numeric(10,2) not null,
  previous_amount numeric(12,2) not null,
  updated_amount numeric(12,2) not null,
  previous_account_id uuid,
  updated_account_id uuid,
  reason text not null check (char_length(trim(reason)) between 3 and 500),
  changed_at timestamptz not null default clock_timestamp(),
  actor_id uuid,
  actor_label text not null
);
alter table private.cash_sale_edit_audit enable row level security;
revoke all on private.cash_sale_edit_audit from public, anon, authenticated;

create or replace function public.edit_cash_sale(
  p_entry_id uuid,
  p_expected_litres numeric,
  p_expected_rate numeric,
  p_expected_amount numeric,
  p_expected_account_id uuid,
  p_litres numeric,
  p_rate numeric,
  p_amount numeric,
  p_account_id uuid,
  p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_delivery public.milk_deliveries%rowtype;
  v_customer public.customers%rowtype;
  v_payment public.payments%rowtype;
  v_account public.accounts%rowtype;
  v_new_amount numeric(12,2);
  v_previous_account_setting text;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) not between 3 and 500
    or p_litres is null or p_litres <= 0 or p_litres > 3000
    or p_rate is null or p_rate <= 0 or p_amount is null or p_amount < 0
    or p_litres <> round(p_litres, 2) or p_rate <> round(p_rate, 2) or p_amount <> round(p_amount, 2) then
    raise exception 'CASH_SALE_EDIT_INVALID' using errcode = 'P0001';
  end if;

  select * into v_delivery from public.milk_deliveries where id = p_entry_id for update;
  if v_delivery.id is null then raise exception 'CASH_SALE_NOT_FOUND' using errcode = 'P0001'; end if;
  select * into v_customer from public.customers where id = v_delivery.customer_id;
  if v_customer.kind <> 'cash' then raise exception 'CASH_SALE_NOT_CASH' using errcode = 'P0001'; end if;
  select * into v_payment from public.payments where delivery_id = p_entry_id for update;
  if v_delivery.litres is distinct from p_expected_litres
    or v_delivery.rate is distinct from p_expected_rate
    or v_delivery.amount is distinct from p_expected_amount
    or v_payment.account_id is distinct from p_expected_account_id then
    raise exception 'CASH_SALE_STALE' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.month_locks where month = date_trunc('month', v_delivery.delivery_date)::date) then
    raise exception 'MONTH_LOCKED' using errcode = 'P0001';
  end if;
  select * into v_account from public.accounts where id = p_account_id and active
    and opening_date <= v_delivery.delivery_date;
  if v_account.id is null then raise exception 'CASH_SALE_ACCOUNT_INVALID' using errcode = 'P0001'; end if;

  v_previous_account_setting := current_setting('app.cash_sale_account_id', true);
  perform set_config('app.cash_sale_account_id', p_account_id::text, true);
  update public.milk_deliveries
    set litres = p_litres, rate = p_rate, amount_override = p_amount
    where id = p_entry_id returning amount into v_new_amount;
  perform set_config('app.cash_sale_account_id', coalesce(v_previous_account_setting, ''), true);
  if v_new_amount is distinct from p_amount then raise exception 'CASH_SALE_AMOUNT_INVALID' using errcode = 'P0001'; end if;
  if v_new_amount > 0 then
    if not exists (select 1 from public.payments where delivery_id = p_entry_id and account_id = p_account_id) then
      raise exception 'CASH_SALE_PAYMENT_MISSING' using errcode = 'P0001';
    end if;
  end if;
  insert into private.cash_sale_edit_audit (
    entry_id, original_sale_date, customer_id, previous_litres, updated_litres,
    previous_rate, updated_rate, previous_amount, updated_amount,
    previous_account_id, updated_account_id, reason, actor_id, actor_label
  ) values (
    v_delivery.id, v_delivery.delivery_date, v_delivery.customer_id, v_delivery.litres, p_litres,
    v_delivery.rate, p_rate, v_delivery.amount, v_new_amount,
    v_payment.account_id, case when v_new_amount > 0 then p_account_id else null end,
    trim(p_reason), auth.uid(), coalesce(auth.uid()::text, 'anonymous demo visitor')
  );
  return v_delivery.id;
end $$;
revoke all on function public.edit_cash_sale(uuid,numeric,numeric,numeric,uuid,numeric,numeric,numeric,uuid,text) from public, anon, authenticated;
grant execute on function public.edit_cash_sale(uuid,numeric,numeric,numeric,uuid,numeric,numeric,numeric,uuid,text) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.edit_cash_sale(uuid,numeric,numeric,numeric,uuid,numeric,numeric,numeric,uuid,text) to anon;
  end if;
end $$;
