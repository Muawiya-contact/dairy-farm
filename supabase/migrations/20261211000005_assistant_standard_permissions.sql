-- Keep the standard preset aligned with workflows whose database permissions
-- are enforced end-to-end. Financial, payroll, inventory-write and historical
-- correction routines remain owner-only until each legacy RPC has a dedicated
-- permission-aware server path.
create or replace function private.standard_assistant_permissions() returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'dashboard.view', true,
    'animals.view', true, 'animals.create', true, 'animals.edit', true, 'animals.delete', false,
    'milk.view', true, 'milk.create', true, 'milk.edit', false, 'milk.delete', false,
    'inventory.view', true, 'inventory.create', false, 'inventory.edit', false, 'inventory.delete', false,
    'tasks.view', true, 'tasks.create', true, 'tasks.edit', true, 'tasks.delete', false,
    'workers.view', false, 'workers.create', false, 'workers.edit', false, 'workers.delete', false,
    'customers.view', false, 'customers.create', false, 'customers.edit', false, 'customers.delete', false,
    'galla.view', false, 'galla.create', false, 'galla.edit', false, 'galla.delete', false,
    'expenses.view', false, 'expenses.create', false, 'expenses.edit', false, 'expenses.delete', false,
    'reports.view', false, 'reports.export', false,
    'settings.view', false, 'settings.edit', false,
    'team.manage', false
  )
$$;

update private.team_members
set permissions = private.standard_assistant_permissions(), updated_at = now()
where role_preset = 'standard';
