-- Salary due is derived from the worker's active dates.  This is deliberately
-- a database function so the profile, payment validation, reports and exports
-- cannot disagree about joining or retirement months.
create or replace function public.worker_salary_due_for_month(p_staff uuid, p_month date)
returns numeric
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month)::date + interval '1 month - 1 day')::date;
  v_joined date;
  v_retired date;
  v_salary numeric;
  v_first_active date;
  v_last_active date;
begin
  select joined_on, retired_on, monthly_salary into v_joined, v_retired, v_salary
  from public.staff where id = p_staff;
  if not found or v_month > date_trunc('month', public.farm_today())::date then return 0; end if;

  v_first_active := greatest(v_month, v_joined);
  v_last_active := least(v_month_end, coalesce(v_retired, v_month_end), public.farm_today());
  if v_first_active > v_last_active then return 0; end if;

  return round(coalesce(v_salary, 0) * (v_last_active - v_first_active + 1)
    / extract(day from v_month_end));
end $$;

-- New salary periods must be in an active month.  Paid historical periods are
-- preserved; this prevents new salary from leaking into months after retirement.
create or replace function private.guard_salary_period_active_dates() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Let the established salary-period trigger retain its precise future-month
  -- error instead of replacing it with the active-date message.
  if date_trunc('month', new.salary_month)::date > date_trunc('month', public.farm_today())::date then
    return new;
  end if;
  if public.worker_salary_due_for_month(new.staff_id, new.salary_month) <= 0 then
    raise exception 'STAFF_SALARY_NOT_ACTIVE_IN_MONTH' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.guard_salary_period_active_dates() from public, anon, authenticated;
drop trigger if exists salary_period_active_dates_guard on public.salary_periods;
create trigger salary_period_active_dates_guard before insert or update of staff_id, salary_month
on public.salary_periods for each row execute function private.guard_salary_period_active_dates();

create or replace function public.worker_profile_summary(p_staff uuid, p_month date default date_trunc('month', public.farm_today())::date)
returns table(monthly_salary numeric, loan_taken numeric, loan_repaid numeric, outstanding_loan numeric, salary_due numeric, salary_paid numeric, salary_remaining numeric, salary_status text)
language sql stable security invoker set search_path = public, pg_temp as $$
  with tx as (select kind, amount from public.staff_transactions where staff_id = p_staff),
  month_tx as (select kind, amount from public.staff_transactions where staff_id = p_staff and salary_month = date_trunc('month',p_month)::date),
  paid as (select coalesce(sum(e.amount),0) amount from public.expenses e join public.salary_periods p on p.id=e.salary_period_id where p.staff_id=p_staff and p.salary_month=date_trunc('month',p_month)::date),
  fixed as (select public.worker_salary_due_for_month(p_staff, p_month) amount),
  due as (select greatest(0, fixed.amount - paid.amount - coalesce((select sum(amount) from month_tx where kind in ('deduction','loan_salary_deduction')),0)) amount from fixed, paid)
  select (select amount from fixed),
    coalesce((select sum(amount) from tx where kind='loan'),0),
    coalesce((select sum(amount) from tx where kind in ('loan_cash_repayment','loan_salary_deduction')),0),
    coalesce((select sum(case when kind='loan' then amount when kind in ('loan_cash_repayment','loan_salary_deduction') then -amount else 0 end) from tx),0),
    (select amount from fixed), (select amount from paid), (select amount from due),
    case when (select amount from due)=0 then 'paid' when (select amount from paid)>0 then 'partial' else 'due' end
$$;

revoke all on function public.worker_salary_due_for_month(uuid,date) from public, anon;
grant execute on function public.worker_salary_due_for_month(uuid,date) to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant execute on function public.worker_salary_due_for_month(uuid,date) to anon;
  end if;
end $$;
