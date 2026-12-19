-- #112 Direct milk cash sales (no customer record).
-- One row = one sale. Writes only through security-definer RPCs.
-- Non-voided sales reduce chiller milk exactly once at their shift and put
-- money into the chosen cash/bank account via account_entries.
-- Old customer-linked cash deliveries are untouched and still reported.

create table public.milk_cash_sales (
  id uuid primary key default gen_random_uuid(),
  sale_no bigint generated always as identity unique,
  sale_date date not null,
  shift text not null check (shift in ('morning','noon','evening')),
  litres numeric(10,2) not null check (litres > 0 and litres <= 5000),
  rate numeric(10,2) not null check (rate > 0 and rate <= 99999999.99),
  calculated_amount numeric(12,2) not null check (calculated_amount >= 0),
  final_amount numeric(12,2) not null check (final_amount > 0 and final_amount <= 9999999999.99),
  amount_adjusted boolean generated always as (final_amount <> calculated_amount) stored,
  account_id uuid not null references public.accounts(id) on delete restrict,
  note text check (note is null or char_length(btrim(note)) between 1 and 200),
  request_id uuid not null unique,
  voided_at timestamptz,
  voided_by uuid,
  void_reason text,
  version integer not null default 1,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (calculated_amount = round(litres * rate, 2)),
  check ((voided_at is null and void_reason is null and voided_by is null)
      or (voided_at is not null and char_length(btrim(void_reason)) between 3 and 200))
);
create index milk_cash_sales_date_shift_idx on public.milk_cash_sales(sale_date, shift) where voided_at is null;
create index milk_cash_sales_account_idx on public.milk_cash_sales(account_id, sale_date);

create trigger milk_cash_sales_touch before update on public.milk_cash_sales
  for each row execute function public.trg_touch();
create trigger subscription_write_guard before insert or update or delete on public.milk_cash_sales
  for each row execute function private.guard_subscription_write();
create trigger milk_cash_sales_month_lock before insert or update or delete on public.milk_cash_sales
  for each row execute function public.trg_month_lock('sale_date');

-- A sale row is never deleted and its money/milk facts never change; only the void fields may.
create or replace function public.trg_milk_cash_sale_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'MILK_CASH_SALE_IMMUTABLE' using errcode = 'P0001'; end if;
  if (new.sale_date, new.shift, new.litres, new.rate, new.calculated_amount, new.final_amount, new.account_id,
      new.request_id, new.note, new.created_at, new.created_by)
     is distinct from (old.sale_date, old.shift, old.litres, old.rate, old.calculated_amount, old.final_amount,
      old.account_id, old.request_id, old.note, old.created_at, old.created_by)
     or (old.voided_at is not null) then
    raise exception 'MILK_CASH_SALE_IMMUTABLE' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger milk_cash_sales_immutable before update or delete on public.milk_cash_sales
  for each row execute function public.trg_milk_cash_sale_immutable();

alter table public.milk_cash_sales enable row level security;
revoke all on public.milk_cash_sales from public, anon, authenticated;
grant select on public.milk_cash_sales to authenticated;
create policy owner_select on public.milk_cash_sales for select to authenticated
  using ((select private.is_app_owner()));
create policy assistant_milk_cash_sales_select on public.milk_cash_sales for select to authenticated
  using ((select private.has_farm_permission('milk.view')));
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    create policy demo_select on public.milk_cash_sales for select to anon
      using ((select private.demo_access_enabled()));
    grant select on public.milk_cash_sales to anon;
  end if;
end $$;

-- ── Helpers ─────────────────────────────────────────────────────────
create or replace function private.milk_cash_sale_can(p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then private.demo_access_enabled()
              else private.has_farm_permission(p_permission) end
$$;
revoke all on function private.milk_cash_sale_can(text) from public, anon, authenticated;

create or replace function private.milk_shift_order(p_shift text) returns integer
language sql immutable set search_path = '' as $$
  select case p_shift when 'morning' then 1 when 'noon' then 2 else 3 end
$$;
revoke all on function private.milk_shift_order(text) from public, anon, authenticated;

-- Milk that can still be sold in one shift: chiller before the shift + this
-- shift's production - its saved milk hold - everything already allocated in it.
create or replace function private.milk_shift_sellable(p_date date, p_shift text) returns numeric
language sql stable security definer set search_path = '' as $$
  with s as (select id, total_litres from public.milk_shifts where milk_date = p_date and shift = p_shift),
  prior as (
    select coalesce(sum(x.l), 0) litres from (
      select m.total_litres l from public.milk_shifts m
        where m.milk_date < p_date or (m.milk_date = p_date and private.milk_shift_order(m.shift) < private.milk_shift_order(p_shift))
      union all select -d.litres from public.milk_deliveries d
        where d.delivery_date < p_date or (d.delivery_date = p_date and private.milk_shift_order(d.shift) < private.milk_shift_order(p_shift))
      union all select -d.litres from public.milk_dispositions d left join public.milk_shifts m on m.id = d.shift_id
        where d.milk_date < p_date or (d.milk_date = p_date and d.shift_id is not null and private.milk_shift_order(m.shift) < private.milk_shift_order(p_shift))
      union all select -c.litres from public.milk_cash_sales c
        where c.voided_at is null and (c.sale_date < p_date or (c.sale_date = p_date and private.milk_shift_order(c.shift) < private.milk_shift_order(p_shift)))
    ) x
  )
  select prior.litres + s.total_litres
    - coalesce((select sum(d.litres) from public.milk_dispositions d where d.shift_id = s.id), 0)
    - coalesce((select sum(d.litres) from public.milk_deliveries d where d.delivery_date = p_date and d.shift = p_shift), 0)
    - coalesce((select sum(c.litres) from public.milk_cash_sales c where c.voided_at is null and c.sale_date = p_date and c.shift = p_shift), 0)
  from s cross join prior
$$;
revoke all on function private.milk_shift_sellable(date, text) from public, anon, authenticated;

create or replace function private.milk_cash_sale_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'sale_no', c.sale_no, 'sale_date', c.sale_date, 'shift', c.shift,
    'litres', c.litres, 'rate', c.rate, 'calculated_amount', c.calculated_amount, 'final_amount', c.final_amount,
    'amount_adjusted', c.amount_adjusted, 'account_id', c.account_id, 'account_name', a.name, 'note', c.note,
    'voided_at', c.voided_at, 'void_reason', c.void_reason, 'version', c.version, 'source', 'direct',
    'created_at', c.created_at)
  from public.milk_cash_sales c join public.accounts a on a.id = c.account_id where c.id = p_id
$$;
revoke all on function private.milk_cash_sale_json(uuid) from public, anon, authenticated;

-- ── Write RPCs ──────────────────────────────────────────────────────
create or replace function public.record_milk_cash_sale(
  p_request_id uuid, p_date date, p_shift text, p_litres numeric, p_rate numeric,
  p_final_amount numeric, p_account_id uuid, p_note text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_existing public.milk_cash_sales%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_sellable numeric;
  v_id uuid;
begin
  if not private.milk_cash_sale_can('milk.create') then raise exception 'MILK_CASH_SALE_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_request_id is null then raise exception 'MILK_CASH_SALE_REQUEST_REUSED' using errcode = '22023'; end if;
  -- Same request again (double click / network retry): return the first sale.
  select * into v_existing from public.milk_cash_sales where request_id = p_request_id;
  if found then
    if (v_existing.sale_date, v_existing.shift, v_existing.litres, v_existing.rate, v_existing.final_amount, v_existing.account_id, v_existing.note)
       is not distinct from (p_date, p_shift, p_litres, p_rate, p_final_amount, p_account_id, v_note) then
      return private.milk_cash_sale_json(v_existing.id);
    end if;
    raise exception 'MILK_CASH_SALE_REQUEST_REUSED' using errcode = '22023';
  end if;
  if p_date is null or p_date > public.farm_today() then raise exception 'MILK_CASH_SALE_DATE_INVALID' using errcode = '22023'; end if;
  if p_shift is null or p_shift not in ('morning','noon','evening') then raise exception 'MILK_CASH_SALE_SHIFT_INVALID' using errcode = '22023'; end if;
  if p_litres is null or p_litres <= 0 or p_litres > 5000 or p_litres <> round(p_litres, 2) then raise exception 'MILK_CASH_SALE_LITRES_INVALID' using errcode = '22023'; end if;
  if p_rate is null or p_rate <= 0 or p_rate > 99999999.99 or p_rate <> round(p_rate, 2) then raise exception 'MILK_CASH_SALE_RATE_INVALID' using errcode = '22023'; end if;
  if p_final_amount is null or p_final_amount <= 0 or p_final_amount > 9999999999.99 or p_final_amount <> round(p_final_amount, 2) then
    raise exception 'MILK_CASH_SALE_AMOUNT_INVALID' using errcode = '22023'; end if;
  if v_note is not null and char_length(v_note) > 200 then raise exception 'MILK_CASH_SALE_NOTE_TOO_LONG' using errcode = '22023'; end if;
  if not exists (select 1 from public.accounts a where a.id = p_account_id and a.active and a.kind in ('cash','bank') and a.opening_date <= p_date) then
    raise exception 'MILK_CASH_SALE_ACCOUNT_INVALID' using errcode = '22023'; end if;
  -- Same lock as the chiller guards: two sales cannot both spend the last litres.
  perform pg_advisory_xact_lock(59429, 1);
  if not exists (select 1 from public.milk_shifts where milk_date = p_date and shift = p_shift) then
    raise exception 'MILK_CASH_SALE_SHIFT_NOT_SAVED' using errcode = '22023'; end if;
  v_sellable := private.milk_shift_sellable(p_date, p_shift);
  if p_litres > v_sellable then
    raise exception 'MILK_CASH_SALE_EXCEEDS_AVAILABLE' using errcode = 'P0001', detail = greatest(v_sellable, 0)::text;
  end if;
  insert into public.milk_cash_sales(sale_date, shift, litres, rate, calculated_amount, final_amount, account_id, note, request_id)
  values (p_date, p_shift, p_litres, p_rate, round(p_litres * p_rate, 2), p_final_amount, p_account_id, v_note, p_request_id)
  returning id into v_id;
  return private.milk_cash_sale_json(v_id);
end $$;

create or replace function public.void_milk_cash_sale(p_id uuid, p_expected_version integer, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.milk_cash_sales%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.milk_cash_sale_can('milk.delete') then raise exception 'MILK_CASH_SALE_NOT_ALLOWED' using errcode = '42501'; end if;
  select * into v from public.milk_cash_sales where id = p_id for update;
  if not found then raise exception 'MILK_CASH_SALE_NOT_FOUND' using errcode = 'P0002'; end if;
  if v.voided_at is not null then raise exception 'MILK_CASH_SALE_ALREADY_VOIDED' using errcode = '22023'; end if;
  if p_expected_version is not null and p_expected_version <> v.version then raise exception 'MILK_CASH_SALE_STALE' using errcode = '40001'; end if;
  if char_length(v_reason) not between 3 and 200 then raise exception 'MILK_CASH_SALE_REASON_REQUIRED' using errcode = '22023'; end if;
  update public.milk_cash_sales set voided_at = now(), voided_by = auth.uid(), void_reason = v_reason, version = version + 1
  where id = p_id;
  return private.milk_cash_sale_json(p_id);
end $$;

-- ── Read RPCs (direct + old customer-linked cash deliveries) ─────────
create or replace function private.milk_cash_sale_rows(p_from date, p_to date)
returns table (id uuid, sale_no bigint, sale_date date, shift text, litres numeric, rate numeric,
  calculated_amount numeric, final_amount numeric, amount_adjusted boolean, account_id uuid, account_name text,
  note text, voided_at timestamptz, void_reason text, version integer, source text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.sale_no, c.sale_date, c.shift, c.litres, c.rate, c.calculated_amount, c.final_amount,
    c.amount_adjusted, c.account_id, a.name, c.note, c.voided_at, c.void_reason, c.version, 'direct', c.created_at
  from public.milk_cash_sales c join public.accounts a on a.id = c.account_id
  where c.sale_date between p_from and p_to
  union all
  select d.id, null::bigint, d.delivery_date, d.shift, d.litres, d.rate, round(d.litres * coalesce(d.rate, 0), 2), d.amount,
    d.amount_override is not null and d.amount_override <> round(d.litres * coalesce(d.rate, 0), 2),
    coalesce(p.account_id, d.receipt_account_id), coalesce(pa.name, ra.name, 'Farm galla'), null::text, null::timestamptz, null::text,
    0, 'legacy', d.created_at
  from public.milk_deliveries d join public.customers cu on cu.id = d.customer_id and cu.kind = 'cash'
  left join lateral (select x.account_id from public.payments x where x.delivery_id = d.id and x.kind = 'payment' order by x.created_at limit 1) p on true
  left join public.accounts pa on pa.id = p.account_id
  left join public.accounts ra on ra.id = d.receipt_account_id
  where d.delivery_date between p_from and p_to
$$;
revoke all on function private.milk_cash_sale_rows(date, date) from public, anon, authenticated;

create or replace function public.milk_cash_sales_page(
  p_from date, p_to date, p_shift text default null, p_account_id uuid default null,
  p_include_voided boolean default true, p_limit integer default 50, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not private.milk_cash_sale_can('milk.view') then raise exception 'MILK_CASH_SALE_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'REPORT_PERIOD_INVALID'; end if;
  with r as (
    select * from private.milk_cash_sale_rows(p_from, p_to) x
    where (p_shift is null or x.shift = p_shift) and (p_account_id is null or x.account_id = p_account_id)
      and (coalesce(p_include_voided, true) or x.voided_at is null)
  ), page as (
    select * from r order by r.sale_date desc, private.milk_shift_order(r.shift) desc, r.created_at desc, r.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by page.sale_date desc, private.milk_shift_order(page.shift) desc, page.created_at desc, page.id) from page), '[]'::jsonb),
    'total_count', (select count(*) from r)) into v;
  return v;
end $$;

create or replace function public.milk_cash_sale_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not private.milk_cash_sale_can('milk.view') then raise exception 'MILK_CASH_SALE_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'REPORT_PERIOD_INVALID'; end if;
  with r as (select * from private.milk_cash_sale_rows(p_from, p_to)), live as (select * from r where voided_at is null)
  select jsonb_build_object(
    'litres', coalesce((select sum(litres) from live), 0),
    'amount', coalesce((select sum(final_amount) from live), 0),
    'average_rate', coalesce((select round(sum(final_amount) / nullif(sum(litres), 0), 2) from live), 0),
    'adjusted_count', (select count(*) from live where amount_adjusted),
    'adjustment', coalesce((select sum(final_amount - calculated_amount) from live where amount_adjusted), 0),
    'voided_count', (select count(*) from r where voided_at is not null),
    'voided_amount', coalesce((select sum(final_amount) from r where voided_at is not null), 0),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('account_id', g.account_id, 'account_name', g.account_name, 'amount', g.amount) order by g.amount desc)
       from (select account_id, max(account_name) account_name, sum(final_amount) amount from live group by account_id) g), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- ── Existing stock / report / money functions now include direct sales ──

create or replace function public.trg_milk_distribution_daily_balance_check()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_from date;
  v_negative_date date;
  v_negative_shift text;
begin
  if tg_table_name = 'milk_shifts' then
    if tg_op = 'INSERT' then v_from := new.milk_date;
    elsif tg_op = 'DELETE' then v_from := old.milk_date;
    else v_from := least(old.milk_date, new.milk_date);
    end if;
  elsif tg_table_name = 'milk_deliveries' then
    if tg_op = 'INSERT' then v_from := new.delivery_date;
    elsif tg_op = 'DELETE' then v_from := old.delivery_date;
    else v_from := least(old.delivery_date, new.delivery_date);
    end if;
  elsif tg_table_name = 'milk_cash_sales' then
    if tg_op = 'INSERT' then v_from := new.sale_date;
    elsif tg_op = 'DELETE' then v_from := old.sale_date;
    else v_from := least(old.sale_date, new.sale_date);
    end if;
  else
    if tg_op = 'INSERT' then v_from := new.milk_date;
    elsif tg_op = 'DELETE' then v_from := old.milk_date;
    else v_from := least(old.milk_date, new.milk_date);
    end if;
  end if;

  -- Serialize commit-time checks so concurrent entries cannot both spend the
  -- same chiller litres based on snapshots that omit the other transaction.
  perform pg_advisory_xact_lock(59429, 1);

  with prior_balance as (
    select coalesce(sum(movement_litres), 0) as litres
    from (
      select total_litres as movement_litres from public.milk_shifts where milk_date < v_from
      union all select -litres from public.milk_deliveries where delivery_date < v_from
      union all select -litres from public.milk_cash_sales where voided_at is null and sale_date < v_from
      union all select -litres from public.milk_dispositions where milk_date < v_from
    ) prior
  ), ordered_movements as (
    select movement_date, shift_order, sum(movement_litres) as litres
    from (
      select s.milk_date as movement_date,
        case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end as shift_order,
        s.total_litres as movement_litres
      from public.milk_shifts s where s.milk_date >= v_from
      union all
      select d.delivery_date,
        case d.shift when 'morning' then 1 when 'noon' then 2 else 3 end,
        -d.litres
      from public.milk_deliveries d where d.delivery_date >= v_from
      union all
      select c.sale_date,
        case c.shift when 'morning' then 1 when 'noon' then 2 else 3 end,
        -c.litres
      from public.milk_cash_sales c where c.voided_at is null and c.sale_date >= v_from
      union all
      select d.milk_date,
        case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end,
        -d.litres
      from public.milk_dispositions d
      join public.milk_shifts s on s.id = d.shift_id
      where d.milk_date >= v_from
      union all
      -- Day-level unassigned waste has no shift timestamp; it is recorded
      -- after that day's Subah, Dopehr and Shaam allocations.
      select d.milk_date, 4, -d.litres
      from public.milk_dispositions d
      where d.milk_date >= v_from and d.shift_id is null
    ) movements
    group by movement_date, shift_order
  ), balances as (
    select movement_date, shift_order,
      prior_balance.litres + sum(ordered_movements.litres) over (
        order by movement_date, shift_order rows between unbounded preceding and current row
      ) as litres
    from ordered_movements cross join prior_balance
  )
  select movement_date, case shift_order when 1 then 'morning' when 2 then 'noon' when 3 then 'evening' else 'day-end waste' end
    into v_negative_date, v_negative_shift
  from balances
  where litres < 0
  order by movement_date, shift_order
  limit 1;

  if v_negative_date is not null then
    raise exception 'MILK_DISTRIBUTION_EXCEEDS_AVAILABLE'
      using errcode = 'P0001', detail = v_negative_date::text || ' ' || v_negative_shift;
  end if;
  return null;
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
  elsif tg_table_name = 'milk_cash_sales' then
    if tg_op = 'DELETE' then v_date := old.sale_date; v_shift := old.shift;
    else v_date := new.sale_date; v_shift := new.shift; end if;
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
    select -c.litres from public.milk_cash_sales c
    where c.voided_at is null and (c.sale_date < v_date or (c.sale_date=v_date
      and case c.shift when 'morning' then 1 when 'noon' then 2 else 3 end
        < case v_shift when 'morning' then 1 when 'noon' then 2 else 3 end))
    union all
    select -d.litres from public.milk_dispositions d
    left join public.milk_shifts s on s.id=d.shift_id
    where d.milk_date < v_date or (d.milk_date=v_date and d.shift_id is not null
      and case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end
        < case v_shift when 'morning' then 1 when 'noon' then 2 else 3 end)
  ) prior_stock;
  select coalesce((select sum(litres) from public.milk_deliveries where delivery_date=v_date and shift=v_shift),0)
       + coalesce((select sum(litres) from public.milk_dispositions where shift_id=v_shift_id and disposition_type <> 'withheld'),0)
       + coalesce((select sum(litres) from public.milk_cash_sales where voided_at is null and sale_date=v_date and shift=v_shift),0)
    into v_allocated;
  if v_allocated > v_opening+v_total-v_required_hold then raise exception 'MILK_WITHDRAWAL_ALLOCATION_BLOCKED' using errcode='P0001'; end if;
  return null;
end $$;

create or replace function public.milk_day_distribution_summary(p_date date)
returns table (
  report_date date, opening_litres numeric, produced_litres numeric, available_litres numeric,
  khata_litres numeric, cash_litres numeric, free_litres numeric, farm_use_litres numeric,
  wasted_litres numeric, allocated_litres numeric, remaining_litres numeric,
  khata_amount numeric, cash_sale_amount numeric, cash_received numeric
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if p_date is null or p_date > public.farm_today() then raise exception 'REPORT_PERIOD_INVALID'; end if;
  return query with opening as (
    select coalesce((select sum(total_litres) from public.milk_shifts where milk_date < p_date),0)
      - coalesce((select sum(litres) from public.milk_deliveries where delivery_date < p_date),0)
      - coalesce((select sum(litres) from public.milk_dispositions where milk_date < p_date),0)
      - coalesce((select sum(litres) from public.milk_cash_sales where voided_at is null and sale_date < p_date),0) litres
  ), production as (
    select coalesce(sum(total_litres),0) litres from public.milk_shifts where milk_date=p_date
  ), deliveries as (
    select coalesce(sum(d.litres) filter (where c.kind in ('regular','contractor','company')),0) khata_litres,
      coalesce(sum(d.litres) filter (where c.kind='cash'),0) cash_litres,
      coalesce(sum(d.litres) filter (where c.kind='free'),0) legacy_free_litres,
      coalesce(sum(d.litres),0) total_litres,
      coalesce(sum(d.amount) filter (where c.kind in ('regular','contractor')),0) khata_amount,
      coalesce(sum(d.amount) filter (where c.kind='cash'),0) cash_sale_amount
    from public.milk_deliveries d join public.customers c on c.id=d.customer_id where d.delivery_date=p_date
  ), dispositions as (
    select coalesce(sum(litres) filter (where disposition_type='free'),0) free_litres,
      coalesce(sum(litres) filter (where disposition_type='internal'),0) farm_use_litres,
      coalesce(sum(litres) filter (where disposition_type='wastage'),0) wasted_litres,
      coalesce(sum(litres),0) total_litres
    from public.milk_dispositions where milk_date=p_date
  ), direct as (
    select coalesce(sum(litres),0) litres, coalesce(sum(final_amount),0) amount
    from public.milk_cash_sales where voided_at is null and sale_date=p_date
  ), collections as (
    select coalesce(sum(p.amount),0) amount
    from public.payments p join public.milk_deliveries d on d.id=p.delivery_id
      join public.customers c on c.id=d.customer_id
    where d.delivery_date=p_date and c.kind='cash'
  )
  select p_date,o.litres,p.litres,o.litres+p.litres,d.khata_litres,d.cash_litres+ds.litres,
    d.legacy_free_litres+x.free_litres,x.farm_use_litres,x.wasted_litres,
    d.total_litres+x.total_litres+ds.litres,o.litres+p.litres-d.total_litres-x.total_litres-ds.litres,
    d.khata_amount,d.cash_sale_amount+ds.amount,c.amount+ds.amount
  from opening o cross join production p cross join deliveries d cross join dispositions x cross join collections c cross join direct ds;
end $$;

create or replace function public.milk_report_distribution_shifts(p_from date, p_to date)
returns table (
  report_date date, milk_shift text, opening_litres numeric, produced_litres numeric, available_litres numeric,
  khata_litres numeric, cash_litres numeric, free_litres numeric,
  farm_use_litres numeric, wasted_litres numeric, allocated_litres numeric, remaining_litres numeric,
  khata_delivery_amount numeric, cash_sale_amount numeric, cash_received numeric, galla_cash_received numeric,
  free_details jsonb, farm_use_details jsonb, waste_details jsonb
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  perform public.assert_report_period(p_from, p_to);
  return query with dates as (
    select distinct s.milk_date from public.milk_shifts s where s.milk_date between p_from and p_to
  ), daily_opening as (
    select d.milk_date,
      coalesce((select sum(s.total_litres) from public.milk_shifts s where s.milk_date < d.milk_date),0)
      - coalesce((select sum(x.litres) from public.milk_deliveries x where x.delivery_date < d.milk_date),0)
      - coalesce((select sum(x.litres) from public.milk_dispositions x where x.milk_date < d.milk_date),0)
      - coalesce((select sum(x.litres) from public.milk_cash_sales x where x.voided_at is null and x.sale_date < d.milk_date),0) opening_litres
    from dates d
  ), last_shift as (
    select distinct on (s.milk_date) s.milk_date, s.id, s.shift
    from public.milk_shifts s where s.milk_date between p_from and p_to
    order by s.milk_date, case s.shift when 'morning' then 1 when 'noon' then 2 else 3 end desc
  ), deliveries as (
    select x.delivery_date,x.shift,
      coalesce(sum(x.litres) filter (where c.kind in ('regular','contractor','company')),0) khata_litres,
      coalesce(sum(x.litres) filter (where c.kind='cash'),0) cash_litres,
      coalesce(sum(x.litres) filter (where c.kind='free'),0) free_litres,
      coalesce(sum(x.litres),0) total_litres,
      coalesce(sum(x.amount) filter (where c.kind <> 'cash'),0) khata_amount,
      coalesce(sum(x.amount) filter (where c.kind='cash'),0) cash_sale_amount
    from public.milk_deliveries x join public.customers c on c.id=x.customer_id
    where x.delivery_date between p_from and p_to group by x.delivery_date,x.shift
  ), direct as (
    select c.sale_date, c.shift, sum(c.litres) litres, sum(c.final_amount) amount,
      coalesce(sum(c.final_amount) filter (where a.is_farm_cash),0) galla_amount
    from public.milk_cash_sales c join public.accounts a on a.id=c.account_id
    where c.voided_at is null and c.sale_date between p_from and p_to group by c.sale_date, c.shift
  ), disposition_groups as (
    select d.shift_id,
      coalesce(sum(d.litres) filter (where d.disposition_type='free'),0) free_litres,
      coalesce(sum(d.litres) filter (where d.disposition_type='internal'),0) farm_use_litres,
      coalesce(sum(d.litres) filter (where d.disposition_type='wastage'),0) wasted_litres,
      coalesce(sum(d.litres),0) total_litres
    from public.milk_dispositions d join public.milk_shifts s on s.id=d.shift_id
    where s.milk_date between p_from and p_to group by d.shift_id
    union all
    select s.id, 0::numeric, 0::numeric, sum(d.litres), sum(d.litres)
    from public.milk_dispositions d join last_shift s on s.milk_date=d.milk_date
    where d.shift_id is null and d.disposition_type='wastage'
    group by s.id
  ), dispositions as (
    select dg.shift_id, sum(dg.free_litres) free_litres, sum(dg.farm_use_litres) farm_use_litres,
      sum(dg.wasted_litres) wasted_litres, sum(dg.total_litres) total_litres
    from disposition_groups dg group by dg.shift_id
  ), payments as (
    select d.delivery_date,d.shift,
      coalesce(sum(p.amount) filter (where p.kind='payment' and p.payment_date=d.delivery_date),0) cash_received,
      coalesce(sum(p.amount) filter (where p.kind='payment' and p.payment_date=d.delivery_date and a.is_farm_cash),0) galla_cash_received
    from public.milk_deliveries d join public.customers c on c.id=d.customer_id and c.kind='cash'
    left join public.payments p on p.delivery_id=d.id left join public.accounts a on a.id=p.account_id
    where d.delivery_date between p_from and p_to group by d.delivery_date,d.shift
  ), detail_rows as (
    select d.delivery_date report_date,d.shift,'free'::text detail_type,
      jsonb_build_object('category',coalesce(c.free_reason,'legacy_free'),'recipient',c.name,'note',null,'litres',d.litres) detail
    from public.milk_deliveries d join public.customers c on c.id=d.customer_id
    where d.delivery_date between p_from and p_to and c.kind='free'
    union all
    select d.milk_date,s.shift,d.disposition_type,
      jsonb_build_object('category',d.category,'recipient',d.recipient,'note',d.note,'litres',d.litres)
    from public.milk_dispositions d join public.milk_shifts s on s.id=d.shift_id
    where s.milk_date between p_from and p_to
    union all
    select d.milk_date,s.shift,'wastage'::text,
      jsonb_build_object('category',d.category,'recipient',null,'note',d.note,'litres',d.litres)
    from public.milk_dispositions d join last_shift s on s.milk_date=d.milk_date
    where d.shift_id is null and d.disposition_type='wastage'
  ), details as (
    select x.report_date,x.shift,
      coalesce(jsonb_agg(x.detail order by x.detail->>'recipient',x.detail->>'category') filter (where x.detail_type='free'),'[]'::jsonb) free_details,
      coalesce(jsonb_agg(x.detail order by x.detail->>'recipient',x.detail->>'category') filter (where x.detail_type='internal'),'[]'::jsonb) farm_use_details,
      coalesce(jsonb_agg(x.detail order by x.detail->>'recipient',x.detail->>'category') filter (where x.detail_type='wastage'),'[]'::jsonb) waste_details
    from detail_rows x group by x.report_date,x.shift
  ), shift_rows as (
    select s.id,s.milk_date,s.shift,s.total_litres produced_litres,
      coalesce(d.khata_litres,0) khata_litres,coalesce(d.cash_litres,0)+coalesce(ds.litres,0) cash_litres,
      coalesce(d.free_litres,0)+coalesce(m.free_litres,0) free_litres,
      coalesce(m.farm_use_litres,0) farm_use_litres,coalesce(m.wasted_litres,0) wasted_litres,
      coalesce(d.total_litres,0)+coalesce(m.total_litres,0)+coalesce(ds.litres,0) allocated_litres,
      coalesce(d.khata_amount,0) khata_delivery_amount,coalesce(d.cash_sale_amount,0)+coalesce(ds.amount,0) cash_sale_amount,
      coalesce(p.cash_received,0)+coalesce(ds.amount,0) cash_received,coalesce(p.galla_cash_received,0)+coalesce(ds.galla_amount,0) galla_cash_received,
      coalesce(t.free_details,'[]'::jsonb) free_details,coalesce(t.farm_use_details,'[]'::jsonb) farm_use_details,
      coalesce(t.waste_details,'[]'::jsonb) waste_details,o.opening_litres
    from public.milk_shifts s join daily_opening o on o.milk_date=s.milk_date
    left join deliveries d on d.delivery_date=s.milk_date and d.shift=s.shift
    left join dispositions m on m.shift_id=s.id
    left join payments p on p.delivery_date=s.milk_date and p.shift=s.shift
    left join direct ds on ds.sale_date=s.milk_date and ds.shift=s.shift
    left join details t on t.report_date=s.milk_date and t.shift=s.shift
    where s.milk_date between p_from and p_to
  ), running as (
    select r.*,
      r.opening_litres + coalesce(sum(r.produced_litres-r.allocated_litres) over (
        partition by r.milk_date order by case r.shift when 'morning' then 1 when 'noon' then 2 else 3 end
        rows between unbounded preceding and 1 preceding
      ),0) shift_opening_litres
    from shift_rows r
  )
  select r.milk_date,r.shift,r.shift_opening_litres,r.produced_litres,
    r.shift_opening_litres+r.produced_litres,
    r.khata_litres,r.cash_litres,r.free_litres,r.farm_use_litres,r.wasted_litres,r.allocated_litres,
    r.shift_opening_litres+r.produced_litres-r.allocated_litres,
    r.khata_delivery_amount,r.cash_sale_amount,r.cash_received,r.galla_cash_received,
    r.free_details,r.farm_use_details,r.waste_details
  from running r
  order by r.milk_date,case r.shift when 'morning' then 1 when 'noon' then 2 else 3 end;
end $$;

create or replace function public.milk_report_distribution_daily(p_from date, p_to date)
returns table (
  report_date date, opening_litres numeric, produced_litres numeric, available_litres numeric,
  khata_litres numeric, cash_litres numeric, free_litres numeric, farm_use_litres numeric,
  wasted_litres numeric, allocated_litres numeric, remaining_litres numeric,
  khata_delivery_amount numeric, company_bill_amount numeric, khata_amount numeric, cash_sale_amount numeric, total_sales_amount numeric,
  cash_received numeric, galla_cash_received numeric,
  free_details jsonb, farm_use_details jsonb, waste_details jsonb
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  perform public.assert_report_period(p_from, p_to);
  return query
  with daily as (
    select d.report_date, d.opening_litres, d.produced_litres, d.available_litres, d.closing_litres
    from public.milk_report_daily(p_from, p_to) d
  ), deliveries as (
    select d.delivery_date,
      coalesce(sum(d.litres) filter (where c.kind in ('regular','contractor','company')),0) khata_litres,
      coalesce(sum(d.litres) filter (where c.kind='cash'),0) cash_litres,
      coalesce(sum(d.litres) filter (where c.kind='free'),0) free_litres,
      coalesce(sum(d.litres),0) total_litres,
      coalesce(sum(d.amount) filter (where c.kind <> 'cash'),0) khata_amount,
      coalesce(sum(d.amount) filter (where c.kind='cash'),0) cash_sale_amount
    from public.milk_deliveries d
    join public.customers c on c.id=d.customer_id
    where d.delivery_date between p_from and p_to
    group by d.delivery_date
  ), direct as (
    select c.sale_date, sum(c.litres) litres, sum(c.final_amount) amount,
      coalesce(sum(c.final_amount) filter (where a.is_farm_cash),0) galla_amount
    from public.milk_cash_sales c join public.accounts a on a.id=c.account_id
    where c.voided_at is null and c.sale_date between p_from and p_to group by c.sale_date
  ), dispositions as (
    select d.milk_date,
      coalesce(sum(d.litres) filter (where d.disposition_type='free'),0) free_litres,
      coalesce(sum(d.litres) filter (where d.disposition_type='internal'),0) farm_use_litres,
      coalesce(sum(d.litres) filter (where d.disposition_type='wastage'),0) wasted_litres,
      coalesce(sum(d.litres),0) total_litres
    from public.milk_dispositions d
    where d.milk_date between p_from and p_to
    group by d.milk_date
  ), company_bills as (
    select b.to_date, coalesce(sum(b.amount),0) amount
    from public.company_bills b
    where b.to_date between p_from and p_to
    group by b.to_date
  ), payments as (
    select p.payment_date,
      coalesce(sum(p.amount) filter (where p.kind='payment'),0) cash_received,
      coalesce(sum(p.amount) filter (
        where p.kind='payment' and d.id is not null and c.kind='cash' and a.is_farm_cash
      ),0) galla_cash_received
    from public.payments p
    left join public.milk_deliveries d on d.id=p.delivery_id
    left join public.customers c on c.id=d.customer_id
    left join public.accounts a on a.id=p.account_id
    where p.payment_date between p_from and p_to
    group by p.payment_date
  ), detail_rows as (
    select d.delivery_date report_date, 'free'::text detail_type,
      jsonb_build_object('category',coalesce(c.free_reason,'legacy_free'),'recipient',c.name,'note',null,'litres',d.litres) detail
    from public.milk_deliveries d
    join public.customers c on c.id=d.customer_id
    where d.delivery_date between p_from and p_to and c.kind='free'
    union all
    select d.milk_date, d.disposition_type,
      jsonb_build_object('category',d.category,'recipient',d.recipient,'note',d.note,'litres',d.litres)
    from public.milk_dispositions d
    where d.milk_date between p_from and p_to
  ), details as (
    select x.report_date,
      coalesce(jsonb_agg(x.detail order by x.detail->>'recipient',x.detail->>'category') filter (where x.detail_type='free'),'[]'::jsonb) free_details,
      coalesce(jsonb_agg(x.detail order by x.detail->>'recipient',x.detail->>'category') filter (where x.detail_type='internal'),'[]'::jsonb) farm_use_details,
      coalesce(jsonb_agg(x.detail order by x.detail->>'recipient',x.detail->>'category') filter (where x.detail_type='wastage'),'[]'::jsonb) waste_details
    from detail_rows x
    group by x.report_date
  ), khata_balance as (
    select coalesce(sum(k.closing_balance) filter (where k.kind in ('regular','contractor','company')),0) amount
    from public.khata_period_summary(p_from,p_to) k
  )
  select d.report_date, d.opening_litres, d.produced_litres, d.available_litres,
    coalesce(x.khata_litres,0), coalesce(x.cash_litres,0)+coalesce(ds.litres,0),
    coalesce(x.free_litres,0)+coalesce(m.free_litres,0), coalesce(m.farm_use_litres,0), coalesce(m.wasted_litres,0),
    coalesce(x.total_litres,0)+coalesce(m.total_litres,0)+coalesce(ds.litres,0), d.closing_litres,
    coalesce(x.khata_amount,0), coalesce(b.amount,0), coalesce(x.khata_amount,0)+coalesce(b.amount,0), coalesce(x.cash_sale_amount,0)+coalesce(ds.amount,0),
    coalesce(x.khata_amount,0)+coalesce(b.amount,0)+coalesce(x.cash_sale_amount,0)+coalesce(ds.amount,0),
    coalesce(p.cash_received,0)+coalesce(ds.amount,0), coalesce(p.galla_cash_received,0)+coalesce(ds.galla_amount,0),
    coalesce(t.free_details,'[]'::jsonb), coalesce(t.farm_use_details,'[]'::jsonb), coalesce(t.waste_details,'[]'::jsonb)
  from daily d
  left join deliveries x on x.delivery_date=d.report_date
  left join direct ds on ds.sale_date=d.report_date
  left join dispositions m on m.milk_date=d.report_date
  left join company_bills b on b.to_date=d.report_date
  left join payments p on p.payment_date=d.report_date
  left join details t on t.report_date=d.report_date
  cross join khata_balance
  order by d.report_date;
end $$;

create or replace function public.milk_report_daily(p_from date, p_to date)
returns table (
  report_date date, opening_litres numeric, produced_litres numeric, available_litres numeric,
  sold_litres numeric, charity_litres numeric, farm_use_litres numeric, wasted_litres numeric,
  waste_reason text, day_wasted_litres numeric, day_waste_reason text, closing_litres numeric
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  perform public.assert_report_period(p_from,p_to);
  return query with days as (
    select d::date report_date from generate_series(p_from,p_to,interval '1 day') d
  ), produced as (
    select milk_date, sum(total_litres) litres from public.milk_shifts where milk_date <= p_to group by milk_date
  ), delivered as (
    select d.delivery_date, sum(d.litres) total,
      sum(d.litres) filter (where c.kind='free') charity
    from public.milk_deliveries d join public.customers c on c.id=d.customer_id
    where d.delivery_date <= p_to group by d.delivery_date
  ), direct as (
    select sale_date, sum(litres) litres from public.milk_cash_sales
    where voided_at is null and sale_date <= p_to group by sale_date
  ), dispositions as (
    select milk_date,
      coalesce(sum(litres) filter (where disposition_type='free'),0) free_litres,
      coalesce(sum(litres) filter (where disposition_type='internal'),0) farm_use_litres,
      coalesce(sum(litres) filter (where disposition_type='wastage'),0) wasted_litres,
      coalesce(sum(litres) filter (where disposition_type='withheld'),0) withheld_litres,
      string_agg(distinct note,'; ' order by note) filter (where disposition_type='wastage') waste_reason,
      coalesce(sum(litres) filter (where disposition_type='wastage' and shift_id is null),0) day_wasted_litres,
      string_agg(distinct note,'; ' order by note) filter (where disposition_type='wastage' and shift_id is null) day_waste_reason
    from public.milk_dispositions where milk_date <= p_to group by milk_date
  ), movements as (
    select days.report_date, coalesce(p.litres,0) produced, coalesce(d.total,0)+coalesce(cs.litres,0) delivered,
      coalesce(d.charity,0) old_charity, coalesce(x.free_litres,0) new_free,
      coalesce(x.farm_use_litres,0) farm_use, coalesce(x.wasted_litres,0) wasted,
      coalesce(x.withheld_litres,0) withheld,
      x.waste_reason, coalesce(x.day_wasted_litres,0) day_wasted, x.day_waste_reason
    from days left join produced p on p.milk_date=days.report_date
      left join delivered d on d.delivery_date=days.report_date
      left join direct cs on cs.sale_date=days.report_date
      left join dispositions x on x.milk_date=days.report_date
  ), opening as (
    select coalesce((select sum(total_litres) from public.milk_shifts where milk_date < p_from),0)
      - coalesce((select sum(litres) from public.milk_deliveries where delivery_date < p_from),0)
      - coalesce((select sum(litres) from public.milk_dispositions where milk_date < p_from),0)
      - coalesce((select sum(litres) from public.milk_cash_sales where voided_at is null and sale_date < p_from),0) value
  ), balances as (
    select m.*,
      o.value + coalesce(sum(m.produced-m.delivered-m.new_free-m.farm_use-m.wasted-m.withheld) over
        (order by m.report_date rows between unbounded preceding and 1 preceding),0) opening,
      o.value + sum(m.produced-m.delivered-m.new_free-m.farm_use-m.wasted-m.withheld) over (order by m.report_date) closing
    from movements m cross join opening o
  )
  select b.report_date,b.opening,b.produced,b.opening+b.produced,
    b.delivered-b.old_charity,b.old_charity+b.new_free,b.farm_use,b.wasted,b.waste_reason,
    b.day_wasted,b.day_waste_reason,b.closing
  from balances b order by b.report_date;
end $$;

create or replace function public.milk_report_date_bounds()
returns table (first_date date, last_date date)
language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(min(d.report_day), public.farm_today()), coalesce(max(d.report_day), public.farm_today())
  from (
    select milk_date as report_day from public.milk_shifts
    union all select delivery_date from public.milk_deliveries
    union all select milk_date from public.milk_dispositions
    union all select sale_date from public.milk_cash_sales where voided_at is null
  ) d
$$;

create or replace function public.report_period_summary(p_from date, p_to date)
returns table (produced numeric, delivered numeric, sold_litres numeric, free_litres numeric, milk_income numeric, cash_collected numeric, other_income numeric, farm_expenses numeric, home_expenses numeric, profit numeric)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  perform public.assert_report_period(p_from, p_to);
  return query with milk as (
    select coalesce((select sum(total_litres) from milk_shifts where milk_date between p_from and p_to), 0) as produced,
      coalesce(sum(d.litres), 0) as delivered, coalesce(sum(d.litres) filter (where c.kind <> 'free'), 0) as sold_litres,
      coalesce(sum(d.litres) filter (where c.kind = 'free'), 0) as free_litres, coalesce(sum(d.amount), 0) as delivery_income
    from milk_deliveries d join customers c on c.id = d.customer_id where d.delivery_date between p_from and p_to
  ), direct as (select coalesce(sum(litres),0) litres, coalesce(sum(final_amount),0) amount from milk_cash_sales where voided_at is null and sale_date between p_from and p_to
  ), company as (select coalesce(sum(amount), 0) as income from company_bills where to_date between p_from and p_to),
  collections as (select coalesce(sum(case when kind = 'refund' then -amount else amount end) filter (where kind in ('payment', 'refund')), 0) as amount from payments where payment_date between p_from and p_to),
  income as (select coalesce(sum(amount), 0) as amount from other_income where income_date between p_from and p_to),
  costs as (select coalesce(sum(e.amount) filter (where ec.is_farm_cost), 0) as farm, coalesce(sum(e.amount) filter (where not ec.is_farm_cost), 0) as home from expenses e join expense_categories ec on ec.id = e.category_id where e.expense_date between p_from and p_to)
  select milk.produced, milk.delivered + direct.litres, milk.sold_litres + direct.litres, milk.free_litres, milk.delivery_income + direct.amount + company.income, collections.amount + direct.amount, income.amount, costs.farm, costs.home, milk.delivery_income + direct.amount + company.income + income.amount - costs.farm from milk, direct, company, collections, income, costs;
end $$;

create or replace function public.account_entries(p_account uuid)
returns table (entry_date date, entry_kind text, description text, money_in numeric, money_out numeric, ref_id uuid)
language sql stable set search_path = public, pg_temp as $$
  select p.payment_date, 'payment', 'Wusooli: ' || c.name, p.amount, 0::numeric, p.id from payments p join customers c on c.id=p.customer_id where p.account_id=p_account and p.kind='payment'
  union all select p.payment_date, 'refund', 'Customer advance wapas: ' || c.name, 0::numeric, p.amount, p.id from payments p join customers c on c.id=p.customer_id where p.account_id=p_account and p.kind='refund'
  union all select cs.sale_date, 'milk_cash_sale', 'Naqd doodh farokht CS-' || lpad(cs.sale_no::text, 4, '0') || coalesce(' (' || cs.note || ')', ''), cs.final_amount, 0::numeric, cs.id from milk_cash_sales cs where cs.account_id=p_account and cs.voided_at is null
  union all select o.income_date, 'other_income', case o.kind when 'animal_sale' then 'Janwar farokht' when 'manure' then 'Gobar' else 'Doosri aamdan' end || coalesce(': ' || o.note,''), o.amount,0,o.id from other_income o where o.account_id=p_account
  union all select t.transfer_date, 'transfer_in','Mila: ' || a.name || coalesce(' ('||t.note||')',''),t.amount,0,t.id from transfers t join accounts a on a.id=t.from_account_id where t.to_account_id=p_account
  union all select t.transfer_date, 'transfer_out','Diya: ' || a.name || coalesce(' ('||t.note||')',''),0,t.amount,t.id from transfers t join accounts a on a.id=t.to_account_id where t.from_account_id=p_account
  union all select e.expense_date,'expense','Kharcha: '||ec.name||coalesce(' ('||e.note||')',''),0,e.amount,e.id from expenses e join expense_categories ec on ec.id=e.category_id where e.account_id=p_account
  union all select t.txn_date, t.kind, case t.kind when 'loan' then 'Worker advance: ' else 'Worker loan repayment: ' end || s.name, case when t.kind='loan_cash_repayment' then t.amount else 0 end, case when t.kind='loan' then t.amount else 0 end,t.id from staff_transactions t join staff s on s.id=t.staff_id where t.account_id=p_account and t.kind in ('loan','loan_cash_repayment')
$$;

create or replace function public.save_milk_day_waste(p_date date, p_wasted_litres numeric, p_reason text)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_available numeric;
begin
  if p_date is null or p_wasted_litres is null or p_wasted_litres < 0
     or p_wasted_litres > 5000 or p_wasted_litres <> round(p_wasted_litres, 2) then
    raise exception 'MILK_WASTE_INVALID';
  end if;
  if p_date > public.farm_today() then raise exception 'FUTURE_DATE'; end if;
  if p_wasted_litres > 0 and char_length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'MILK_WASTE_REASON_REQUIRED';
  end if;

  select greatest(
    coalesce((select sum(total_litres) from public.milk_shifts where milk_date < p_date),0)
    - coalesce((select sum(litres) from public.milk_deliveries where delivery_date < p_date),0)
    - coalesce((select sum(litres) from public.milk_cash_sales where voided_at is null and sale_date < p_date),0)
    - coalesce((select sum(litres) from public.milk_dispositions where milk_date < p_date),0)
    + coalesce((select sum(total_litres) from public.milk_shifts where milk_date = p_date),0)
    - coalesce((select sum(litres) from public.milk_deliveries where delivery_date = p_date),0)
    - coalesce((select sum(litres) from public.milk_cash_sales where voided_at is null and sale_date = p_date),0)
    - coalesce((select sum(litres) from public.milk_dispositions where milk_date = p_date and shift_id is not null),0),0)
    into v_available;
  if p_wasted_litres > v_available then raise exception 'MILK_WASTE_EXCEEDS_AVAILABLE'; end if;

  if p_wasted_litres = 0 then
    delete from public.milk_dispositions where milk_date = p_date and shift_id is null and disposition_type = 'wastage';
  else
    insert into public.milk_dispositions(milk_date, shift_id, disposition_type, category, litres, note)
    values (p_date, null, 'wastage', 'other', p_wasted_litres, trim(p_reason))
    on conflict (milk_date) where shift_id is null and disposition_type = 'wastage'
    do update set litres = excluded.litres, note = excluded.note, updated_at = clock_timestamp();
  end if;
end $$;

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
      select -c.litres from public.milk_cash_sales c
      where c.voided_at is null and (c.sale_date < v_shift.milk_date or (c.sale_date=v_shift.milk_date
        and case c.shift when 'morning' then 1 when 'noon' then 2 else 3 end
          < case v_shift.shift when 'morning' then 1 when 'noon' then 2 else 3 end))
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
         + coalesce((select sum(c.litres) from public.milk_cash_sales c
                     where c.voided_at is null and c.sale_date=v_shift.milk_date and c.shift=v_shift.shift),0)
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

create or replace function public.financial_report_trends(p_from date, p_to date)
returns table (
  bucket_start date, milk_income numeric, other_income numeric,
  customer_collections numeric, farm_expenses numeric, home_expenses numeric,
  total_income numeric, net_profit numeric, cash_received numeric, cash_paid numeric
)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare v_bucket text;
begin
  perform public.assert_report_period(p_from, p_to);
  if p_to > public.farm_today() then raise exception 'REPORT_PERIOD_INVALID'; end if;
  v_bucket := case when p_to - p_from < 90 then 'day' else 'month' end;

  return query
  with buckets as (
    select generated::date as bucket_start
    from generate_series(
      date_trunc(v_bucket, p_from::timestamp), date_trunc(v_bucket, p_to::timestamp),
      case when v_bucket = 'day' then interval '1 day' else interval '1 month' end
    ) generated
  ), milk as (
    select date_trunc(v_bucket, d.delivery_date::timestamp)::date as bucket_start,
      coalesce(sum(d.amount), 0) as amount
    from (select delivery_date, amount from public.milk_deliveries
          union all select sale_date, final_amount from public.milk_cash_sales where voided_at is null) d
    where d.delivery_date between p_from and p_to
    group by 1
  ), company as (
    select date_trunc(v_bucket, b.to_date::timestamp)::date as bucket_start,
      coalesce(sum(b.amount), 0) as amount
    from public.company_bills b
    where b.to_date between p_from and p_to
    group by 1
  ), other as (
    select date_trunc(v_bucket, i.income_date::timestamp)::date as bucket_start,
      coalesce(sum(i.amount), 0) as amount
    from public.other_income i
    where i.income_date between p_from and p_to
    group by 1
  ), collections as (
    select date_trunc(v_bucket, p.payment_date::timestamp)::date as bucket_start,
      coalesce(sum(case when p.kind = 'refund' then -p.amount else p.amount end), 0) as amount
    from (select payment_date, kind, amount from public.payments
          union all select sale_date, 'payment', final_amount from public.milk_cash_sales where voided_at is null) p
    where p.payment_date between p_from and p_to and p.kind in ('payment', 'refund')
    group by 1
  ), costs as (
    select date_trunc(v_bucket, e.expense_date::timestamp)::date as bucket_start,
      coalesce(sum(e.amount) filter (where c.is_farm_cost), 0) as farm,
      coalesce(sum(e.amount) filter (where not c.is_farm_cost), 0) as home
    from public.expenses e
    join public.expense_categories c on c.id = e.category_id
    where e.expense_date between p_from and p_to
    group by 1
  ), cash_rows as (
    select e.entry_date as movement_date, e.money_in, e.money_out
    from public.accounts a
    cross join lateral public.account_entries(a.id) e
    where e.entry_date between p_from and p_to
      and e.entry_kind not in ('transfer_in', 'transfer_out')
    union all
    select a.opening_date, greatest(a.opening_balance, 0), greatest(-a.opening_balance, 0)
    from public.accounts a
    where a.opening_date between p_from and p_to
  ), cash as (
    select date_trunc(v_bucket, c.movement_date::timestamp)::date as bucket_start,
      coalesce(sum(c.money_in), 0) as received, coalesce(sum(c.money_out), 0) as paid
    from cash_rows c
    group by 1
  )
  select b.bucket_start, coalesce(m.amount, 0) + coalesce(co.amount, 0),
    coalesce(o.amount, 0), coalesce(cl.amount, 0), coalesce(cs.farm, 0), coalesce(cs.home, 0),
    coalesce(m.amount, 0) + coalesce(co.amount, 0) + coalesce(o.amount, 0),
    coalesce(m.amount, 0) + coalesce(co.amount, 0) + coalesce(o.amount, 0) - coalesce(cs.farm, 0),
    coalesce(c.received, 0), coalesce(c.paid, 0)
  from buckets b
  left join milk m on m.bucket_start = b.bucket_start
  left join company co on co.bucket_start = b.bucket_start
  left join other o on o.bucket_start = b.bucket_start
  left join collections cl on cl.bucket_start = b.bucket_start
  left join costs cs on cs.bucket_start = b.bucket_start
  left join cash c on c.bucket_start = b.bucket_start
  order by b.bucket_start;
end $$;


-- ── Chiller guards also run when a cash sale is recorded or voided ───
create constraint trigger milk_cash_sale_daily_balance_check
  after insert or update or delete on public.milk_cash_sales
  deferrable initially deferred for each row execute function public.trg_milk_distribution_daily_balance_check();
create constraint trigger milk_cash_sale_distribution_check
  after insert or update or delete on public.milk_cash_sales
  deferrable initially deferred for each row execute function public.trg_milk_distribution_allocation_check();

-- ── Grants ──────────────────────────────────────────────────────────
revoke all on function public.record_milk_cash_sale(uuid,date,text,numeric,numeric,numeric,uuid,text),
  public.void_milk_cash_sale(uuid,integer,text), public.milk_cash_sales_page(date,date,text,uuid,boolean,integer,integer),
  public.milk_cash_sale_summary(date,date), public.trg_milk_cash_sale_immutable() from public, anon, authenticated;
grant execute on function public.record_milk_cash_sale(uuid,date,text,numeric,numeric,numeric,uuid,text),
  public.void_milk_cash_sale(uuid,integer,text), public.milk_cash_sales_page(date,date,text,uuid,boolean,integer,integer),
  public.milk_cash_sale_summary(date,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.record_milk_cash_sale(uuid,date,text,numeric,numeric,numeric,uuid,text),
      public.void_milk_cash_sale(uuid,integer,text), public.milk_cash_sales_page(date,date,text,uuid,boolean,integer,integer),
      public.milk_cash_sale_summary(date,date) to anon;
  end if;
end $$;
