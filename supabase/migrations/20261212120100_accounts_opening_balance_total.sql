-- Keep the Settings KPI accurate without loading or summing every account row
-- in the browser. SECURITY INVOKER preserves the table's existing RLS boundary.
create function public.account_opening_balance_total()
returns numeric
language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(sum(a.opening_balance), 0)
  from public.accounts a
$$;

revoke all on function public.account_opening_balance_total() from public, anon, authenticated;
grant execute on function public.account_opening_balance_total() to authenticated;
