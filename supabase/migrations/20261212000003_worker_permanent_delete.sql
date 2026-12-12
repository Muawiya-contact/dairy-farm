create table private.worker_deletion_audit (
  id uuid primary key default gen_random_uuid(), actor_id uuid, staff_id uuid not null,
  deleted_at timestamptz not null default now(), salary_payment_count integer not null,
  transaction_count integer not null, money_total numeric not null
);
alter table private.worker_deletion_audit enable row level security;

-- This flag is scoped to the RPC transaction.  It permits removal of a worker's
-- own bonus expenses while all normal expense edits remain correction-only.
create or replace function public.guard_manual_expense_change() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_setting('app.worker_delete', true) = 'on' then return coalesce(new, old); end if;
  if old.salary_period_id is not null then return coalesce(new, old); end if;
  if tg_op = 'DELETE' or current_setting('app.correct_expense', true) is distinct from 'on' then raise exception 'EXPENSE_USE_CORRECTION' using errcode = 'P0001'; end if;
  if new.id is distinct from old.id or new.staff_id is distinct from old.staff_id or new.salary_period_id is distinct from old.salary_period_id or new.quantity is distinct from old.quantity or new.unit is distinct from old.unit then raise exception 'EXPENSE_LINK_IMMUTABLE' using errcode = 'P0001'; end if;
  new.revision := old.revision + 1; return new;
end $$;

create or replace function public.delete_worker_permanently(p_staff_id uuid, p_confirm_name text)
returns table(auth_user_id uuid, photo_path text, cnic_front_path text, cnic_back_path text)
language plpgsql security invoker set search_path = public, private, pg_temp as $$
declare v_name text; v_auth uuid; v_photo text; v_front text; v_back text; v_salary_count integer; v_tx_count integer; v_total numeric;
begin
  if not private.is_true_owner() then raise exception 'WORKER_DELETE_NOT_ALLOWED' using errcode = '42501'; end if;
  select name, photo_path into v_name, v_photo from public.staff where id=p_staff_id for update;
  if not found then raise exception 'WORKER_NOT_FOUND' using errcode='P0001'; end if;
  if btrim(coalesce(p_confirm_name,'')) <> v_name then raise exception 'WORKER_DELETE_CONFIRM_NAME' using errcode='P0001'; end if;
  if exists (select 1 from public.month_locks l join public.salary_periods p on p.salary_month=l.month where p.staff_id=p_staff_id)
     or exists (select 1 from public.month_locks l join public.staff_transactions t on date_trunc('month',t.txn_date)::date=l.month where t.staff_id=p_staff_id) then raise exception 'WORKER_DELETE_MONTH_LOCKED' using errcode='P0001'; end if;
  select count(*), coalesce(sum(amount),0) into v_salary_count, v_total from public.expenses where staff_id=p_staff_id;
  select count(*) into v_tx_count from public.staff_transactions where staff_id=p_staff_id;
  select auth_user_id into v_auth from private.team_members where staff_id=p_staff_id;
  select cnic_front_path, cnic_back_path into v_front, v_back from public.staff_private where staff_id=p_staff_id;
  perform set_config('app.worker_delete','on',true);
  update public.staff_transactions set expense_id=null where staff_id=p_staff_id and expense_id is not null;
  delete from public.expenses where staff_id=p_staff_id;
  delete from public.staff_transactions where staff_id=p_staff_id;
  delete from public.salary_periods where staff_id=p_staff_id;
  delete from public.staff_private where staff_id=p_staff_id;
  delete from private.team_members where staff_id=p_staff_id;
  delete from public.staff where id=p_staff_id;
  insert into private.worker_deletion_audit(actor_id,staff_id,salary_payment_count,transaction_count,money_total) values(auth.uid(),p_staff_id,v_salary_count,v_tx_count,v_total);
  return query select v_auth, v_photo, v_front, v_back;
end $$;
revoke all on function public.delete_worker_permanently(uuid,text) from public, anon;
grant execute on function public.delete_worker_permanently(uuid,text) to authenticated;
