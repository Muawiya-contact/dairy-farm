-- A hidden module must never retain a write permission. This keeps the shared
-- owner-facing rule, sidebar visibility and RLS enforcement in agreement.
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
  ), supplied as (select key, value from jsonb_each(p_permissions)),
  dependent_permissions(view_key, action_key) as (values
    ('animals.view', 'animals.create'), ('animals.view', 'animals.edit'), ('animals.view', 'animals.delete'),
    ('milk.view', 'milk.create'), ('milk.view', 'milk.edit'), ('milk.view', 'milk.delete'),
    ('inventory.view', 'inventory.create'), ('inventory.view', 'inventory.edit'), ('inventory.view', 'inventory.delete'),
    ('tasks.view', 'tasks.create'), ('tasks.view', 'tasks.edit'), ('tasks.view', 'tasks.delete'),
    ('workers.view', 'workers.create'), ('workers.view', 'workers.edit'), ('workers.view', 'workers.delete'),
    ('customers.view', 'customers.create'), ('customers.view', 'customers.edit'), ('customers.view', 'customers.delete'),
    ('galla.view', 'galla.create'), ('galla.view', 'galla.edit'), ('galla.view', 'galla.delete'),
    ('expenses.view', 'expenses.create'), ('expenses.view', 'expenses.edit'), ('expenses.view', 'expenses.delete'),
    ('reports.view', 'reports.export'), ('settings.view', 'settings.edit')
  )
  select jsonb_typeof(p_permissions) = 'object'
    and (select count(*) from supplied) = (select count(*) from known)
    and not (p_permissions ? 'all')
    and not exists (select 1 from supplied where jsonb_typeof(value) <> 'boolean')
    and not exists (select 1 from supplied s left join known k using (key) where k.key is null)
    and not exists (select 1 from known k left join supplied s using (key) where s.key is null)
    and not exists (
      select 1 from dependent_permissions
      where coalesce((p_permissions ->> view_key)::boolean, false) is false
        and coalesce((p_permissions ->> action_key)::boolean, false) is true
    )
$$;
revoke all on function private.valid_super_worker_permissions(jsonb) from public, anon, authenticated;
