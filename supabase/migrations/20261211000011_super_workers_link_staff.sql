-- A Super worker is a worker with an optional, linked application login.
-- Keep payroll/history on public.staff and never create a second person record.

create or replace function private.normalized_login_phone(p_phone text) returns text
language plpgsql immutable set search_path = '' as $$
declare digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if digits ~ '^03[0-9]{9}$' then return '+92' || substring(digits from 2); end if;
  if digits ~ '^923[0-9]{9}$' then return '+' || digits; end if;
  return null;
end $$;
revoke all on function private.normalized_login_phone(text) from public, anon, authenticated;

alter table private.team_members add column if not exists staff_id uuid references public.staff(id) on delete restrict;
alter table private.team_members add column if not exists last_login_at timestamptz;

-- Prefer an active worker, then the oldest row, when historical data has the
-- same phone more than once. A later unique staff_id constraint prevents two
-- login records from attaching to the same worker.
with ranked_matches as (
  select tm.id as team_id, s.id as staff_id,
    row_number() over (partition by tm.id order by s.active desc, s.created_at, s.id) as rank
  from private.team_members tm
  join public.staff s on private.normalized_login_phone(s.phone) = tm.phone
  where tm.staff_id is null
)
update private.team_members tm set staff_id = ranked_matches.staff_id
from ranked_matches where ranked_matches.team_id = tm.id and ranked_matches.rank = 1;

-- A legacy assistant without a worker becomes a normal zero-salary worker so
-- its existing login/history survives. It can be configured later by the owner.
insert into public.staff (name, phone, role, monthly_salary, joined_on, active, retired_on)
select tm.name,
  '0' || substring(tm.phone from 4),
  'Mulazim', 0, public.farm_today(), true, null
from private.team_members tm
where tm.staff_id is null;

with ranked_matches as (
  select tm.id as team_id, s.id as staff_id,
    row_number() over (partition by tm.id order by s.active desc, s.created_at, s.id) as rank
  from private.team_members tm
  join public.staff s on private.normalized_login_phone(s.phone) = tm.phone
  where tm.staff_id is null
)
update private.team_members tm set staff_id = ranked_matches.staff_id
from ranked_matches where ranked_matches.team_id = tm.id and ranked_matches.rank = 1;

do $$ begin
  if exists (select 1 from private.team_members where staff_id is null) then
    raise exception 'SUPER_WORKER_BACKFILL_INCOMPLETE';
  end if;
end $$;

alter table private.team_members alter column staff_id set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'team_members_staff_id_key' and conrelid = 'private.team_members'::regclass) then
    alter table private.team_members add constraint team_members_staff_id_key unique (staff_id);
  end if;
end $$;
create index if not exists team_members_staff_active_idx on private.team_members (staff_id) where is_active;

-- The linked staff profile owns the login phone. This also normalizes all
-- backfilled records before the integrity trigger is installed.
update private.team_members tm
set phone = private.normalized_login_phone(s.phone)
from public.staff s
where s.id = tm.staff_id and tm.phone is distinct from private.normalized_login_phone(s.phone);

create or replace function private.guard_super_worker_integrity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare expected_phone text; staff_is_active boolean;
begin
  select private.normalized_login_phone(s.phone), s.active into expected_phone, staff_is_active
  from public.staff s where s.id = new.staff_id;
  if expected_phone is null then raise exception 'SUPER_WORKER_PHONE_REQUIRED' using errcode = 'P0001'; end if;
  if new.phone is distinct from expected_phone then raise exception 'SUPER_WORKER_PHONE_MISMATCH' using errcode = 'P0001'; end if;
  if new.is_active and not coalesce(staff_is_active, false) then
    raise exception 'SUPER_WORKER_STAFF_INACTIVE' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.guard_super_worker_integrity() from public, anon, authenticated;
drop trigger if exists team_members_super_worker_integrity on private.team_members;
create trigger team_members_super_worker_integrity before insert or update of staff_id, phone, is_active on private.team_members
for each row execute function private.guard_super_worker_integrity();

create or replace function private.sync_super_worker_auth_state() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_active is distinct from old.is_active then
    update auth.users set banned_until = case when new.is_active then null else 'infinity'::timestamptz end
    where id = new.auth_user_id;
  end if;
  return new;
end $$;
revoke all on function private.sync_super_worker_auth_state() from public, anon, authenticated;
drop trigger if exists team_members_super_worker_auth_state on private.team_members;
create trigger team_members_super_worker_auth_state after update of is_active on private.team_members
for each row execute function private.sync_super_worker_auth_state();

create or replace function private.sync_staff_super_worker() returns trigger
language plpgsql security definer set search_path = '' as $$
declare next_phone text;
begin
  if new.phone is distinct from old.phone and exists (select 1 from private.team_members where staff_id = new.id) then
    next_phone := private.normalized_login_phone(new.phone);
    if next_phone is null then raise exception 'SUPER_WORKER_PHONE_REQUIRED' using errcode = 'P0001'; end if;
    if exists (select 1 from private.team_members tm where tm.phone = next_phone and tm.staff_id <> new.id) then
      raise exception 'SUPER_WORKER_PHONE_TAKEN' using errcode = 'P0001';
    end if;
    update private.team_members set phone = next_phone where staff_id = new.id;
  end if;
  if old.active and not new.active then
    update private.team_members set is_active = false where staff_id = new.id and is_active;
  end if;
  return new;
end $$;
revoke all on function private.sync_staff_super_worker() from public, anon, authenticated;
drop trigger if exists staff_super_worker_sync on public.staff;
create trigger staff_super_worker_sync before update of phone, active on public.staff
for each row execute function private.sync_staff_super_worker();

-- Owner-facing list/RPC. A derived active login is the only Super-worker flag.
drop function if exists public.team_members_for_admin();
create function public.team_members_for_admin() returns table (
  id uuid, staff_id uuid, name text, phone text, role_preset text, permissions jsonb, photo_path text,
  is_active boolean, must_change_pin boolean, last_login_at timestamptz, created_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select tm.id, tm.staff_id, s.name, tm.phone, tm.role_preset, tm.permissions, coalesce(tm.photo_path, s.photo_path),
    tm.is_active, tm.must_change_pin, tm.last_login_at, tm.created_at
  from private.team_members tm join public.staff s on s.id = tm.staff_id
  where private.is_team_admin()
  order by tm.created_at
$$;
revoke all on function public.team_members_for_admin() from public, anon;
grant execute on function public.team_members_for_admin() to authenticated;

create function public.super_workers_for_admin() returns table (
  staff_id uuid, member_id uuid, is_super_worker boolean, login_enabled boolean, role_preset text,
  permissions jsonb, must_change_pin boolean, last_login_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select tm.staff_id, tm.id, tm.is_active, tm.is_active, tm.role_preset, tm.permissions, tm.must_change_pin, tm.last_login_at
  from private.team_members tm
  where private.is_team_admin()
$$;
revoke all on function public.super_workers_for_admin() from public, anon;
grant execute on function public.super_workers_for_admin() to authenticated;

create or replace function public.create_super_worker(
  p_member_id uuid, p_admin_id uuid, p_auth_user_id uuid, p_staff_id uuid, p_internal_email text, p_pin_hash text, p_permissions jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare member_id uuid; worker_phone text;
begin
  if not private.is_team_admin(p_admin_id) then raise exception 'SUPER_WORKER_NOT_ALLOWED' using errcode = '42501'; end if;
  select private.normalized_login_phone(phone) into worker_phone from public.staff where id = p_staff_id and active;
  if worker_phone is null then raise exception 'SUPER_WORKER_PHONE_REQUIRED' using errcode = 'P0001'; end if;
  if exists (select 1 from private.team_members where staff_id = p_staff_id) then raise exception 'SUPER_WORKER_EXISTS' using errcode = 'unique_violation'; end if;
  if exists (select 1 from private.team_members where phone = worker_phone) then raise exception 'SUPER_WORKER_PHONE_TAKEN' using errcode = 'unique_violation'; end if;
  insert into private.team_members (id, admin_id, auth_user_id, staff_id, name, phone, internal_email, pin_hash, permissions)
  select coalesce(p_member_id, gen_random_uuid()), p_admin_id, p_auth_user_id, s.id, s.name, worker_phone, p_internal_email, p_pin_hash, coalesce(p_permissions, private.standard_assistant_permissions())
  from public.staff s where s.id = p_staff_id
  returning id into member_id;
  return member_id;
end $$;
revoke all on function public.create_super_worker(uuid, uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated;

create or replace function public.record_super_worker_login(p_member_id uuid) returns void
language sql security definer set search_path = '' as $$
  update private.team_members set last_login_at = now() where id = p_member_id and is_active
$$;
revoke all on function public.record_super_worker_login(uuid) from public, anon, authenticated;

-- The staging preview has no browser admin session. Only the staging Edge
-- Function (service role) can call this list; browsers cannot access it.
drop function if exists public.staging_demo_team_members(uuid);
create function public.staging_demo_team_members(p_admin_id uuid)
returns table (
  id uuid, staff_id uuid, name text, phone text, role_preset text, permissions jsonb, photo_path text,
  is_active boolean, must_change_pin boolean, last_login_at timestamptz, created_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select tm.id, tm.staff_id, s.name, tm.phone, tm.role_preset, tm.permissions, coalesce(tm.photo_path, s.photo_path),
    tm.is_active, tm.must_change_pin, tm.last_login_at, tm.created_at
  from private.team_members tm join public.staff s on s.id = tm.staff_id
  where tm.admin_id = p_admin_id
  order by tm.created_at
$$;
revoke all on function public.staging_demo_team_members(uuid) from public, anon, authenticated;

-- After linking, profile identity belongs to public.staff, not the login row.
create or replace function public.update_assistant_member(
  p_admin_id uuid, p_member_id uuid, p_name text, p_permissions jsonb, p_role_preset text, p_is_active boolean,
  p_pin_hash text default null, p_photo_path text default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_team_admin(p_admin_id) then raise exception 'SUPER_WORKER_NOT_ALLOWED' using errcode = '42501'; end if;
  update private.team_members
  set permissions = coalesce(p_permissions, permissions), role_preset = coalesce(p_role_preset, role_preset),
      is_active = coalesce(p_is_active, is_active), pin_hash = coalesce(p_pin_hash, pin_hash),
      must_change_pin = case when p_pin_hash is null then must_change_pin else true end
  where id = p_member_id and admin_id = p_admin_id;
  return found;
end $$;
revoke all on function public.update_assistant_member(uuid, uuid, text, jsonb, text, boolean, text, text) from public, anon, authenticated;

-- Salary cannot exist before the employee joins. The salary month itself is
-- also hidden as zero before joining, so profile/report UI agrees with SQL.
create or replace function private.guard_salary_period_join_date() returns trigger
language plpgsql security definer set search_path = '' as $$
declare joined date;
begin
  select joined_on into joined from public.staff where id = new.staff_id;
  if date_trunc('month', new.salary_month)::date < date_trunc('month', joined)::date then
    raise exception 'STAFF_SALARY_BEFORE_JOIN' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.guard_salary_period_join_date() from public, anon, authenticated;
drop trigger if exists salary_period_join_date_guard on public.salary_periods;
create trigger salary_period_join_date_guard before insert or update of staff_id, salary_month on public.salary_periods
for each row execute function private.guard_salary_period_join_date();

create or replace function private.guard_salary_payment_join_date() returns trigger
language plpgsql security definer set search_path = '' as $$
declare joined date;
begin
  if new.staff_id is not null and new.salary_period_id is not null then
    select joined_on into joined from public.staff where id = new.staff_id;
    if new.expense_date < joined then raise exception 'STAFF_SALARY_BEFORE_JOIN' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_salary_payment_join_date() from public, anon, authenticated;
drop trigger if exists salary_payment_join_date_guard on public.expenses;
create trigger salary_payment_join_date_guard before insert or update of expense_date, staff_id, salary_period_id on public.expenses
for each row execute function private.guard_salary_payment_join_date();

create or replace function public.worker_profile_summary(p_staff uuid, p_month date default date_trunc('month', public.farm_today())::date)
returns table(monthly_salary numeric, loan_taken numeric, loan_repaid numeric, outstanding_loan numeric, salary_due numeric, salary_paid numeric, salary_remaining numeric, salary_status text)
language sql stable security invoker set search_path = public, pg_temp as $$
  with worker as (select monthly_salary, joined_on from public.staff where id = p_staff),
  period as (select agreed_amount from public.salary_periods where staff_id = p_staff and salary_month = date_trunc('month',p_month)::date),
  tx as (select kind, amount from public.staff_transactions where staff_id = p_staff),
  month_tx as (select kind, amount from public.staff_transactions where staff_id = p_staff and salary_month = date_trunc('month',p_month)::date),
  paid as (select coalesce(sum(e.amount),0) amount from public.expenses e join public.salary_periods p on p.id=e.salary_period_id where p.staff_id=p_staff and p.salary_month=date_trunc('month',p_month)::date),
  fixed as (select case when date_trunc('month', p_month)::date < date_trunc('month', worker.joined_on)::date then 0 else coalesce((select agreed_amount from period), worker.monthly_salary, 0) end amount from worker),
  due as (select greatest(0, fixed.amount - paid.amount - coalesce((select sum(amount) from month_tx where kind in ('deduction','loan_salary_deduction')),0)) amount from fixed, paid)
  select (select amount from fixed),
    coalesce((select sum(amount) from tx where kind='loan'),0),
    coalesce((select sum(amount) from tx where kind in ('loan_cash_repayment','loan_salary_deduction')),0),
    coalesce((select sum(case when kind='loan' then amount when kind in ('loan_cash_repayment','loan_salary_deduction') then -amount else 0 end) from tx),0),
    (select amount from fixed), (select amount from paid), (select amount from due),
    case when (select amount from due)=0 then 'paid' when (select amount from paid)>0 then 'partial' else 'due' end
$$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.create_super_worker(uuid, uuid, uuid, uuid, text, text, jsonb), public.record_super_worker_login(uuid), public.super_workers_for_admin(), public.staging_demo_team_members(uuid), public.update_assistant_member(uuid, uuid, text, jsonb, text, boolean, text, text) to service_role;
  end if;
end $$;
