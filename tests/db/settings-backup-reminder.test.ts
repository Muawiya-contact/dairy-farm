import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const migration = resolve(process.cwd(), "supabase/migrations/20261211130600_settings_backup_reminder.sql");

test("the backup reminder uses nullable settings data and keeps the existing RLS boundary", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema private;
      create table private.demo_access (enabled boolean not null);
      insert into private.demo_access values (false);
      create function private.demo_access_enabled() returns boolean language sql stable security definer set search_path = '' as $$
        select enabled from private.demo_access limit 1
      $$;
      grant usage on schema private to anon;
      grant execute on function private.demo_access_enabled() to anon;
      create table public.settings (id integer primary key, farm_name text not null);
      insert into public.settings values (1, 'Fictional test farm');
      alter table public.settings enable row level security;
      create policy owner_settings on public.settings for all to authenticated using (true) with check (true);
      create policy demo_read on public.settings for select to anon using ((select private.demo_access_enabled()));
      create policy demo_update on public.settings for update to anon using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
      grant select, update on public.settings to authenticated, anon;
    `);
    const grantsBefore = (await db.query(`select has_table_privilege('anon', 'public.settings', 'SELECT') as anon_select,
      has_table_privilege('anon', 'public.settings', 'UPDATE') as anon_update,
      has_table_privilege('authenticated', 'public.settings', 'UPDATE') as owner_update`)).rows[0];
    await db.exec(readFileSync(migration, "utf8"));
    expect((await db.query("select last_backup_at from public.settings where id = 1")).rows).toEqual([{ last_backup_at: null }]);
    expect((await db.query(`select has_table_privilege('anon', 'public.settings', 'SELECT') as anon_select,
      has_table_privilege('anon', 'public.settings', 'UPDATE') as anon_update,
      has_table_privilege('authenticated', 'public.settings', 'UPDATE') as owner_update`)).rows[0]).toEqual(grantsBefore);

    await db.exec("set role anon");
    expect((await db.query("select id from public.settings")).rows).toEqual([]);
    expect((await db.query("update public.settings set last_backup_at = now() where id = 1 returning id")).rows).toEqual([]);
    await db.exec("reset role; update private.demo_access set enabled = true; set role anon");
    expect((await db.query("select id from public.settings")).rows).toEqual([{ id: 1 }]);
    const saved = (await db.query<{ last_backup_at: string }>("update public.settings set last_backup_at = '2026-12-11T13:00:00Z' where id = 1 returning last_backup_at")).rows[0];
    expect(Date.parse(saved.last_backup_at)).toBe(Date.parse("2026-12-11T13:00:00Z"));
  } finally { await db.close(); }
});
