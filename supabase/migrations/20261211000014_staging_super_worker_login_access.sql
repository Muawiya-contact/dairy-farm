-- Preview visitors use a server-side synthetic owner. This helper is granted
-- only to service_role, so browser clients cannot bypass owner authorization.
create or replace function public.staging_set_super_worker_login_access(
  p_admin_id uuid,
  p_member_id uuid,
  p_is_active boolean
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.team_members
  set is_active = p_is_active
  where id = p_member_id and admin_id = p_admin_id;
  return found;
end $$;

revoke all on function public.staging_set_super_worker_login_access(uuid, uuid, boolean) from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.staging_set_super_worker_login_access(uuid, uuid, boolean) to service_role;
  end if;
end $$;
