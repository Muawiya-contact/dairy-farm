-- Deploy-preview requests do not have a customer owner session. The staging
-- edge function is the sole service-role caller; ordinary browser users remain
-- subject to the true-owner check below.
create or replace function public.trg_salary_payment_immutable() returns trigger language plpgsql
security invoker set search_path = public, pg_temp as $$
begin
  if current_setting('app.worker_delete', true) = 'on' then return coalesce(new, old); end if;
  if old.salary_period_id is not null then
    raise exception 'SALARY_PAYMENT_IMMUTABLE: tankhwah ki adaigi seedha badal nahi sakte'
      using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.delete_worker_permanently(p_staff_id uuid, p_confirm_name text)
returns table(auth_user_id uuid, photo_path text, cnic_front_path text, cnic_back_path text)
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare v_name text; v_auth uuid; v_photo text; v_front text; v_back text; v_salary_count integer; v_tx_count integer; v_total numeric;
begin
  if not (private.is_true_owner() or auth.role() = 'service_role' or current_user = 'service_role') then raise exception 'WORKER_DELETE_NOT_ALLOWED' using errcode = '42501'; end if;
  select s.name, s.photo_path into v_name, v_photo from public.staff s where s.id=p_staff_id for update;
  if not found then raise exception 'WORKER_NOT_FOUND' using errcode='P0001'; end if;
  if btrim(coalesce(p_confirm_name,'')) <> v_name then raise exception 'WORKER_DELETE_CONFIRM_NAME' using errcode='P0001'; end if;
  if exists (select 1 from public.month_locks l join public.salary_periods p on p.salary_month=l.month where p.staff_id=p_staff_id)
     or exists (select 1 from public.month_locks l join public.staff_transactions t on date_trunc('month',t.txn_date)::date=l.month where t.staff_id=p_staff_id) then raise exception 'WORKER_DELETE_MONTH_LOCKED' using errcode='P0001'; end if;
  select count(*), coalesce(sum(amount),0) into v_salary_count, v_total from public.expenses where staff_id=p_staff_id;
  select count(*) into v_tx_count from public.staff_transactions where staff_id=p_staff_id;
  select tm.auth_user_id into v_auth from private.team_members tm where tm.staff_id=p_staff_id;
  select sp.cnic_front_path, sp.cnic_back_path into v_front, v_back from public.staff_private sp where sp.staff_id=p_staff_id;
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

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.delete_worker_permanently(uuid,text) to service_role;
  end if;
end $$;
