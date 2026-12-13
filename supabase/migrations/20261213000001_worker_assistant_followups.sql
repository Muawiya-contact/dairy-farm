-- Super workers may load the operational farm configuration needed by their
-- allowed daily pages.  This is read-only; Settings itself remains owner-only.
drop policy if exists assistant_operational_settings_read on public.settings;
create policy assistant_operational_settings_read on public.settings
for select to authenticated
using (
  (select private.has_farm_permission('dashboard.view'))
  or (select private.has_farm_permission('animals.view'))
  or (select private.has_farm_permission('milk.view'))
  or (select private.has_farm_permission('inventory.view'))
  or (select private.has_farm_permission('tasks.view'))
);

-- The owner is already authenticated by assistant-admin.  Keep the access
-- record private and expose it to that service-role function only, which
-- removes browser/RPC differences between deploy previews and production.
create or replace function public.super_worker_access_for_service_admin(p_admin_id uuid)
returns table (permissions jsonb, version integer, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_team_admin(p_admin_id) then
    raise exception 'SUPER_WORKER_NOT_ALLOWED' using errcode = '42501';
  end if;
  return query
    select swa.permissions, swa.version, swa.updated_at
    from private.super_worker_access swa
    where swa.id = 1;
end $$;

revoke all on function public.super_worker_access_for_service_admin(uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.super_worker_access_for_service_admin(uuid) to service_role;
  end if;
end $$;
