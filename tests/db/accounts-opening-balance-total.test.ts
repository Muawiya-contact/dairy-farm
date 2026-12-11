import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const migration = resolve(process.cwd(), "supabase/migrations/20261212120100_accounts_opening_balance_total.sql");

test("opening-balance KPI totals run in SQL and obey account RLS for each role", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema private;
      create table private.demo_access (enabled boolean not null);
      insert into private.demo_access values (false);
      create function private.demo_access_enabled() returns boolean language sql stable security definer set search_path = private, pg_temp as $$
        select enabled from private.demo_access limit 1
      $$;
      create table public.accounts (id integer primary key, opening_balance numeric not null, active boolean not null);
      insert into public.accounts values (1, 100000.25, true), (2, -250.10, false);
      alter table public.accounts enable row level security;
      create policy staging_accounts_read on public.accounts for select to anon using ((select private.demo_access_enabled()));
      create policy owner_accounts_read on public.accounts for select to authenticated
        using (id::text = current_setting('request.jwt.claim.account', true));
      grant select on public.accounts to anon, authenticated;
      grant usage on schema private to anon, authenticated;
    `);
    await db.exec(readFileSync(migration, "utf8"));
    expect((await db.query(`select has_function_privilege('anon','public.account_opening_balance_total()','EXECUTE') as anon_execute,
      has_function_privilege('authenticated','public.account_opening_balance_total()','EXECUTE') as authenticated_execute`)).rows)
      .toEqual([{ anon_execute: false, authenticated_execute: true }]);
    await db.exec("set role anon");
    await expect(db.query("select public.account_opening_balance_total() as total")).rejects.toThrow(/permission denied/);
    await db.exec("reset role; set role authenticated; select set_config('request.jwt.claim.account', '1', false)");
    expect((await db.query("select public.account_opening_balance_total() as total")).rows).toEqual([{ total: "100000.25" }]);
    await db.query("select set_config('request.jwt.claim.account', '2', false)");
    expect((await db.query("select public.account_opening_balance_total() as total")).rows).toEqual([{ total: "-250.10" }]);
    await db.exec("reset role");
    expect((await db.query("select has_function_privilege('public','public.account_opening_balance_total()','EXECUTE') as public_execute")).rows)
      .toEqual([{ public_execute: false }]);
  } finally { await db.close(); }
});
