-- Production verifies the caller in assistant-admin before invoking these
-- service-role helpers. The staging preview has a deliberately synthetic demo
-- owner, which is not an app_owner row, so the database helper must not repeat
-- a browser-session owner check here. Browser roles have no execute grant.

create or replace function public.create_super_worker(
  p_member_id uuid, p_admin_id uuid, p_auth_user_id uuid, p_staff_id uuid, p_internal_email text, p_pin_hash text, p_permissions jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare member_id uuid; worker_phone text;
begin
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

create or replace function public.update_assistant_member(
  p_admin_id uuid, p_member_id uuid, p_name text, p_permissions jsonb, p_role_preset text, p_is_active boolean,
  p_pin_hash text default null, p_photo_path text default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.team_members
  set permissions = coalesce(p_permissions, permissions), role_preset = coalesce(p_role_preset, role_preset),
      is_active = coalesce(p_is_active, is_active), pin_hash = coalesce(p_pin_hash, pin_hash),
      must_change_pin = case when p_pin_hash is null then must_change_pin else true end
  where id = p_member_id and admin_id = p_admin_id;
  return found;
end $$;
revoke all on function public.update_assistant_member(uuid, uuid, text, jsonb, text, boolean, text, text) from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.create_super_worker(uuid, uuid, uuid, uuid, text, text, jsonb), public.update_assistant_member(uuid, uuid, text, jsonb, text, boolean, text, text) to service_role;
  end if;
end $$;
