create table public.breeding_custom_reminders (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references public.animals(id) on delete restrict,
  reminder_date date not null,
  note text not null check (length(trim(note)) between 1 and 240),
  done_at timestamptz,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index breeding_custom_reminders_date_idx on public.breeding_custom_reminders(reminder_date) where done_at is null;
create index breeding_custom_reminders_animal_idx on public.breeding_custom_reminders(animal_id,reminder_date);
create trigger breeding_custom_reminders_touch before update on public.breeding_custom_reminders
  for each row execute function public.trg_touch();
create trigger subscription_write_guard before insert or update or delete on public.breeding_custom_reminders
  for each row execute function private.guard_subscription_write();
alter table public.breeding_custom_reminders enable row level security;
create policy owner_all on public.breeding_custom_reminders for all to authenticated
  using ((select private.is_app_owner())) with check ((select private.is_app_owner()));
revoke all on public.breeding_custom_reminders from public,anon;
grant select,insert,update on public.breeding_custom_reminders to authenticated;
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant select,insert,update on public.breeding_custom_reminders to anon;
    create policy demo_all on public.breeding_custom_reminders for all to anon
      using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
  end if;
end $$;

create table public.breeding_reminder_audit (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null references public.breeding_custom_reminders(id) on delete restrict,
  animal_id uuid not null references public.animals(id) on delete restrict,
  action text not null check (action in ('reminder_saved','reminder_updated','reminder_completed')),
  before_row jsonb,
  after_row jsonb not null,
  actor_id uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default clock_timestamp()
);
create index breeding_reminder_audit_animal_idx on public.breeding_reminder_audit(animal_id,changed_at desc);
alter table public.breeding_reminder_audit enable row level security;
create policy owner_read on public.breeding_reminder_audit for select to authenticated
  using ((select private.is_app_owner()));
revoke all on public.breeding_reminder_audit from public,anon,authenticated;
grant select on public.breeding_reminder_audit to authenticated;
create trigger subscription_write_guard before insert or update or delete on public.breeding_reminder_audit
  for each row execute function private.guard_subscription_write();
do $$ begin
  if (select enabled from private.demo_access where id=1) then
    grant select on public.breeding_reminder_audit to anon;
    create policy demo_read on public.breeding_reminder_audit for select to anon
      using ((select private.demo_access_enabled()));
  end if;
end $$;
create function public.audit_breeding_reminder_change() returns trigger
language plpgsql security definer set search_path = public,auth,pg_temp as $$
begin
  insert into public.breeding_reminder_audit(reminder_id,animal_id,action,before_row,after_row,actor_id)
  values(new.id,new.animal_id,
    case when tg_op='INSERT' then 'reminder_saved'
      when old.done_at is distinct from new.done_at and new.done_at is not null then 'reminder_completed'
      else 'reminder_updated' end,
    case when tg_op='INSERT' then null else to_jsonb(old) end,to_jsonb(new),auth.uid());
  return null;
end $$;
revoke all on function public.audit_breeding_reminder_change() from public,anon,authenticated;
create trigger audit_breeding_reminder_change after insert or update on public.breeding_custom_reminders
  for each row execute function public.audit_breeding_reminder_change();

create function public.save_breeding_reminder(
  p_reminder_id uuid,p_animal_id uuid,p_reminder_date date,p_note text
) returns uuid language plpgsql security invoker set search_path = public,private,pg_temp as $$
declare v_animal public.animals%rowtype; v_id uuid;
begin
  if p_animal_id is null or p_reminder_date is null or length(trim(coalesce(p_note,''))) not between 1 and 240 then
    raise exception 'BREEDING_REMINDER_INVALID';
  end if;
  select * into v_animal from public.animals where id=p_animal_id for update;
  if not found or v_animal.life_status<>'active' or
    (v_animal.arrival_date is not null and p_reminder_date<v_animal.arrival_date) then
    raise exception 'BREEDING_REMINDER_ANIMAL_INVALID';
  end if;
  if p_reminder_id is null then
    insert into public.breeding_custom_reminders(animal_id,reminder_date,note,actor_id)
      values(p_animal_id,p_reminder_date,trim(p_note),auth.uid()) returning id into v_id;
  else
    update public.breeding_custom_reminders set animal_id=p_animal_id,reminder_date=p_reminder_date,note=trim(p_note)
      where id=p_reminder_id returning id into v_id;
    if not found then raise exception 'BREEDING_REMINDER_NOT_FOUND'; end if;
  end if;
  return v_id;
end $$;
revoke all on function public.save_breeding_reminder(uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.save_breeding_reminder(uuid,uuid,date,text) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.save_breeding_reminder(uuid,uuid,date,text) to anon; end if; end $$;

create function public.complete_breeding_reminder(p_reminder_id uuid) returns void
language plpgsql security invoker set search_path = public,private,pg_temp as $$
begin
  update public.breeding_custom_reminders set done_at=clock_timestamp() where id=p_reminder_id and done_at is null;
  if not found then raise exception 'BREEDING_REMINDER_NOT_FOUND'; end if;
end $$;
revoke all on function public.complete_breeding_reminder(uuid) from public,anon,authenticated;
grant execute on function public.complete_breeding_reminder(uuid) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.complete_breeding_reminder(uuid) to anon; end if; end $$;

create function public.reschedule_breeding_event(p_animal_id uuid,p_kind text,p_due_date date) returns void
language plpgsql security invoker set search_path = public,private,pg_temp as $$
declare v_cycle public.inseminations%rowtype; v_existing public.breeding_existing_status%rowtype;
  v_start date; v_check date; v_next date; v_col text;
begin
  if p_animal_id is null or p_due_date is null or p_kind not in ('ultrasound','checkup','dry_off','calving') then
    raise exception 'BREEDING_RESCHEDULE_INVALID';
  end if;
  perform 1 from public.animals where id=p_animal_id for update;
  if not found then raise exception 'BREEDING_ANIMAL_NOT_ELIGIBLE'; end if;
  select * into v_cycle from public.inseminations where animal_id=p_animal_id and status in ('pending','pregnant')
    order by service_date desc,id desc limit 1 for update;
  if found then
    v_start:=v_cycle.service_date;
    if p_kind='ultrasound' then
      if v_cycle.status<>'pending' or v_cycle.ultrasound_date is not null and not exists(select 1 from public.breeding_pregnancy_checks where insemination_id=v_cycle.id and kind='ultrasound' and result='doubtful') then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
      v_col:='ultrasound_due_override'; v_next:=coalesce(v_cycle.checkup_due_override,v_cycle.checkup_due);
    elsif p_kind='checkup' then
      if v_cycle.status<>'pregnant' or v_cycle.checkup_date is not null then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
      v_col:='checkup_due_override'; v_start:=coalesce(v_cycle.ultrasound_date,v_cycle.service_date); v_next:=coalesce(v_cycle.dry_off_due_override,v_cycle.dry_off_due);
    elsif p_kind='dry_off' then
      if v_cycle.status<>'pregnant' or v_cycle.checkup_date is null or v_cycle.dry_off_date is not null then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
      v_col:='dry_off_due_override'; v_start:=v_cycle.checkup_date; v_next:=coalesce(v_cycle.calving_due_override,v_cycle.calving_due);
    else
      if v_cycle.status not in ('pending','pregnant') then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
      v_col:='calving_due_override'; v_start:=coalesce(v_cycle.dry_off_date,v_cycle.checkup_date,v_cycle.service_date); v_next:=null;
    end if;
    if p_due_date<=v_start or (v_next is not null and p_due_date>=v_next) then raise exception 'BREEDING_RESCHEDULE_ORDER_INVALID'; end if;
    execute format('update public.inseminations set %I=$1 where id=$2',v_col) using p_due_date,v_cycle.id;
    return;
  end if;
  select * into v_existing from public.breeding_existing_status where animal_id=p_animal_id and is_current for update;
  if not found then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
  if p_kind='ultrasound' then
    if v_existing.status<>'ai_done' then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
    v_col:='ultrasound_due_override';v_start:=v_existing.service_date;v_next:=coalesce(v_existing.checkup_due_override,v_existing.checkup_due);
  elsif p_kind='checkup' then
    if v_existing.status<>'pregnant' or v_existing.checkup_date is not null then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
    v_col:='checkup_due_override';v_start:=coalesce(v_existing.ultrasound_date,v_existing.service_date);v_next:=coalesce(v_existing.dry_off_due_override,v_existing.dry_off_due);
  elsif p_kind='dry_off' then
    if v_existing.status<>'pregnant' or v_existing.checkup_date is null or v_existing.dry_off_date is not null then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
    v_col:='dry_off_due_override';v_start:=v_existing.checkup_date;v_next:=coalesce(v_existing.calving_due_override,v_existing.calving_due);
  else
    if v_existing.status not in ('pregnant','dry') then raise exception 'BREEDING_RESCHEDULE_NOT_AVAILABLE'; end if;
    v_col:='calving_due_override';v_start:=coalesce(v_existing.dry_off_date,v_existing.checkup_date,v_existing.service_date);v_next:=null;
  end if;
  if v_start is null or p_due_date<=v_start or (v_next is not null and p_due_date>=v_next) then raise exception 'BREEDING_RESCHEDULE_ORDER_INVALID'; end if;
  execute format('update public.breeding_existing_status set %I=$1 where id=$2',v_col) using p_due_date,v_existing.id;
end $$;
revoke all on function public.reschedule_breeding_event(uuid,text,date) from public,anon,authenticated;
grant execute on function public.reschedule_breeding_event(uuid,text,date) to authenticated;
do $$ begin if (select enabled from private.demo_access where id=1) then grant execute on function public.reschedule_breeding_event(uuid,text,date) to anon; end if; end $$;
