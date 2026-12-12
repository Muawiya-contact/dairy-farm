import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStorageFixture } from "./db-fixture";

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create schema auth; create table auth.users (id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;");
  await createStorageFixture(db);
  for (const file of readdirSync(resolve("supabase/migrations")).filter((name) => name.endsWith(".sql")).sort()) await db.exec(readFileSync(resolve("supabase/migrations", file), "utf8"));
  await db.exec("create or replace function public.farm_today() returns date language sql stable as $$ select date '2026-12-31' $$;");
}, 30_000);
afterAll(async () => { await db?.close(); });

describe("worker active-date salary", () => {
  it("pro-rates joining and retirement months and has zero due after retirement", async () => {
    const id = (await db.query<{ id: string }>("insert into staff(name, monthly_salary, joined_on, active, retired_on) values ('Retirement test', 35000, '2026-12-20', false, '2026-12-31') returning id")).rows[0].id;
    expect((await db.query("select worker_salary_due_for_month($1, '2026-12-01') as due", [id])).rows).toEqual([{ due: "13548" }]);
    expect((await db.query("select worker_salary_due_for_month($1, '2027-01-01') as due", [id])).rows).toEqual([{ due: "0" }]);
  });
});
