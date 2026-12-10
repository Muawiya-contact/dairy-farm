-- Keep a sale receipt independent of later audited delivery or payment corrections.
create table public.khata_milk_receipts (
  id uuid primary key,
  customer_id uuid not null references public.customers(id) on delete restrict,
  sale_date date not null,
  shift text not null check (shift in ('morning','noon','evening')),
  created_at timestamptz not null default now(),
  details jsonb not null check (jsonb_typeof(details) = 'object')
);
create index khata_milk_receipts_customer_idx on public.khata_milk_receipts(customer_id, sale_date, created_at);
alter table public.khata_milk_receipts enable row level security;
revoke all on public.khata_milk_receipts from public, anon, authenticated;
grant select on public.khata_milk_receipts to authenticated;
create policy khata_milk_receipts_owner_read on public.khata_milk_receipts
  for select to authenticated using ((select private.is_app_owner()));

create function public.save_khata_milk_sale(
  p_id uuid, p_customer uuid, p_date date, p_shift text, p_version timestamptz,
  p_litres numeric, p_rate numeric, p_received numeric, p_account uuid,
  p_payment_date date, p_advance numeric
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_shift public.milk_shifts%rowtype;
  v_delivery public.milk_deliveries%rowtype;
  v_account public.accounts%rowtype;
  v_customer public.customers%rowtype;
  v_receipt jsonb;
  v_request jsonb;
  v_before numeric;
  v_bill numeric;
  v_advance numeric;
  v_after numeric;
  v_delivery_id uuid;
  v_payment_id uuid;
begin
  if not (private.is_app_owner() or private.demo_access_enabled()) then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  if p_id is null or p_customer is null or p_shift is null or p_shift not in ('morning','noon','evening')
    or p_date is null or p_date > public.farm_today()
    or p_litres is null or not (p_litres between 0.01 and 3000) or p_litres <> round(p_litres, 2)
    or p_rate is null or not (p_rate between 0.01 and 1000000) or p_rate <> round(p_rate, 2)
    or p_received is null or not (p_received between 0 and 9999999999.99) or p_received <> round(p_received, 2)
    or (p_advance is not null and (not (p_advance between 0 and 9999999999.99) or p_advance <> round(p_advance, 2)))
    or (p_received > 0 and (p_account is null or p_payment_date is null or p_payment_date < p_date
      or p_payment_date > public.farm_today())) then
    raise exception 'KHATA_SALE_INVALID: doodh, raqam aur tareekh check karein';
  end if;

  v_request := jsonb_build_array(p_customer, p_date, p_shift, p_litres, p_rate, p_received, p_account, p_payment_date, p_advance);
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select details into v_receipt from public.khata_milk_receipts where id = p_id;
  if found then
    if v_receipt->'request' is distinct from v_request then
      raise exception 'KHATA_SALE_ID_REUSED: nayi sale dobara kholein';
    end if;
    return v_receipt - 'request';
  end if;

  -- Follow the checked milk writer lock order: shift, then customer.
  if p_version is null then
    if p_shift = 'noon' and not public.noon_enabled_on(p_date) then
      raise exception 'NOON_SHIFT_OFF';
    end if;
    insert into public.milk_shifts(milk_date, shift, total_litres, mode)
      values (p_date, p_shift, 0, 'total') on conflict (milk_date, shift) do nothing returning * into v_shift;
  else
    select * into v_shift from public.milk_shifts where milk_date = p_date and shift = p_shift for update;
  end if;
  if v_shift.id is null or (p_version is not null and v_shift.updated_at is distinct from p_version) then
    raise exception 'MILK_STALE';
  end if;

  select * into v_customer from public.customers where id = p_customer for update;
  if v_customer.id is null or not v_customer.active or v_customer.kind not in ('regular','contractor')
    or v_customer.opening_date > p_date then
    raise exception 'KHATA_SALE_CUSTOMER: chalu Khata customer chunein';
  end if;
  select balance into v_before from public.customer_balances where customer_id = p_customer;
  select * into v_delivery from public.milk_deliveries
    where delivery_date = p_date and shift = p_shift and customer_id = p_customer;
  if v_delivery.id is not null and v_delivery.rate is distinct from p_rate then
    raise exception 'KHATA_SALE_RATE: is shift ki pehli sale ka rate istemal karein';
  end if;
  if coalesce(v_delivery.litres, 0) + p_litres > 3000 then
    raise exception 'KHATA_SALE_INVALID: aik shift mein customer ko 3000 L tak darj karein';
  end if;
  if v_delivery.id is null then
    insert into public.milk_deliveries(delivery_date, shift, customer_id, litres, rate)
      values (p_date, p_shift, p_customer, p_litres, p_rate)
      returning amount, id into v_bill, v_delivery_id;
  else
    update public.milk_deliveries set litres = litres + p_litres where id = v_delivery.id
      returning amount - v_delivery.amount, id into v_bill, v_delivery_id;
  end if;
  if v_bill <= 0 then raise exception 'KHATA_SALE_INVALID: bill kam az kam aik paisa ho'; end if;
  v_advance := coalesce(p_advance, least(greatest(-v_before, 0), v_bill));
  if v_advance > least(greatest(-v_before, 0), v_bill) then
    raise exception 'KHATA_ADVANCE_CHANGED: advance ka hisaab dobara check karein';
  end if;

  if p_received > 0 then
    select * into v_account from public.accounts where id = p_account and active
      and kind in ('cash','bank') and opening_date <= p_payment_date for share;
    if not found then raise exception 'PAYMENT_ACCOUNT_REQUIRED'; end if;
    insert into public.payments(id, customer_id, payment_date, kind, amount, method, account_id, note)
      values (p_id, p_customer, p_payment_date, 'payment', p_received, v_account.kind, p_account,
        'Doodh ki Khata sale: ' || p_id)
      returning id into v_payment_id;
  end if;
  select balance into v_after from public.customer_balances where customer_id = p_customer;
  select updated_at into p_version from public.milk_shifts where id = v_shift.id;
  v_receipt := jsonb_build_object(
    'id', p_id, 'customer_id', p_customer, 'delivery_id', v_delivery_id, 'payment_id', v_payment_id,
    'sale_date', p_date, 'payment_date', case when p_received > 0 then p_payment_date end,
    'method', v_account.kind, 'litres', p_litres, 'rate', p_rate, 'bill', v_bill,
    'received', p_received, 'previous_outstanding', greatest(v_before, 0),
    'previous_advance', greatest(-v_before, 0), 'advance_adjusted', v_advance,
    'outstanding', greatest(v_after, 0), 'advance_balance', greatest(-v_after, 0),
    'status', case when p_received + v_advance > v_bill and v_after < 0 then 'advance'
      when p_received + v_advance >= v_bill then 'paid'
      when p_received + v_advance > 0 then 'partial' else 'due' end,
    'updated_at', p_version);
  insert into public.khata_milk_receipts(id, customer_id, sale_date, shift, details)
    values (p_id, p_customer, p_date, p_shift, v_receipt || jsonb_build_object('request', v_request));
  return v_receipt;
end $$;

revoke all on function public.save_khata_milk_sale(uuid,uuid,date,text,timestamptz,numeric,numeric,numeric,uuid,date,numeric) from public, anon, authenticated;
grant execute on function public.save_khata_milk_sale(uuid,uuid,date,text,timestamptz,numeric,numeric,numeric,uuid,date,numeric) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select on public.khata_milk_receipts to anon;
    create policy khata_milk_receipts_demo_read on public.khata_milk_receipts
      for select to anon using ((select private.demo_access_enabled()));
    grant execute on function public.save_khata_milk_sale(uuid,uuid,date,text,timestamptz,numeric,numeric,numeric,uuid,date,numeric) to anon;
  end if;
end $$;

-- Snapshot new independent collections so later corrections preserve the issued receipt.
create table public.khata_payment_receipts (
  id uuid primary key,
  customer_id uuid not null references public.customers(id) on delete restrict,
  payment_date date not null,
  created_at timestamptz not null default now(),
  amount numeric(12,2) not null check (amount > 0),
  method text not null,
  before_balance numeric not null,
  after_balance numeric not null
);
create index khata_payment_receipts_customer_idx on public.khata_payment_receipts(customer_id, payment_date, created_at);
alter table public.khata_payment_receipts enable row level security;
revoke all on public.khata_payment_receipts from public, anon, authenticated;
grant select on public.khata_payment_receipts to authenticated;
create policy khata_payment_receipts_owner_read on public.khata_payment_receipts
  for select to authenticated using ((select private.is_app_owner()));
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select on public.khata_payment_receipts to anon;
    create policy khata_payment_receipts_demo_read on public.khata_payment_receipts
      for select to anon using ((select private.demo_access_enabled()));
  end if;
end $$;

create function private.snapshot_khata_payment_receipt() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_balance numeric;
begin
  select balance into v_balance from public.customer_balances where customer_id = new.customer_id;
  insert into public.khata_payment_receipts(id, customer_id, payment_date, amount, method, before_balance, after_balance)
    values (new.id, new.customer_id, new.payment_date, new.amount, new.method, v_balance + new.amount, v_balance);
  return new;
end $$;
revoke all on function private.snapshot_khata_payment_receipt() from public, anon, authenticated;
create trigger snapshot_khata_payment_receipt after insert on public.payments
  for each row when (new.kind = 'payment' and new.delivery_id is null and new.method is not null and new.amount > 0)
  execute function private.snapshot_khata_payment_receipt();

create function public.khata_collection_summary(p_date date)
returns table (received numeric, outstanding numeric, advance numeric)
language sql stable security invoker set search_path = '' as $$
  select (
    select coalesce(sum(p.amount), 0) from public.payments p join public.customers c on c.id=p.customer_id
    where p.payment_date=p_date and p.kind='payment' and c.kind in ('regular','contractor','company')
  ), coalesce(sum(greatest(b.balance, 0)), 0), coalesce(sum(greatest(-b.balance, 0)), 0)
  from public.customer_balances b where b.kind in ('regular','contractor','company');
$$;
revoke all on function public.khata_collection_summary(date) from public, anon, authenticated;
grant execute on function public.khata_collection_summary(date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.khata_collection_summary(date) to anon;
  end if;
end $$;
