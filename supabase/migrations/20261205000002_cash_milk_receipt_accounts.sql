-- Let a Naqd delivery keep its manually entered rate and receipt destination.
alter table public.milk_deliveries
  add column if not exists amount_override numeric(12,2),
  add column receipt_account_id uuid references public.accounts(id) on delete restrict;

create or replace function public.trg_delivery_amount() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare v_kind text;
begin
  select kind into v_kind from public.customers where id = new.customer_id;
  if v_kind in ('free','company') then
    new.rate := null;
    new.amount_override := null;
    new.amount := 0;
  else
    if new.amount_override < 0 then
      raise exception 'MILK_AMOUNT_OVERRIDE_INVALID' using errcode = 'P0001';
    end if;
    if new.amount_override is not null and v_kind <> 'cash' then
      raise exception 'MILK_AMOUNT_OVERRIDE_CASH_ONLY' using errcode = 'P0001';
    end if;
    if tg_op = 'INSERT' then
      new.rate := coalesce(new.rate, public.rate_on(new.customer_id, new.delivery_date));
    elsif new.delivery_date <> old.delivery_date or new.customer_id <> old.customer_id then
      new.rate := public.rate_on(new.customer_id, new.delivery_date);
    elsif new.amount_override is not distinct from old.amount_override
      and (new.litres is distinct from old.litres or new.rate is distinct from old.rate) then
      new.amount_override := null;
    end if;
    if new.rate is null or new.rate <= 0 then
      raise exception 'RATE_MISSING: is customer ka sahi rate darj nahi (%).', new.delivery_date
        using errcode = 'P0001';
    end if;
    new.amount := coalesce(new.amount_override, round(new.litres * new.rate, 2));
  end if;
  return new;
end $$;

create or replace function public.trg_cash_delivery_payment() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_kind text;
  v_account_id uuid;
  v_method text;
  v_default_account boolean;
begin
  select kind into v_kind from public.customers where id = new.customer_id;
  if v_kind <> 'cash' then return new; end if;

  v_account_id := coalesce(new.receipt_account_id, nullif(current_setting('app.cash_sale_account_id', true), '')::uuid);
  v_default_account := v_account_id is null;
  if v_account_id is null then
    select id into v_account_id from public.accounts where is_farm_cash and active;
  end if;
  if v_account_id is null then
    raise exception 'NO_FARM_CASH: farm galla account nahi bana' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.accounts
    where id = v_account_id and active
      and (v_default_account or opening_date <= new.delivery_date)
      and kind in ('cash', 'bank', 'person')
  ) then
    raise exception 'MILK_RECEIPT_ACCOUNT_INVALID: active cash ya bank account chunein' using errcode = 'P0001';
  end if;
  select case when is_farm_cash or kind = 'cash' then 'cash' else 'bank' end
    into v_method from public.accounts where id = v_account_id;

  if new.amount = 0 then
    delete from public.payments where delivery_id = new.id;
  else
    insert into public.payments
      (customer_id, payment_date, amount, kind, method, account_id, delivery_id, note)
    values
      (new.customer_id, new.delivery_date, new.amount, 'payment', v_method, v_account_id, new.id, 'Naqd sale')
    on conflict (delivery_id) do update
      set amount = excluded.amount,
          payment_date = excluded.payment_date,
          method = excluded.method,
          account_id = excluded.account_id;
  end if;
  return new;
end $$;

-- Carry the optional rate/account fields from the checked JSON payload onto
-- the existing delivery row. Existing clients omit both and keep their defaults.
create or replace function public.save_milk_entry(
  p_date date, p_shift text, p_total numeric, p_mode text,
  p_animals jsonb, p_deliveries jsonb
) returns uuid language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if p_shift not in ('morning','noon','evening') or p_mode not in ('total','per_animal')
     or p_total < 0 or p_total > 5000 then raise exception 'MILK_INVALID'; end if;
  if p_shift = 'noon' and not public.noon_enabled_on(p_date)
    and not exists (select 1 from public.milk_shifts where milk_date = p_date and shift = 'noon') then
    raise exception 'NOON_SHIFT_OFF';
  end if;
  if exists (select 1 from jsonb_array_elements(p_deliveries) x where (x->>'litres')::numeric < 0) then
    raise exception 'MILK_INVALID'; end if;
  if p_mode = 'per_animal' and
     coalesce((select sum((x->>'litres')::numeric) from jsonb_array_elements(p_animals) x),0) <> p_total then
    raise exception 'MILK_INVALID'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_deliveries) as d(
      customer_id uuid, litres numeric, rate numeric, amount_override numeric, receipt_account_id uuid
    ) join public.customers c on c.id = d.customer_id
    where (d.rate is not null and (d.rate <= 0 or d.rate > 1000000 or d.rate <> round(d.rate, 2)))
      or (d.receipt_account_id is not null and c.kind <> 'cash')
      or (d.amount_override is not null and (d.amount_override <= 0 or d.amount_override > 9999999999 or c.kind <> 'cash'))
  ) then
    raise exception 'MILK_RATE_OR_ACCOUNT_INVALID' using errcode = 'P0001';
  end if;
  insert into public.milk_shifts(milk_date,shift,total_litres,mode)
    values(p_date,p_shift,p_total,p_mode)
    on conflict(milk_date,shift) do update set total_litres=excluded.total_litres,
      mode=excluded.mode, updated_at=now() returning id into v_id;
  if p_mode = 'per_animal' then
    delete from public.animal_milk am where am.shift_id = v_id
      and not exists (select 1 from jsonb_array_elements(p_animals) x
        where (x->>'animal_id')::uuid = am.animal_id);
    insert into public.animal_milk(shift_id,animal_id,litres)
      select v_id,(x->>'animal_id')::uuid,(x->>'litres')::numeric from jsonb_array_elements(p_animals) x
      on conflict(shift_id,animal_id) do update set litres=excluded.litres;
  else
    delete from public.animal_milk where shift_id = v_id;
  end if;
  delete from public.milk_deliveries md where md.delivery_date=p_date and md.shift=p_shift
    and not exists (select 1 from jsonb_array_elements(p_deliveries) x
      where (x->>'customer_id')::uuid=md.customer_id and (x->>'litres')::numeric>0);
    insert into public.milk_deliveries(delivery_date,shift,customer_id,litres,rate,amount_override,receipt_account_id)
    select p_date,p_shift,d.customer_id,d.litres,d.rate,d.amount_override,d.receipt_account_id
    from jsonb_to_recordset(p_deliveries) as d(
      customer_id uuid, litres numeric, rate numeric, amount_override numeric, receipt_account_id uuid
    ) where d.litres > 0
    on conflict(delivery_date,shift,customer_id) do update
      set litres=excluded.litres,
          rate=coalesce(excluded.rate, public.milk_deliveries.rate),
          amount_override=excluded.amount_override,
          receipt_account_id=coalesce(excluded.receipt_account_id, public.milk_deliveries.receipt_account_id);
  return v_id;
end $$;

revoke all on function public.save_milk_entry(date,text,numeric,text,jsonb,jsonb) from public;
grant execute on function public.save_milk_entry(date,text,numeric,text,jsonb,jsonb) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.save_milk_entry(date,text,numeric,text,jsonb,jsonb) to anon;
  end if;
end $$;
