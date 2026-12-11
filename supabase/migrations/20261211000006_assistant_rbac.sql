-- Assistant access is deliberately separate from the existing owner/editor model.
-- PIN hashes and internal Auth email addresses never leave the private schema.

alter table public.settings add column if not exists owner_photo_path text;

create table if not exists private.team_members (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id) on delete cascade,
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  phone text not null unique check (phone ~ '^\+923[0-9]{9}$'),
  internal_email text not null unique,
  pin_hash text not null check (length(pin_hash) >= 20),
  must_change_pin boolean not null default true,
  role_preset text not null default 'standard' check (role_preset in ('standard', 'custom')),
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  photo_path text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table private.team_members enable row level security;
revoke all on private.team_members from public, anon, authenticated;
create index if not exists team_members_admin_active_idx on private.team_members (admin_id) where is_active;
create index if not exists team_members_auth_user_idx on private.team_members (auth_user_id);

create table if not exists private.assistant_login_attempts (
  id bigint generated always as identity primary key,
  phone text not null,
  ip_address text not null,
  attempted_at timestamptz not null default now()
);
alter table private.assistant_login_attempts enable row level security;
revoke all on private.assistant_login_attempts from public, anon, authenticated;
create index if not exists assistant_login_attempts_rate_idx on private.assistant_login_attempts (phone, ip_address, attempted_at desc);

create or replace function private.standard_assistant_permissions() returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'dashboard.view', true,
    'animals.view', true, 'animals.create', true, 'animals.edit', true, 'animals.delete', false,
    'milk.view', true, 'milk.create', true, 'milk.edit', true, 'milk.delete', false,
    'inventory.view', true, 'inventory.create', true, 'inventory.edit', true, 'inventory.delete', false,
    'tasks.view', true, 'tasks.create', true, 'tasks.edit', true, 'tasks.delete', false,
    -- Payroll and staff records are financial/personnel data. They are not part
    -- of the safe daily-operations preset.
    'workers.view', false, 'workers.create', false, 'workers.edit', false, 'workers.delete', false,
    'customers.view', false, 'customers.create', false, 'customers.edit', false, 'customers.delete', false,
    'galla.view', false, 'galla.create', false, 'galla.edit', false, 'galla.delete', false,
    'expenses.view', false, 'expenses.create', false, 'expenses.edit', false, 'expenses.delete', false,
    'reports.view', false, 'reports.export', false,
    'settings.view', false, 'settings.edit', false,
    'team.manage', false
  )
$$;
revoke all on function private.standard_assistant_permissions() from public, anon, authenticated;

create or replace function private.is_team_admin(p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.app_owner where user_id = p_user_id)
$$;
revoke all on function private.is_team_admin(uuid) from public, anon, authenticated;
grant execute on function private.is_team_admin(uuid) to authenticated;

create or replace function public.team_admin_for_user(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_team_admin(p_user_id) $$;
revoke all on function public.team_admin_for_user(uuid) from public, anon, authenticated;

create or replace function private.has_farm_permission(p_permission text, p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    private.is_app_owner()
    or exists (
      select 1 from private.team_members tm
      where tm.auth_user_id = p_user_id
        and tm.is_active
        and coalesce((tm.permissions ->> p_permission)::boolean, false)
    ),
    false
  )
$$;
revoke all on function private.has_farm_permission(text, uuid) from public, anon, authenticated;
grant execute on function private.has_farm_permission(text, uuid) to authenticated;

create or replace function private.enforce_assistant_limit() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.is_active and (tg_op = 'INSERT' or old.is_active is false or old.admin_id <> new.admin_id) then
    if (select count(*) from private.team_members where admin_id = new.admin_id and is_active and id <> new.id) >= 5 then
      raise exception 'ASSISTANT_LIMIT_REACHED' using errcode = 'check_violation';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.enforce_assistant_limit() from public, anon, authenticated;
drop trigger if exists assistant_limit_guard on private.team_members;
create trigger assistant_limit_guard before insert or update of is_active, admin_id on private.team_members
for each row execute function private.enforce_assistant_limit();

create or replace function public.my_farm_access() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case
    when private.is_app_owner() then jsonb_build_object('role', 'admin', 'permissions', jsonb_build_object('all', true), 'member_id', null, 'name', null, 'photo_path', null, 'must_change_pin', false)
    else coalesce((
      select jsonb_build_object(
        'role', 'assistant', 'permissions', tm.permissions, 'member_id', tm.id,
        'name', tm.name, 'photo_path', tm.photo_path, 'must_change_pin', tm.must_change_pin
      )
      from private.team_members tm
      where tm.auth_user_id = auth.uid() and tm.is_active
    ), jsonb_build_object('role', 'none', 'permissions', '{}'::jsonb, 'member_id', null, 'name', null, 'photo_path', null, 'must_change_pin', false))
  end
$$;
revoke all on function public.my_farm_access() from public, anon;
grant execute on function public.my_farm_access() to authenticated;

create or replace function public.team_members_for_admin() returns table (
  id uuid, name text, phone text, role_preset text, permissions jsonb, photo_path text,
  is_active boolean, must_change_pin boolean, created_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select tm.id, tm.name, tm.phone, tm.role_preset, tm.permissions, tm.photo_path,
    tm.is_active, tm.must_change_pin, tm.created_at
  from private.team_members tm
  where private.is_team_admin()
  order by tm.created_at
$$;
revoke all on function public.team_members_for_admin() from public, anon;
grant execute on function public.team_members_for_admin() to authenticated;

-- Service-role only helpers. Edge Functions call these after validating either
-- the assistant's PIN or the authenticated farm admin.
create or replace function public.assistant_login_record(p_phone text) returns table (
  id uuid, auth_user_id uuid, pin_hash text, internal_email text, is_active boolean, must_change_pin boolean
)
language sql stable security definer set search_path = ''
as $$
  select tm.id, tm.auth_user_id, tm.pin_hash, tm.internal_email, tm.is_active, tm.must_change_pin
  from private.team_members tm where tm.phone = p_phone
$$;
revoke all on function public.assistant_login_record(text) from public, anon, authenticated;

create or replace function public.assistant_for_auth_user(p_auth_user_id uuid) returns table (
  id uuid, admin_id uuid, auth_user_id uuid, pin_hash text, internal_email text, is_active boolean, must_change_pin boolean
)
language sql stable security definer set search_path = ''
as $$
  select tm.id, tm.admin_id, tm.auth_user_id, tm.pin_hash, tm.internal_email, tm.is_active, tm.must_change_pin
  from private.team_members tm where tm.auth_user_id = p_auth_user_id
$$;
revoke all on function public.assistant_for_auth_user(uuid) from public, anon, authenticated;

create or replace function public.assistant_login_allowed(p_phone text, p_ip_address text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.assistant_login_attempts where attempted_at < now() - interval '24 hours';
  return (select count(*) < 5 from private.assistant_login_attempts
    where attempted_at >= now() - interval '15 minutes' and (phone = p_phone or ip_address = p_ip_address));
end $$;
revoke all on function public.assistant_login_allowed(text, text) from public, anon, authenticated;

create or replace function public.record_assistant_login_attempt(p_phone text, p_ip_address text) returns void
language sql security definer set search_path = ''
as $$
  insert into private.assistant_login_attempts(phone, ip_address) values (p_phone, p_ip_address)
$$;
revoke all on function public.record_assistant_login_attempt(text, text) from public, anon, authenticated;

create or replace function public.create_assistant_member(
  p_member_id uuid, p_admin_id uuid, p_auth_user_id uuid, p_name text, p_phone text, p_internal_email text, p_pin_hash text, p_permissions jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare member_id uuid;
begin
  insert into private.team_members (id, admin_id, auth_user_id, name, phone, internal_email, pin_hash, permissions)
  values (coalesce(p_member_id, gen_random_uuid()), p_admin_id, p_auth_user_id, btrim(p_name), p_phone, p_internal_email, p_pin_hash, coalesce(p_permissions, private.standard_assistant_permissions()))
  returning id into member_id;
  return member_id;
end $$;
revoke all on function public.create_assistant_member(uuid, uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.update_assistant_member(
  p_admin_id uuid, p_member_id uuid, p_name text, p_permissions jsonb, p_role_preset text, p_is_active boolean,
  p_pin_hash text default null, p_photo_path text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update private.team_members
  set name = coalesce(nullif(btrim(p_name), ''), name), permissions = coalesce(p_permissions, permissions),
      role_preset = coalesce(p_role_preset, role_preset), is_active = coalesce(p_is_active, is_active),
      pin_hash = coalesce(p_pin_hash, pin_hash), photo_path = coalesce(p_photo_path, photo_path),
      must_change_pin = case when p_pin_hash is null then must_change_pin else true end
  where id = p_member_id and admin_id = p_admin_id;
  return found;
end $$;
revoke all on function public.update_assistant_member(uuid, uuid, text, jsonb, text, boolean, text, text) from public, anon, authenticated;

create or replace function public.update_assistant_pin(p_auth_user_id uuid, p_pin_hash text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update private.team_members set pin_hash = p_pin_hash, must_change_pin = false where auth_user_id = p_auth_user_id and is_active;
  return found;
end $$;
revoke all on function public.update_assistant_pin(uuid, text) from public, anon, authenticated;

-- The Edge Functions use Supabase's service role. PGlite fixtures do not have
-- that role, so keep this grant conditional for database regression tests.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.assistant_login_record(text), public.assistant_for_auth_user(uuid),
      public.assistant_login_allowed(text, text), public.record_assistant_login_attempt(text, text), public.create_assistant_member(uuid, uuid, uuid, text, text, text, text, jsonb),
      public.update_assistant_member(uuid, uuid, text, jsonb, text, boolean, text, text), public.update_assistant_pin(uuid, text), public.team_admin_for_user(uuid) to service_role;
  end if;
end $$;

-- Daily operational permissions are added beside the existing owner policies.
-- Owner/editor access remains unchanged; an assistant only gets the exact action
-- permitted by its JSON policy.
do $$
declare item record;
begin
  for item in select * from (values
    ('animals', 'animals'), ('inseminations', 'animals'), ('calvings', 'animals'), ('health_events', 'animals'), ('animal_milk', 'animals'),
    ('milk_shifts', 'milk'), ('milk_deliveries', 'milk'), ('milk_dispositions', 'milk'),
    ('inventory_categories', 'inventory'), ('inventory_items', 'inventory'), ('inventory_movements', 'inventory'), ('animal_care_tasks', 'tasks')
  ) as mapped(table_name, module_name)
  loop
    execute format('create policy assistant_%1$s_select on public.%1$I for select to authenticated using ((select private.has_farm_permission(%2$L)))', item.table_name, item.module_name || '.view');
    execute format('create policy assistant_%1$s_insert on public.%1$I for insert to authenticated with check ((select private.has_farm_permission(%2$L)))', item.table_name, item.module_name || '.create');
    execute format('create policy assistant_%1$s_update on public.%1$I for update to authenticated using ((select private.has_farm_permission(%2$L))) with check ((select private.has_farm_permission(%2$L)))', item.table_name, item.module_name || '.edit');
    execute format('create policy assistant_%1$s_delete on public.%1$I for delete to authenticated using ((select private.has_farm_permission(%2$L)))', item.table_name, item.module_name || '.delete');
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-photos', 'profile-photos', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.can_manage_profile_photo(p_object_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_team_admin()
    or exists (
      select 1 from private.team_members tm
      where tm.auth_user_id = auth.uid() and tm.is_active and p_object_name like ('assistants/' || tm.id::text || '/%')
    )
$$;
revoke all on function private.can_manage_profile_photo(text) from public, anon, authenticated;
grant execute on function private.can_manage_profile_photo(text) to authenticated;
create policy profile_photos_read on storage.objects for select to authenticated using (bucket_id = 'profile-photos' and private.can_manage_profile_photo(name));
create policy profile_photos_write on storage.objects for insert to authenticated with check (bucket_id = 'profile-photos' and private.can_manage_profile_photo(name));
create policy profile_photos_update on storage.objects for update to authenticated using (bucket_id = 'profile-photos' and private.can_manage_profile_photo(name)) with check (bucket_id = 'profile-photos' and private.can_manage_profile_photo(name));
create policy profile_photos_delete on storage.objects for delete to authenticated using (bucket_id = 'profile-photos' and private.can_manage_profile_photo(name));
