-- Production schema drift removed the default argument from this helper.
-- Owner-facing Super-worker RPCs invoke it without an explicit user id, so
-- retaining the default is required for the list and shared-rule endpoints.
create or replace function private.is_team_admin(p_user_id uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.app_owner where user_id = p_user_id)
$$;

revoke all on function private.is_team_admin(uuid) from public, anon, authenticated;
grant execute on function private.is_team_admin(uuid) to authenticated;
