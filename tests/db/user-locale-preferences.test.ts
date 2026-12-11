import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const migration = resolve(process.cwd(), "supabase/migrations/20261211000001_user_locale_preferences.sql");
const firstUser = "11111111-1111-4111-8111-111111111111";
const secondUser = "22222222-2222-4222-8222-222222222222";

test("a user may only read and change their own language preference", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function private.guard_subscription_write() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then return old; end if;
        return new;
      end
      $$;
      insert into auth.users (id) values ('${firstUser}'), ('${secondUser}');
    `);
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec("set role anon");
    await expect(db.query("select locale from public.user_locale_preferences")).rejects.toThrow();
    await expect(db.exec(`insert into public.user_locale_preferences (user_id, locale) values ('${firstUser}', 'english')`)).rejects.toThrow();
    await db.exec("reset role");
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${firstUser}'`);
    await db.exec(`insert into public.user_locale_preferences (user_id, locale) values ('${firstUser}', 'english')`);
    expect((await db.query("select locale from public.user_locale_preferences")).rows).toEqual([{ locale: "english" }]);

    await db.exec(`set request.jwt.claim.sub = '${secondUser}'`);
    expect((await db.query("select locale from public.user_locale_preferences")).rows).toEqual([]);
    const foreignUpdate = await db.query(`update public.user_locale_preferences set locale = 'roman-urdu' where user_id = '${firstUser}' returning locale`);
    expect(foreignUpdate.rows).toEqual([]);
    await expect(db.exec(`insert into public.user_locale_preferences (user_id, locale) values ('${firstUser}', 'roman-urdu')`)).rejects.toThrow();
    await db.exec(`insert into public.user_locale_preferences (user_id, locale) values ('${secondUser}', 'roman-urdu')`);

    await expect(db.exec(`insert into public.user_locale_preferences (user_id, locale) values ('${secondUser}', 'unsupported')`)).rejects.toThrow();
  } finally {
    await db.close();
  }
});
