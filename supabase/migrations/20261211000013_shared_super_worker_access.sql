-- A Super worker is a login role, not a separate permission role. Every
-- active Super worker reads this single audited access rule.

create or replace function private.valid_super_worker_permissions(p_permissions jsonb) returns boolean
language sql immutable set search_path = '' as $$
  with known(key) as (values
    ('dashboard.view'),
    ('animals.view'), ('animals.create'), ('animals.edit'), ('animals.delete'),
    ('milk.view'), ('milk.create'), ('milk.edit'), ('milk.delete'),
    ('inventory.view'), ('inventory.create'), ('inventory.edit'), ('inventory.delete'),
    ('tasks.view'), ('tasks.create'), ('tasks.edit'), ('tasks.delete'),
    ('workers.view'), ('workers.create'), ('workers.edit'), ('workers.delete'),
    ('customers.view'), ('customers.create'), ('customers.edit'), ('customers.delete'),
    ('galla.view'), ('galla.create'), ('galla.edit'), ('galla.delete'),
    ('expenses.view'), ('expenses.create'), ('expenses.edit'), ('expenses.delete'),
    ('reports.view'), ('reports.export'), ('settings.view'), ('settings.edit'), ('team.manage')
  ), supplied as (select key, value from jsonb_each(p_permissions))
  select jsonb_typeof(p_permissions) = 'object'
    and (select count(*) from supplied) = (select count(*) from known)
    and not (p_permissions ? 'all')
    and not exists (select 1 from supplied where jsonb_typeof(value) <> 'boolean')
    and not exists (select 1 from supplied s left join known k using (key) where k.key is null)
    and not exists (select 1 from known k left join supplied s using (key) where s.key is null)
$$;
revoke all on function private.valid_super_worker_permissions(jsonb) from public, anon, authenticated;

create table if not exists private.super_worker_access (
  id smallint primary key default 1 check (id = 1),
  permissions jsonb not null default private.standard_assistant_permissions()
    check (private.valid_super_worker_permissions(permissions)),
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table private.super_worker_access enable row level security;
revoke all on private.super_worker_access from public, anon, authenticated;

insert into private.super_worker_access (id, permissions)
values (1, private.standard_assistant_permissions())
on conflict (id) do nothing;

create table if not exists private.super_worker_access_audit (
  id bigint generated always as identity primary key,
  before_permissions jsonb not null,
  after_permissions jsonb not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  check (private.valid_super_worker_permissions(before_permissions)),
  check (private.valid_super_worker_permissions(after_permissions))
);
alter table private.super_worker_access_audit enable row level security;
revoke all on private.super_worker_access_audit from public, anon, authenticated;

create or replace function private.write_super_worker_access(p_permissions jsonb, p_expected_version integer, p_actor uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare current_row private.super_worker_access%rowtype;
begin
  if not private.valid_super_worker_permissions(p_permissions) then
    raise exception 'SUPER_WORKER_ACCESS_INVALID' using errcode = '22023';
  end if;
  select * into current_row from private.super_worker_access where id = 1 for update;
  if current_row.version <> p_expected_version then
    raise exception 'SUPER_WORKER_ACCESS_STALE' using errcode = '40001';
  end if;
  insert into private.super_worker_access_audit(before_permissions, after_permissions, changed_by)
  values (current_row.permissions, p_permissions, p_actor);
  update private.super_worker_access
  set permissions = p_permissions, version = version + 1, updated_by = p_actor, updated_at = now()
  where id = 1;
  return current_row.version + 1;
end $$;
revoke all on function private.write_super_worker_access(jsonb, integer, uuid) from public, anon, authenticated;

create or replace function public.super_worker_access_for_admin() returns table (permissions jsonb, version integer, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select swa.permissions, swa.version, swa.updated_at
  from private.super_worker_access swa
  where swa.id = 1 and private.is_team_admin()
$$;
revoke all on function public.super_worker_access_for_admin() from public, anon;
grant execute on function public.super_worker_access_for_admin() to authenticated;

create or replace function public.set_super_worker_access(p_permissions jsonb, p_expected_version integer) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_team_admin() then raise exception 'SUPER_WORKER_NOT_ALLOWED' using errcode = '42501'; end if;
  return private.write_super_worker_access(p_permissions, p_expected_version, auth.uid());
end $$;
revoke all on function public.set_super_worker_access(jsonb, integer) from public, anon;
grant execute on function public.set_super_worker_access(jsonb, integer) to authenticated;

create or replace function public.set_super_worker_access_for_admin(p_admin_id uuid, p_permissions jsonb, p_expected_version integer) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_team_admin(p_admin_id) then raise exception 'SUPER_WORKER_NOT_ALLOWED' using errcode = '42501'; end if;
  return private.write_super_worker_access(p_permissions, p_expected_version, p_admin_id);
end $$;
revoke all on function public.set_super_worker_access_for_admin(uuid, jsonb, integer) from public, anon, authenticated;

-- The service-role staging helper is deliberately unreachable by browsers.
create or replace function public.staging_demo_super_worker_access(p_admin_id uuid) returns table (permissions jsonb, version integer, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select permissions, version, updated_at from private.super_worker_access where id = 1
$$;
revoke all on function public.staging_demo_super_worker_access(uuid) from public, anon, authenticated;

create or replace function public.staging_set_super_worker_access(p_admin_id uuid, p_permissions jsonb, p_expected_version integer) returns integer
language sql security definer set search_path = '' as $$
  select private.write_super_worker_access(p_permissions, p_expected_version, p_admin_id)
$$;
revoke all on function public.staging_set_super_worker_access(uuid, jsonb, integer) from public, anon, authenticated;

-- Existing member-level values are retained only for audit/backward
-- compatibility. They are no longer read by authorization.
create or replace function private.has_farm_permission(p_permission text, p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    private.is_app_owner()
    or exists (
      select 1 from private.team_members tm
      join private.super_worker_access swa on swa.id = 1
      where tm.auth_user_id = p_user_id and tm.is_active
        and coalesce((swa.permissions ->> p_permission)::boolean, false)
    ), false
  )
$$;

create or replace function public.my_farm_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when private.is_app_owner() then jsonb_build_object('role', 'admin', 'permissions', jsonb_build_object('all', true), 'member_id', null, 'name', null, 'photo_path', null, 'must_change_pin', false)
    else coalesce((
      select jsonb_build_object('role', 'assistant', 'permissions', swa.permissions, 'member_id', tm.id,
        'name', tm.name, 'photo_path', tm.photo_path, 'must_change_pin', tm.must_change_pin)
      from private.team_members tm join private.super_worker_access swa on swa.id = 1
      where tm.auth_user_id = auth.uid() and tm.is_active
    ), jsonb_build_object('role', 'none', 'permissions', '{}'::jsonb, 'member_id', null, 'name', null, 'photo_path', null, 'must_change_pin', false))
  end
$$;

-- Keep legacy RPC signatures for existing callers, but deliberately ignore
-- per-member permission arguments from now on.
create or replace function public.update_assistant_member(
  p_admin_id uuid, p_member_id uuid, p_name text, p_permissions jsonb, p_role_preset text, p_is_active boolean,
  p_pin_hash text default null, p_photo_path text default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_team_admin(p_admin_id) then raise exception 'SUPER_WORKER_NOT_ALLOWED' using errcode = '42501'; end if;
  update private.team_members set is_active = coalesce(p_is_active, is_active)
  where id = p_member_id and admin_id = p_admin_id;
  return found;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.staging_demo_super_worker_access(uuid), public.staging_set_super_worker_access(uuid, jsonb, integer), public.set_super_worker_access_for_admin(uuid, jsonb, integer), public.update_assistant_member(uuid, uuid, text, jsonb, text, boolean, text, text) to service_role;
  end if;
end $$;
