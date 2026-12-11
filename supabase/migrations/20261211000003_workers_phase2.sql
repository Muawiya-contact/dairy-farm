-- Worker profile Phase 2. Salary payments remain expenses; this table holds
-- only the new non-duplicated worker money events.
alter table public.staff add column if not exists address text;
alter table public.staff add constraint staff_address_check check (address is null or length(btrim(address)) between 1 and 150);

create table public.staff_transactions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete restrict,
  kind text not null check (kind in ('loan','loan_cash_repayment','loan_salary_deduction','deduction','bonus')),
  amount numeric(12,2) not null check (amount > 0 and amount = trunc(amount)),
  txn_date date not null,
  salary_month date,
  account_id uuid references public.accounts(id) on delete restrict,
  expense_id uuid unique references public.expenses(id) on delete restrict,
  note text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (txn_date <= public.farm_today()),
  check ((kind in ('loan','loan_cash_repayment') and account_id is not null and salary_month is null and expense_id is null)
    or (kind = 'bonus' and account_id is not null and salary_month is null and expense_id is not null)
    or (kind in ('loan_salary_deduction','deduction') and account_id is null and salary_month is not null and extract(day from salary_month) = 1)),
  check ((kind in ('loan','deduction') and length(btrim(coalesce(note,''))) between 1 and 500)
    or (kind not in ('loan','deduction') and (note is null or length(btrim(note)) <= 500)))
);
create index staff_transactions_staff_date_idx on public.staff_transactions(staff_id, txn_date desc, created_at desc);
alter table public.staff_transactions enable row level security;
create policy staff_transactions_owner_all on public.staff_transactions for all to authenticated using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
revoke all on public.staff_transactions from public, anon;
grant select, insert on public.staff_transactions to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select, insert on public.staff_transactions to anon;
    create policy staff_transactions_demo_all on public.staff_transactions for all to anon using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
  end if;
end $$;
create trigger subscription_write_guard before insert or update or delete on public.staff_transactions for each row execute function private.guard_subscription_write();
create trigger staff_transactions_month_lock before insert or update or delete on public.staff_transactions for each row execute function public.trg_month_lock('txn_date');

create function public.trg_staff_transaction_rules() returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_joined date; v_retired date; v_outstanding numeric; v_due numeric;
begin
  select joined_on, retired_on into v_joined, v_retired from public.staff where id = new.staff_id;
  if new.txn_date < v_joined or new.txn_date > coalesce(v_retired, public.farm_today()) then raise exception 'STAFF_TRANSACTION_DATE_INVALID' using errcode = 'P0001'; end if;
  if new.kind in ('loan_cash_repayment','loan_salary_deduction') then
    select coalesce(sum(case when kind = 'loan' then amount when kind in ('loan_cash_repayment','loan_salary_deduction') then -amount else 0 end),0) into v_outstanding from public.staff_transactions where staff_id = new.staff_id and id <> new.id;
    if new.amount > v_outstanding then raise exception 'STAFF_LOAN_OVER_REPAID' using errcode = 'P0001'; end if;
  end if;
  if new.kind in ('deduction','loan_salary_deduction') then
    select coalesce(p.agreed_amount - coalesce((select sum(e.amount) from public.expenses e where e.salary_period_id = p.id),0) - coalesce((select sum(t.amount) from public.staff_transactions t where t.staff_id = new.staff_id and t.salary_month = new.salary_month and t.kind in ('deduction','loan_salary_deduction') and t.id <> new.id),0),0) into v_due from public.salary_periods p where p.staff_id = new.staff_id and p.salary_month = new.salary_month;
    if new.amount > coalesce(v_due,0) then raise exception 'STAFF_SALARY_DUE_EXCEEDED' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
create trigger staff_transaction_rules before insert or update on public.staff_transactions for each row execute function public.trg_staff_transaction_rules();

create or replace function public.worker_profile_summary(p_staff uuid, p_month date default date_trunc('month', public.farm_today())::date)
returns table(monthly_salary numeric, loan_taken numeric, loan_repaid numeric, outstanding_loan numeric, salary_due numeric, salary_paid numeric, salary_remaining numeric, salary_status text)
language sql stable security invoker set search_path = public, pg_temp as $$
  with period as (select agreed_amount from public.salary_periods where staff_id = p_staff and salary_month = date_trunc('month',p_month)::date),
  tx as (select kind, amount from public.staff_transactions where staff_id = p_staff),
  month_tx as (select kind, amount from public.staff_transactions where staff_id = p_staff and salary_month = date_trunc('month',p_month)::date),
  paid as (select coalesce(sum(e.amount),0) amount from public.expenses e join public.salary_periods p on p.id=e.salary_period_id where p.staff_id=p_staff and p.salary_month=date_trunc('month',p_month)::date),
  fixed as (select coalesce((select agreed_amount from period),(select monthly_salary from public.staff where id=p_staff),0) amount),
  due as (select greatest(0, fixed.amount - paid.amount - coalesce((select sum(amount) from month_tx where kind in ('deduction','loan_salary_deduction')),0)) amount from fixed, paid)
  select (select amount from fixed),
    coalesce((select sum(amount) from tx where kind='loan'),0),
    coalesce((select sum(amount) from tx where kind in ('loan_cash_repayment','loan_salary_deduction')),0),
    coalesce((select sum(case when kind='loan' then amount when kind in ('loan_cash_repayment','loan_salary_deduction') then -amount else 0 end) from tx),0),
    (select amount from fixed), (select amount from paid), (select amount from due),
    case when (select amount from due)=0 then 'paid' when (select amount from paid)>0 then 'partial' else 'due' end
$$;

create or replace function public.worker_profile_transactions(p_staff uuid, p_from date default null, p_to date default null)
returns table(entry_date date, entry_type text, description text, fixed_salary numeric, amount numeric, account_id uuid, account_name text, salary_month date, ref_id uuid, created_at timestamptz)
language sql stable security invoker set search_path = public, pg_temp as $$
  select e.expense_date, 'salary', coalesce(e.note,'Salary payment'), p.agreed_amount, e.amount, e.account_id, a.name, p.salary_month, e.id, e.created_at
  from public.expenses e join public.salary_periods p on p.id=e.salary_period_id join public.accounts a on a.id=e.account_id
  where p.staff_id=p_staff and (p_from is null or e.expense_date >= p_from) and (p_to is null or e.expense_date <= p_to)
  union all select t.txn_date, t.kind, coalesce(t.note, case t.kind when 'bonus' then 'Bonus' when 'loan_cash_repayment' then 'Cash loan repayment' when 'loan_salary_deduction' then 'Salary se loan cut' else t.kind end), null, t.amount, t.account_id, a.name, t.salary_month, t.id, t.created_at from public.staff_transactions t left join public.accounts a on a.id=t.account_id where t.staff_id=p_staff and (p_from is null or t.txn_date >= p_from) and (p_to is null or t.txn_date <= p_to)
$$;

-- Bonuses are expenses, while advances and repayments are balance-sheet
-- movements. The RPC records each action once and is safe to retry with the
-- same client-generated id.
insert into public.expense_categories (name, is_farm_cost, is_salary, active, sort_order)
values ('Mulazim bonus', true, false, true, 19)
on conflict do nothing;

create or replace function public.record_staff_transaction(
  p_id uuid,
  p_staff_id uuid,
  p_kind text,
  p_amount numeric,
  p_date date,
  p_account_id uuid default null,
  p_salary_month date default null,
  p_note text default null
) returns uuid language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_existing staff_transactions%rowtype; v_expense uuid; v_category uuid;
begin
  select * into v_existing from public.staff_transactions where id = p_id;
  if found then
    if v_existing.staff_id = p_staff_id and v_existing.kind = p_kind and v_existing.amount = p_amount
      and v_existing.txn_date = p_date then return p_id; end if;
    raise exception 'STAFF_TRANSACTION_CONFLICT' using errcode = 'P0001';
  end if;
  if p_kind not in ('loan','loan_cash_repayment','loan_salary_deduction','deduction','bonus')
    or p_amount <= 0 or p_amount <> trunc(p_amount) or p_amount > 9999999999 then
    raise exception 'STAFF_TRANSACTION_INVALID' using errcode = 'P0001';
  end if;
  if p_date > public.farm_today() then raise exception 'FUTURE_DATE' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_note,''))) > 500 then raise exception 'STAFF_TRANSACTION_NOTE_INVALID' using errcode = 'P0001'; end if;
  if p_kind in ('loan','deduction') and length(btrim(coalesce(p_note,''))) = 0 then
    raise exception 'STAFF_TRANSACTION_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if p_kind in ('loan_salary_deduction','deduction') then
    if p_account_id is not null or p_salary_month is null or extract(day from p_salary_month) <> 1 then
      raise exception 'STAFF_TRANSACTION_INVALID' using errcode = 'P0001';
    end if;
  elsif p_account_id is null or p_salary_month is not null then
    raise exception 'STAFF_TRANSACTION_INVALID' using errcode = 'P0001';
  end if;
  if p_kind = 'bonus' then
    select id into v_category from public.expense_categories where lower(btrim(name)) = 'mulazim bonus' and active;
    if v_category is null then raise exception 'BONUS_CATEGORY_MISSING' using errcode = 'P0001'; end if;
    insert into public.expenses (expense_date, category_id, amount, account_id, staff_id, note)
      values (p_date, v_category, p_amount, p_account_id, p_staff_id, coalesce(nullif(btrim(p_note),''), 'Worker bonus')) returning id into v_expense;
  end if;
  insert into public.staff_transactions (id, staff_id, kind, amount, txn_date, salary_month, account_id, expense_id, note)
    values (p_id, p_staff_id, p_kind, p_amount, p_date, p_salary_month, p_account_id, v_expense, nullif(btrim(p_note),''));
  return p_id;
end $$;

-- Keep account balances and the Galla ledger aware of cash worker events.
create or replace function public.account_entries(p_account uuid)
returns table (entry_date date, entry_kind text, description text, money_in numeric, money_out numeric, ref_id uuid)
language sql stable set search_path = public, pg_temp as $$
  select p.payment_date, 'payment', 'Wusooli: ' || c.name, p.amount, 0::numeric, p.id from payments p join customers c on c.id=p.customer_id where p.account_id=p_account and p.kind='payment'
  union all select p.payment_date, 'refund', 'Customer advance wapas: ' || c.name, 0::numeric, p.amount, p.id from payments p join customers c on c.id=p.customer_id where p.account_id=p_account and p.kind='refund'
  union all select o.income_date, 'other_income', case o.kind when 'animal_sale' then 'Janwar farokht' when 'manure' then 'Gobar' else 'Doosri aamdan' end || coalesce(': ' || o.note,''), o.amount,0,o.id from other_income o where o.account_id=p_account
  union all select t.transfer_date, 'transfer_in','Mila: ' || a.name || coalesce(' ('||t.note||')',''),t.amount,0,t.id from transfers t join accounts a on a.id=t.from_account_id where t.to_account_id=p_account
  union all select t.transfer_date, 'transfer_out','Diya: ' || a.name || coalesce(' ('||t.note||')',''),0,t.amount,t.id from transfers t join accounts a on a.id=t.to_account_id where t.from_account_id=p_account
  union all select e.expense_date,'expense','Kharcha: '||ec.name||coalesce(' ('||e.note||')',''),0,e.amount,e.id from expenses e join expense_categories ec on ec.id=e.category_id where e.account_id=p_account
  union all select t.txn_date, t.kind, case t.kind when 'loan' then 'Worker advance: ' else 'Worker loan repayment: ' end || s.name, case when t.kind='loan_cash_repayment' then t.amount else 0 end, case when t.kind='loan' then t.amount else 0 end,t.id from staff_transactions t join staff s on s.id=t.staff_id where t.account_id=p_account and t.kind in ('loan','loan_cash_repayment')
$$;

revoke all on function public.worker_profile_summary(uuid,date), public.worker_profile_transactions(uuid,date,date), public.record_staff_transaction(uuid,uuid,text,numeric,date,uuid,date,text) from public, anon;
grant execute on function public.worker_profile_summary(uuid,date), public.worker_profile_transactions(uuid,date,date), public.record_staff_transaction(uuid,uuid,text,numeric,date,uuid,date,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.worker_profile_summary(uuid,date), public.worker_profile_transactions(uuid,date,date), public.record_staff_transaction(uuid,uuid,text,numeric,date,uuid,date,text) to anon; end if; end $$;
