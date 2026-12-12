-- Server-only helpers for the anonymous staging preview manager. They are not
-- callable by browser roles and never return PIN hashes or internal emails.
create or replace function public.staging_demo_team_members(p_admin_id uuid)
returns table (
  id uuid, name text, phone text, role_preset text, permissions jsonb, photo_path text,
  is_active boolean, must_change_pin boolean, created_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select tm.id, tm.name, tm.phone, tm.role_preset, tm.permissions, tm.photo_path,
    tm.is_active, tm.must_change_pin, tm.created_at
  from private.team_members tm
  where tm.admin_id = p_admin_id
  order by tm.created_at
$$;
revoke all on function public.staging_demo_team_members(uuid) from public, anon, authenticated;

create or replace function public.staging_demo_assistant_auth_user(p_admin_id uuid, p_member_id uuid)
returns table (id uuid, auth_user_id uuid)
language sql stable security definer set search_path = ''
as $$
  select tm.id, tm.auth_user_id
  from private.team_members tm
  where tm.id = p_member_id and tm.admin_id = p_admin_id
$$;
revoke all on function public.staging_demo_assistant_auth_user(uuid, uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.staging_demo_team_members(uuid), public.staging_demo_assistant_auth_user(uuid, uuid) to service_role;
  end if;
end $$;
