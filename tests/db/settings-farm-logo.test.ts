import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const migration = resolve(process.cwd(), "supabase/migrations/20261212120000_settings_farm_logo.sql");

test("farm logos accept only compact JPEG data and retain the existing Settings RLS rules", async () => {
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
      create table public.settings (id integer primary key, farm_name text not null);
      insert into public.settings values (1, 'Fictional farm');
      alter table public.settings enable row level security;
      create policy owner_settings on public.settings for all to authenticated using (true) with check (true);
      create policy demo_settings on public.settings for select to anon using ((select private.demo_access_enabled()));
      create policy demo_update on public.settings for update to anon using ((select private.demo_access_enabled())) with check ((select private.demo_access_enabled()));
      grant select, update on public.settings to anon, authenticated;
      grant usage on schema private to anon, authenticated;
    `);
    const privilegesBefore = (await db.query(`select has_table_privilege('anon','public.settings','SELECT') as anon_select,
      has_table_privilege('anon','public.settings','UPDATE') as anon_update,
      has_table_privilege('authenticated','public.settings','UPDATE') as owner_update`)).rows[0];
    await db.exec(readFileSync(migration, "utf8"));
    expect((await db.query("select farm_logo_data from public.settings where id = 1")).rows).toEqual([{ farm_logo_data: null }]);
    expect((await db.query(`select has_table_privilege('anon','public.settings','SELECT') as anon_select,
      has_table_privilege('anon','public.settings','UPDATE') as anon_update,
      has_table_privilege('authenticated','public.settings','UPDATE') as owner_update`)).rows[0]).toEqual(privilegesBefore);

    const logo = "data:image/jpeg;base64,/9j/2Q==";
    await db.query("update public.settings set farm_logo_data = $1 where id = 1", [logo]);
    await db.exec("set role anon");
    expect((await db.query("select farm_logo_data from public.settings")).rows).toEqual([]);
    await db.exec("reset role; update private.demo_access set enabled = true; set role anon");
    expect((await db.query("select farm_logo_data from public.settings")).rows).toEqual([{ farm_logo_data: logo }]);
    await expect(db.query("update public.settings set farm_logo_data = $1 where id = 1", ["data:image/svg+xml;base64,PHN2Zz4="])).rejects.toThrow();
    const oversized = `data:image/jpeg;base64,${"a".repeat(400_000)}`;
    await expect(db.query("update public.settings set farm_logo_data = $1 where id = 1", [oversized])).rejects.toThrow();
    await expect(db.query("update public.settings set farm_logo_data = $1 where id = 1", ["data:image/jpeg;base64,not!base64"])).rejects.toThrow();
  } finally { await db.close(); }
});
