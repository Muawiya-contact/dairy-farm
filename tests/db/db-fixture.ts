import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

export async function createStorageFixture(db: PGlite): Promise<void> {
  await db.exec(`
    create schema storage;
    create table storage.buckets (
      id text primary key, name text not null, public boolean not null default false,
      file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (
      id uuid primary key default gen_random_uuid(), bucket_id text not null references storage.buckets(id),
      name text not null, metadata jsonb not null default '{}'::jsonb, unique (bucket_id, name)
    );
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
  `);
}

export async function freshFarmDb(options: { farmDay?: string; demo?: boolean; demoAccess?: boolean; stopAfterMigration?: string } = {}): Promise<PGlite> {
  const db = new PGlite();
  try {
    if (options.farmDay && !/^\d{4}-\d{2}-\d{2}$/.test(options.farmDay)) throw new RangeError("Use an ISO farm day");
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key, banned_until timestamptz);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to anon, authenticated;
      grant execute on function auth.uid() to anon, authenticated;
    `);
    await createStorageFixture(db);
    const dir = resolve("supabase/migrations");
    const migrationFiles = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort();
    for (const name of migrationFiles) {
      await db.exec(readFileSync(resolve(dir, name), "utf8"));
      if (options.demoAccess && name === "20261012000007_demo_settings.sql") {
        await db.exec("update private.demo_access set enabled = true where id = 1");
      }
      // The first migration creates farm_today(); later migrations seed dated
      // rows from it, so freeze the clock before those migrations run.
      if (options.farmDay && name === "20261011000001_schema.sql") {
        await db.exec(`create or replace function public.farm_today() returns date language sql stable
          as $$ select date '${options.farmDay}' $$`);
      }
      if (options.stopAfterMigration === name) break;
    }
    if (options.stopAfterMigration && !migrationFiles.includes(options.stopAfterMigration))
      throw new Error(`Unknown migration: ${options.stopAfterMigration}`);
    if (options.demo) await db.exec(readFileSync(resolve("supabase/seed/dev-demo.sql"), "utf8"));
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
