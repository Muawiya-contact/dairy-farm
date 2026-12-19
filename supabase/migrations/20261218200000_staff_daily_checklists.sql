-- #146 Rozana Checklist: recurring staff work, daily task rows and an
-- append-only action history.
--
-- Access model (reuses the existing shared Super-worker catalog, no new keys):
--   owner / editor (private.is_app_owner)  : everything
--   demo (anon, only when demo access on)  : everything, demo data only
--   Super worker with tasks.view           : read templates, tasks, history
--   Super worker with tasks.edit           : complete / skip / reopen tasks
--                                             assigned to HIS linked staff row
--   Super worker with tasks.create/.edit   : templates are owner-only in v1
-- Tables are read through RLS; every write goes through the RPCs below
-- (security definer, pinned search_path, explicit checks). Browsers get no
-- direct insert/update/delete grants on these tables.

-- ── Farm clock ───────────────────────────────────────────────────────
-- Local wall-clock time on the farm. Tests may replace this function, the same
-- way they replace farm_today().
create or replace function public.farm_local_now() returns timestamp
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Karachi') $$;
revoke all on function public.farm_local_now() from public, anon;
grant execute on function public.farm_local_now() to authenticated;

-- ── Who is calling ──────────────────────────────────────────────────
create or replace function private.staff_task_can_manage() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_app_owner() or (auth.uid() is null and private.demo_access_enabled()), false)
$$;
revoke all on function private.staff_task_can_manage() from public, anon, authenticated;

create or replace function private.staff_task_can_view() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.staff_task_can_manage() or private.has_farm_permission('tasks.view'), false)
$$;
revoke all on function private.staff_task_can_view() from public, anon, authenticated;
grant execute on function private.staff_task_can_view() to anon, authenticated;

-- The staff row linked to the calling Super worker (null for owner / demo).
create or replace function private.current_staff_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select tm.staff_id from private.team_members tm
  where tm.auth_user_id = auth.uid() and tm.is_active
  limit 1
$$;
revoke all on function private.current_staff_id() from public, anon, authenticated;

-- May the caller act (complete / skip / reopen) on a task assigned to p_staff?
create or replace function private.staff_task_can_act(p_staff uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    private.staff_task_can_manage()
    or (private.has_farm_permission('tasks.view')
        and private.has_farm_permission('tasks.edit')
        and p_staff is not null
        and p_staff = private.current_staff_id()),
    false)
$$;
revoke all on function private.staff_task_can_act(uuid) from public, anon, authenticated;

-- ── Tables ───────────────────────────────────────────────────────────
create table public.staff_task_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 120),
  category text not null check (category in ('doodh','safai','chara','nasl','sehat','doosra')),
  assigned_staff_id uuid references public.staff(id) on delete restrict,
  due_time time not null,
  -- bit 0 = Monday … bit 6 = Sunday (ISO day 1..7 → bit isodow-1); 127 = roz
  days_of_week smallint not null default 127 check (days_of_week between 1 and 127),
  start_date date not null,
  end_date date,
  instructions text check (instructions is null or length(instructions) <= 500),
  active boolean not null default true,
  version integer not null default 1,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint staff_task_template_end_after_start check (end_date is null or end_date >= start_date),
  constraint staff_task_template_active_needs_worker check (not active or assigned_staff_id is not null)
);
create index staff_task_templates_active_idx on public.staff_task_templates(active, assigned_staff_id);

create table public.staff_daily_tasks (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.staff_task_templates(id) on delete set null,
  task_date date not null,
  -- snapshots: editing or deleting the template / worker never rewrites history
  title text not null check (length(btrim(title)) between 1 and 120),
  category text not null check (category in ('doodh','safai','chara','nasl','sehat','doosra')),
  instructions text check (instructions is null or length(instructions) <= 500),
  due_time time not null,
  assigned_staff_id uuid references public.staff(id) on delete set null,
  assigned_staff_name text not null,
  assigned_staff_no text,
  status text not null default 'pending' check (status in ('pending','done','skipped')),
  completed_at timestamptz,
  completed_by_user uuid,
  completed_by_staff_id uuid references public.staff(id) on delete set null,
  completed_by_staff_name text,
  skip_reason text check (skip_reason is null or length(skip_reason) between 1 and 200),
  note text check (note is null or length(note) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_daily_task_once unique (template_id, task_date),
  constraint staff_daily_task_done_fields check (
    (status = 'done' and completed_at is not null)
    or (status <> 'done' and completed_at is null and completed_by_staff_id is null)),
  constraint staff_daily_task_skip_fields check ((status = 'skipped') = (skip_reason is not null))
);
create index staff_daily_tasks_date_status_idx on public.staff_daily_tasks(task_date, status);
create index staff_daily_tasks_staff_date_idx on public.staff_daily_tasks(assigned_staff_id, task_date);
create index staff_daily_tasks_pending_idx on public.staff_daily_tasks(task_date) where status = 'pending';

create table public.staff_task_history (
  id bigint generated always as identity primary key,
  daily_task_id uuid not null references public.staff_daily_tasks(id) on delete cascade,
  action text not null check (action in ('created','completed','skipped','reopened','reassigned','bulk_skipped')),
  previous_status text,
  new_status text,
  actor_user_id uuid default auth.uid(),
  actor_staff_id uuid references public.staff(id) on delete set null,
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now()
);
create index staff_task_history_task_idx on public.staff_task_history(daily_task_id, created_at);

create trigger staff_task_templates_touch before update on public.staff_task_templates
  for each row execute function public.trg_touch();
create trigger staff_daily_tasks_touch before update on public.staff_daily_tasks
  for each row execute function public.trg_touch();
create trigger subscription_write_guard before insert or update or delete on public.staff_task_templates
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert or update or delete on public.staff_daily_tasks
  for each row execute function private.guard_subscription_write();
create trigger subscription_write_guard before insert or update or delete on public.staff_task_history
  for each row execute function private.guard_subscription_write();

-- History is append-only.
create or replace function private.staff_task_history_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'STAFF_TASK_HISTORY_IMMUTABLE' using errcode = '42501'; end $$;
create trigger staff_task_history_no_change before update or delete on public.staff_task_history
  for each row when (pg_trigger_depth() = 0) execute function private.staff_task_history_immutable();

-- ── RLS: read only; writes only through RPCs ─────────────────────────
alter table public.staff_task_templates enable row level security;
alter table public.staff_daily_tasks enable row level security;
alter table public.staff_task_history enable row level security;

create policy staff_task_templates_read on public.staff_task_templates for select to authenticated
  using ((select private.staff_task_can_view()));
create policy staff_daily_tasks_read on public.staff_daily_tasks for select to authenticated
  using ((select private.staff_task_can_view()));
create policy staff_task_history_read on public.staff_task_history for select to authenticated
  using ((select private.staff_task_can_view()));

revoke all on public.staff_task_templates, public.staff_daily_tasks, public.staff_task_history from public, anon, authenticated;
grant select on public.staff_task_templates, public.staff_daily_tasks, public.staff_task_history to authenticated;

do $$ begin
  if (select enabled from private.demo_access where id = 1) then
    grant select on public.staff_task_templates, public.staff_daily_tasks, public.staff_task_history to anon;
    create policy staff_task_templates_demo_read on public.staff_task_templates for select to anon
      using ((select private.demo_access_enabled()));
    create policy staff_daily_tasks_demo_read on public.staff_daily_tasks for select to anon
      using ((select private.demo_access_enabled()));
    create policy staff_task_history_demo_read on public.staff_task_history for select to anon
      using ((select private.demo_access_enabled()));
  end if;
end $$;

-- ── Helpers ──────────────────────────────────────────────────────────
create or replace function private.staff_task_runs_on(p_mask smallint, p_day date) returns boolean
language sql immutable set search_path = '' as $$
  select (p_mask & (1 << (extract(isodow from p_day)::int - 1))) <> 0
$$;
revoke all on function private.staff_task_runs_on(smallint, date) from public, anon, authenticated;

create or replace function private.staff_task_assert_active_staff(p_staff uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_staff is null or not exists (
    select 1 from public.staff s where s.id = p_staff and s.active and s.retired_on is null
  ) then
    raise exception 'STAFF_TASK_WORKER_INACTIVE' using errcode = '22023';
  end if;
end $$;
revoke all on function private.staff_task_assert_active_staff(uuid) from public, anon, authenticated;

-- ── Templates (owner / demo only in v1) ──────────────────────────────
create or replace function public.save_staff_task_template(
  p_id uuid, p_expected_version integer, p_title text, p_category text, p_staff_id uuid,
  p_due_time time, p_days_of_week smallint, p_start_date date, p_end_date date default null,
  p_instructions text default null, p_apply_to_today boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_instr text := nullif(btrim(coalesce(p_instructions, '')), '');
  v_staff public.staff%rowtype;
begin
  if not private.staff_task_can_manage() then raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
  if length(v_title) not between 1 and 120 then raise exception 'STAFF_TASK_TITLE_INVALID' using errcode = '22023'; end if;
  if p_category is null or p_category not in ('doodh','safai','chara','nasl','sehat','doosra') then
    raise exception 'STAFF_TASK_CATEGORY_INVALID' using errcode = '22023'; end if;
  if p_due_time is null then raise exception 'STAFF_TASK_TIME_INVALID' using errcode = '22023'; end if;
  if p_days_of_week is null or p_days_of_week not between 1 and 127 then
    raise exception 'STAFF_TASK_DAYS_INVALID' using errcode = '22023'; end if;
  if p_start_date is null or p_start_date > public.farm_today() + 365 then
    raise exception 'STAFF_TASK_START_INVALID' using errcode = '22023'; end if;
  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'STAFF_TASK_END_INVALID' using errcode = '22023'; end if;
  if v_instr is not null and length(v_instr) > 500 then raise exception 'STAFF_TASK_INSTRUCTIONS_TOO_LONG' using errcode = '22023'; end if;
  perform private.staff_task_assert_active_staff(p_staff_id);
  select * into v_staff from public.staff where id = p_staff_id;

  if p_id is null then
    if p_start_date < public.farm_today() then raise exception 'STAFF_TASK_START_INVALID' using errcode = '22023'; end if;
    if (select count(*) from public.staff_task_templates where active) >= 200 then
      raise exception 'STAFF_TASK_TEMPLATE_LIMIT' using errcode = '22023'; end if;
    insert into public.staff_task_templates(title, category, assigned_staff_id, due_time, days_of_week,
      start_date, end_date, instructions)
    values (v_title, p_category, p_staff_id, p_due_time, p_days_of_week, p_start_date, p_end_date, v_instr)
    returning id into v_id;
    return v_id;
  end if;

  update public.staff_task_templates t
  set title = v_title, category = p_category, assigned_staff_id = p_staff_id, due_time = p_due_time,
      days_of_week = p_days_of_week, start_date = p_start_date, end_date = p_end_date,
      instructions = v_instr, version = t.version + 1, updated_by = auth.uid()
  where t.id = p_id and t.version = p_expected_version
  returning t.id into v_id;
  if v_id is null then
    if exists (select 1 from public.staff_task_templates where id = p_id) then
      raise exception 'STAFF_TASK_STALE' using errcode = '40001';
    end if;
    raise exception 'STAFF_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- Past and done rows keep their snapshot. Only today's still-pending row
  -- follows the edit, and only when the owner asks for it.
  if p_apply_to_today then
    update public.staff_daily_tasks d
    set title = v_title, category = p_category, instructions = v_instr, due_time = p_due_time,
        assigned_staff_id = p_staff_id, assigned_staff_name = v_staff.name, assigned_staff_no = v_staff.worker_no,
        version = d.version + 1
    where d.template_id = v_id and d.task_date = public.farm_today() and d.status = 'pending';
  end if;
  return v_id;
end $$;

create or replace function public.set_staff_task_template_active(p_id uuid, p_expected_version integer, p_active boolean)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_version integer; v_staff uuid;
begin
  if not private.staff_task_can_manage() then raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
  select assigned_staff_id into v_staff from public.staff_task_templates where id = p_id;
  if not found then raise exception 'STAFF_TASK_NOT_FOUND' using errcode = 'P0002'; end if;
  if p_active then perform private.staff_task_assert_active_staff(v_staff); end if;
  update public.staff_task_templates t set active = p_active, version = t.version + 1, updated_by = auth.uid()
  where t.id = p_id and t.version = p_expected_version
  returning t.version into v_version;
  if v_version is null then raise exception 'STAFF_TASK_STALE' using errcode = '40001'; end if;
  return v_version;
end $$;

-- Used by the retire flow: pause or move every active template of a worker.
create or replace function public.reassign_staff_task_templates(p_from_staff uuid, p_to_staff uuid default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if not private.staff_task_can_manage() then raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_to_staff is null then
    update public.staff_task_templates t set active = false, version = t.version + 1, updated_by = auth.uid()
    where t.assigned_staff_id = p_from_staff and t.active;
  else
    perform private.staff_task_assert_active_staff(p_to_staff);
    update public.staff_task_templates t set assigned_staff_id = p_to_staff, version = t.version + 1, updated_by = auth.uid()
    where t.assigned_staff_id = p_from_staff and t.active;
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ── Daily generation (idempotent, back-fills at most 7 days) ─────────
create or replace function public.ensure_staff_tasks(p_until date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := public.farm_today();
  v_until date := least(coalesce(p_until, v_today), v_today);
  v_count integer;
begin
  if not private.staff_task_can_view() then raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
  with candidates as (
    select t.*, d::date task_date
    from public.staff_task_templates t
    cross join generate_series(greatest(t.start_date, v_today - 7), least(coalesce(t.end_date, v_until), v_until), interval '1 day') d
    where t.active and t.assigned_staff_id is not null
      and private.staff_task_runs_on(t.days_of_week, d::date)
  ), inserted as (
    insert into public.staff_daily_tasks(template_id, task_date, title, category, instructions, due_time,
      assigned_staff_id, assigned_staff_name, assigned_staff_no)
    select c.id, c.task_date, c.title, c.category, c.instructions, c.due_time,
      c.assigned_staff_id, s.name, s.worker_no
    from candidates c join public.staff s on s.id = c.assigned_staff_id
      and s.active and s.retired_on is null -- never create work for a retired/paused worker
    on conflict (template_id, task_date) do nothing
    returning id
  ), logged as (
    insert into public.staff_task_history(daily_task_id, action, new_status)
    select id, 'created', 'pending' from inserted
    returning 1
  )
  select count(*) into v_count from logged;
  return v_count;
end $$;

-- ── Task actions ─────────────────────────────────────────────────────
create or replace function private.staff_task_lock(p_task uuid, p_expected_version integer)
returns public.staff_daily_tasks
language plpgsql security definer set search_path = '' as $$
declare v public.staff_daily_tasks%rowtype;
begin
  select * into v from public.staff_daily_tasks where id = p_task for update;
  if not found then raise exception 'STAFF_TASK_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.staff_task_can_act(v.assigned_staff_id) then
    raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
  if p_expected_version is not null and v.version <> p_expected_version then
    raise exception 'STAFF_TASK_STALE' using errcode = '40001'; end if;
  return v;
end $$;
revoke all on function private.staff_task_lock(uuid, integer) from public, anon, authenticated;

create or replace function public.complete_staff_task(
  p_task_id uuid, p_expected_version integer, p_done_by_staff_id uuid default null,
  p_completed_at timestamptz default null, p_note text default null
) returns public.staff_daily_tasks
language plpgsql security definer set search_path = '' as $$
declare
  v public.staff_daily_tasks%rowtype;
  v_now timestamptz := public.farm_local_now() at time zone 'Asia/Karachi'; -- one farm clock everywhere
  v_at timestamptz := coalesce(p_completed_at, v_now);
  v_by uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  -- Re-completing the same task is a no-op for retries, not a second record.
  select * into v from public.staff_daily_tasks where id = p_task_id;
  if found and v.status = 'done' then
    if not private.staff_task_can_act(v.assigned_staff_id) then raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
    raise exception 'STAFF_TASK_ALREADY_DONE' using errcode = '23505',
      detail = coalesce(v.completed_by_staff_name, '') || '|' || to_char(v.completed_at at time zone 'Asia/Karachi', 'HH12:MI AM');
  end if;
  v := private.staff_task_lock(p_task_id, p_expected_version);
  if v.status = 'done' then raise exception 'STAFF_TASK_ALREADY_DONE' using errcode = '23505'; end if;
  if v.status = 'skipped' then raise exception 'STAFF_TASK_SKIPPED' using errcode = '22023'; end if;
  if v_note is not null and length(v_note) > 500 then raise exception 'STAFF_TASK_NOTE_TOO_LONG' using errcode = '22023'; end if;
  if v_at > v_now + interval '2 minutes'
     or (v_at at time zone 'Asia/Karachi')::date < v.task_date then
    raise exception 'STAFF_TASK_TIME_INVALID' using errcode = '22023';
  end if;
  -- A Super worker can only record his own work; the owner may pick anyone.
  v_by := coalesce(p_done_by_staff_id, v.assigned_staff_id);
  if not private.staff_task_can_manage() and v_by is distinct from private.current_staff_id() then
    raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
  if v_by is not null and not exists (select 1 from public.staff where id = v_by) then
    raise exception 'STAFF_TASK_WORKER_INACTIVE' using errcode = '22023'; end if;

  update public.staff_daily_tasks d
  set status = 'done', completed_at = v_at, completed_by_user = auth.uid(), completed_by_staff_id = v_by,
      completed_by_staff_name = (select name from public.staff where id = v_by),
      note = coalesce(v_note, d.note), version = d.version + 1
  where d.id = p_task_id
  returning * into v;
  insert into public.staff_task_history(daily_task_id, action, previous_status, new_status, actor_staff_id, note)
  values (p_task_id, 'completed', 'pending', 'done', private.current_staff_id(), v_note);
  return v;
end $$;

create or replace function public.skip_staff_task(p_task_id uuid, p_expected_version integer, p_reason text)
returns public.staff_daily_tasks
language plpgsql security definer set search_path = '' as $$
declare
  v public.staff_daily_tasks%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  v := private.staff_task_lock(p_task_id, p_expected_version);
  if v.status <> 'pending' then raise exception 'STAFF_TASK_NOT_PENDING' using errcode = '22023'; end if;
  if length(v_reason) not between 1 and 200 then raise exception 'STAFF_TASK_REASON_REQUIRED' using errcode = '22023'; end if;
  update public.staff_daily_tasks d set status = 'skipped', skip_reason = v_reason, version = d.version + 1
  where d.id = p_task_id returning * into v;
  insert into public.staff_task_history(daily_task_id, action, previous_status, new_status, actor_staff_id, note)
  values (p_task_id, 'skipped', 'pending', 'skipped', private.current_staff_id(), v_reason);
  return v;
end $$;

-- Undo a wrong tap: same farm day only, reason required.
create or replace function public.reopen_staff_task(p_task_id uuid, p_expected_version integer, p_reason text)
returns public.staff_daily_tasks
language plpgsql security definer set search_path = '' as $$
declare
  v public.staff_daily_tasks%rowtype;
  v_prev text;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  v := private.staff_task_lock(p_task_id, p_expected_version);
  if v.status = 'pending' then raise exception 'STAFF_TASK_NOT_CLOSED' using errcode = '22023'; end if;
  if length(v_reason) not between 3 and 200 then raise exception 'STAFF_TASK_REASON_REQUIRED' using errcode = '22023'; end if;
  -- Today's task can always be reopened; an older task only if it was closed today.
  if v.task_date <> public.farm_today()
     and (coalesce(v.completed_at, v.updated_at) at time zone 'Asia/Karachi')::date <> public.farm_today() then
    raise exception 'STAFF_TASK_REOPEN_EXPIRED' using errcode = '22023'; end if;
  v_prev := v.status;
  update public.staff_daily_tasks d
  set status = 'pending', completed_at = null, completed_by_user = null, completed_by_staff_id = null,
      completed_by_staff_name = null, skip_reason = null, version = d.version + 1
  where d.id = p_task_id returning * into v;
  insert into public.staff_task_history(daily_task_id, action, previous_status, new_status, actor_staff_id, note)
  values (p_task_id, 'reopened', v_prev, 'pending', private.current_staff_id(), v_reason);
  return v;
end $$;

create or replace function public.reassign_staff_task(p_task_id uuid, p_expected_version integer, p_staff_id uuid)
returns public.staff_daily_tasks
language plpgsql security definer set search_path = '' as $$
declare v public.staff_daily_tasks%rowtype; v_staff public.staff%rowtype; v_old text;
begin
  if not private.staff_task_can_manage() then raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
  v := private.staff_task_lock(p_task_id, p_expected_version);
  if v.status <> 'pending' then raise exception 'STAFF_TASK_NOT_PENDING' using errcode = '22023'; end if;
  perform private.staff_task_assert_active_staff(p_staff_id);
  select * into v_staff from public.staff where id = p_staff_id;
  v_old := v.assigned_staff_name;
  update public.staff_daily_tasks d
  set assigned_staff_id = p_staff_id, assigned_staff_name = v_staff.name, assigned_staff_no = v_staff.worker_no,
      version = d.version + 1
  where d.id = p_task_id returning * into v;
  insert into public.staff_task_history(daily_task_id, action, previous_status, new_status, note)
  values (p_task_id, 'reassigned', 'pending', 'pending', v_old || ' → ' || v_staff.name);
  return v;
end $$;

-- Close old late tasks in one go (owner).
create or replace function public.skip_old_staff_tasks(p_before date, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.staff_task_can_manage() then raise exception 'STAFF_TASK_NOT_ALLOWED' using errcode = '42501'; end if;
  if length(v_reason) not between 3 and 200 then raise exception 'STAFF_TASK_REASON_REQUIRED' using errcode = '22023'; end if;
  if p_before is null or p_before > public.farm_today() then raise exception 'STAFF_TASK_START_INVALID' using errcode = '22023'; end if;
  with closed as (
    update public.staff_daily_tasks d set status = 'skipped', skip_reason = v_reason, version = d.version + 1
    where d.status = 'pending' and d.task_date < p_before
    returning d.id
  ), logged as (
    insert into public.staff_task_history(daily_task_id, action, previous_status, new_status, note)
    select id, 'bulk_skipped', 'pending', 'skipped', v_reason from closed returning 1
  ) select count(*) into v_count from logged;
  return v_count;
end $$;

-- ── Reads ────────────────────────────────────────────────────────────
-- One checklist query: the chosen day plus every still-open earlier task
-- (carry-over), with "late" computed from the farm clock, never stored.
create or replace function public.staff_checklist(
  p_date date default null, p_staff_id uuid default null, p_mine boolean default false,
  p_limit integer default 200, p_offset integer default 0
) returns table (
  id uuid, template_id uuid, task_date date, title text, category text, instructions text, due_time time,
  assigned_staff_id uuid, assigned_staff_name text, assigned_staff_no text, status text, is_late boolean,
  late_minutes integer, carried_over boolean, completed_at timestamptz, completed_by_staff_name text,
  skip_reason text, note text, version integer
)
language sql stable security definer set search_path = '' as $$
  with ctx as (
    select coalesce(p_date, public.farm_today()) d, public.farm_today() today, public.farm_local_now() now_local,
      case when p_mine then private.current_staff_id() else p_staff_id end who
  )
  select t.id, t.template_id, t.task_date, t.title, t.category, t.instructions, t.due_time,
    t.assigned_staff_id, t.assigned_staff_name, t.assigned_staff_no, t.status,
    (t.status = 'pending' and (t.task_date + t.due_time) < c.now_local) is_late,
    case when t.status = 'pending' and (t.task_date + t.due_time) < c.now_local
      then (extract(epoch from (c.now_local - (t.task_date + t.due_time))) / 60)::int end late_minutes,
    (t.task_date < c.d) carried_over,
    t.completed_at, t.completed_by_staff_name, t.skip_reason, t.note, t.version
  from public.staff_daily_tasks t cross join ctx c
  where private.staff_task_can_view()
    and (t.task_date = c.d or (c.d = c.today and t.status = 'pending' and t.task_date < c.d))
    and (c.who is null or t.assigned_staff_id = c.who)
    and (not p_mine or c.who is not null)
  order by (t.status = 'pending' and (t.task_date + t.due_time) < c.now_local) desc, t.task_date, t.due_time, t.title
  limit least(greatest(coalesce(p_limit, 200), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
$$;

create or replace function public.staff_checklist_summary(p_date date default null, p_mine boolean default false)
returns table (total integer, done integer, pending integer, skipped integer, late integer, late_carried integer,
  upcoming_hour integer, next_title text, next_due time)
language sql stable security definer set search_path = '' as $$
  with ctx as (
    select coalesce(p_date, public.farm_today()) d, public.farm_today() today, public.farm_local_now() now_local,
      case when p_mine then private.current_staff_id() end who
  ), rows as (
    select t.*, (t.status = 'pending' and (t.task_date + t.due_time) < c.now_local) late, c.d, c.now_local
    from public.staff_daily_tasks t cross join ctx c
    where private.staff_task_can_view()
      and (t.task_date = c.d or (c.d = c.today and t.status = 'pending' and t.task_date < c.d))
      and (not p_mine or (c.who is not null and t.assigned_staff_id = c.who))
  )
  select
    count(*) filter (where task_date = d)::int,
    count(*) filter (where task_date = d and status = 'done')::int,
    count(*) filter (where status = 'pending' and not late)::int,
    count(*) filter (where task_date = d and status = 'skipped')::int,
    count(*) filter (where late)::int,
    count(*) filter (where late and task_date < d)::int,
    count(*) filter (where status = 'pending' and not late
      and (task_date + due_time) <= now_local + interval '60 minutes')::int,
    (select r.title from rows r where r.status = 'pending' and not r.late order by r.task_date, r.due_time limit 1),
    (select r.due_time from rows r where r.status = 'pending' and not r.late order by r.task_date, r.due_time limit 1)
  from rows
$$;

create or replace function public.staff_task_history_page(
  p_from date, p_to date, p_staff_id uuid default null, p_category text default null, p_status text default null,
  p_limit integer default 50, p_offset integer default 0
) returns table (id uuid, task_date date, title text, category text, due_time time, assigned_staff_name text,
  assigned_staff_no text, status text, completed_at timestamptz, completed_by_staff_name text, skip_reason text,
  note text, was_late boolean, reopened_count integer, total_count bigint)
language sql stable security definer set search_path = '' as $$
  select t.id, t.task_date, t.title, t.category, t.due_time, t.assigned_staff_name, t.assigned_staff_no, t.status,
    t.completed_at, t.completed_by_staff_name, t.skip_reason, t.note,
    (t.status = 'done' and (t.completed_at at time zone 'Asia/Karachi') > (t.task_date + t.due_time)) was_late,
    (select count(*)::int from public.staff_task_history h where h.daily_task_id = t.id and h.action = 'reopened'),
    count(*) over ()
  from public.staff_daily_tasks t
  where private.staff_task_can_view()
    and p_from is not null and p_to is not null and p_to >= p_from and p_to - p_from <= 366
    and t.task_date between p_from and p_to
    and (p_staff_id is null or t.assigned_staff_id = p_staff_id)
    and (p_category is null or t.category = p_category)
    and (p_status is null or t.status = p_status)
  order by t.task_date desc, t.due_time desc, t.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
$$;

create or replace function public.staff_task_worker_stats(p_from date, p_to date)
returns table (staff_id uuid, staff_name text, staff_no text, total integer, done integer, done_late integer,
  skipped integer, still_open integer)
language sql stable security definer set search_path = '' as $$
  select t.assigned_staff_id, max(t.assigned_staff_name), max(t.assigned_staff_no),
    count(*)::int,
    count(*) filter (where t.status = 'done')::int,
    count(*) filter (where t.status = 'done' and (t.completed_at at time zone 'Asia/Karachi') > (t.task_date + t.due_time))::int,
    count(*) filter (where t.status = 'skipped')::int,
    count(*) filter (where t.status = 'pending')::int
  from public.staff_daily_tasks t
  where private.staff_task_can_view()
    and p_from is not null and p_to is not null and p_to >= p_from and p_to - p_from <= 366
    and t.task_date between p_from and p_to
  group by t.assigned_staff_id
  order by max(t.assigned_staff_name)
$$;

-- ── Function grants ──────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'public.save_staff_task_template(uuid,integer,text,text,uuid,time,smallint,date,date,text,boolean)',
    'public.set_staff_task_template_active(uuid,integer,boolean)',
    'public.reassign_staff_task_templates(uuid,uuid)',
    'public.ensure_staff_tasks(date)',
    'public.complete_staff_task(uuid,integer,uuid,timestamptz,text)',
    'public.skip_staff_task(uuid,integer,text)',
    'public.reopen_staff_task(uuid,integer,text)',
    'public.reassign_staff_task(uuid,integer,uuid)',
    'public.skip_old_staff_tasks(date,text)',
    'public.staff_checklist(date,uuid,boolean,integer,integer)',
    'public.staff_checklist_summary(date,boolean)',
    'public.staff_task_history_page(date,date,uuid,text,text,integer,integer)',
    'public.staff_task_worker_stats(date,date)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
    if (select enabled from private.demo_access where id = 1) then
      execute format('grant execute on function %s to anon', f);
    end if;
  end loop;
end $$;

-- ── Worker delete safety ─────────────────────────────────────────────
-- Past daily tasks keep the worker's name snapshot (FK set null). An ACTIVE
-- template still pointing at the worker blocks the delete (on delete restrict)
-- so the owner must pause or reassign it first; paused templates are detached.
create or replace function private.staff_task_detach_paused_templates() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.staff_task_templates where assigned_staff_id = old.id and active) then
    raise exception 'STAFF_TASK_WORKER_HAS_TEMPLATES' using errcode = '23503';
  end if;
  update public.staff_task_templates set assigned_staff_id = null where assigned_staff_id = old.id and not active;
  return old;
end $$;
create trigger staff_task_detach_paused_templates before delete on public.staff
  for each row execute function private.staff_task_detach_paused_templates();
