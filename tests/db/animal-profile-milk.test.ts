import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createStorageFixture } from "./db-fixture";

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
  `);
  await createStorageFixture(db);
  for (const name of readdirSync(resolve("supabase/migrations")).filter((file) => file.endsWith(".sql")).sort())
    await db.exec(readFileSync(resolve("supabase/migrations", name), "utf8"));
  await db.exec(readFileSync(resolve("supabase/seed/dev-demo.sql"), "utf8"));
  await db.exec("update private.demo_access set enabled=true where id=1");
}, 30_000);

afterAll(async () => { await db?.close(); });

it("saves per-animal profile milk in shared records and audits create, edit and delete", async () => {
  const animal = (await db.query<{ id: string }>(
    "insert into public.animals(tag,arrival_date,sex,milking_status) values ('PROFILE-MILK-QA',farm_today()-10,'female','milking') returning id",
  )).rows[0].id;
  const date = (await db.query<{ today: string }>("select farm_today() as today")).rows[0].today;

  const created = (await db.query<{ result: { duplicate: boolean; record_id: string } }>(
    "select public.animal_profile_save_milk($1,$2::date,'morning',8.5,'QA note',null,false) as result", [animal,date],
  )).rows[0].result;
  expect(created.duplicate).toBe(false);
  expect(created.record_id).toMatch(/^[0-9a-f-]{36}$/i);
  const first = (await db.query<{ notes: string; created_at: string; litres: string }>(
    "select notes,created_at::text,litres::text from public.animal_milk where id=$1", [created.record_id],
  )).rows[0];
  expect(first).toMatchObject({ notes: "QA note", litres: "8.50" });
  expect(first.created_at).not.toBe("");

  // Profile entries intentionally support 61–100 L after the high-volume
  // confirmation. The shared animal_milk table must accept those values too.
  const highVolume = (await db.query<{ result: { record_id: string } }>(
    "select public.animal_profile_save_milk($1,$2::date,'evening',75,null,null,false) as result", [animal,date],
  )).rows[0].result;
  expect((await db.query<{ litres: string }>("select litres::text from public.animal_milk where id=$1",[highVolume.record_id])).rows[0].litres).toBe("75.00");
  await db.query("select public.animal_profile_delete_milk($1)",[highVolume.record_id]);
  expect((await db.query<{ total: string }>(
    "select total_litres::text as total from public.milk_shifts where milk_date=$1 and shift='morning'",[date],
  )).rows[0].total).toBe("8.50");

  const duplicate = (await db.query<{ result: { duplicate: boolean; old_litres: string } }>(
    "select public.animal_profile_save_milk($1,$2::date,'morning',9,'Updated note',null,false) as result",[animal,date],
  )).rows[0].result;
  expect(duplicate).toMatchObject({ duplicate: true, old_litres: 8.5 });
  await db.query("select public.animal_profile_save_milk($1,$2::date,'morning',9,'Updated note',null,true)",[animal,date]);
  expect((await db.query<{ litres: string; notes: string }>("select litres::text,notes from public.animal_milk where id=$1",[created.record_id])).rows[0])
    .toEqual({ litres: "9.00", notes: "Updated note" });

  await db.query("select public.animal_profile_delete_milk($1)",[created.record_id]);
  expect((await db.query<{ count: number }>("select count(*)::int as count from private.animal_milk_audit where animal_id=$1",[animal])).rows[0].count).toBe(5);
  expect((await db.query<{ count: number }>("select count(*)::int as count from public.animal_milk where animal_id=$1",[animal])).rows[0].count).toBe(0);
});

it("rejects future dates and invalid litre precision, and makes bulk updates atomic", async () => {
  const animal = (await db.query<{ id: string }>(
    "insert into public.animals(tag,arrival_date,sex,milking_status) values ('PROFILE-BULK-QA',farm_today()-10,'female','milking') returning id",
  )).rows[0].id;
  const date = (await db.query<{ today: string }>("select farm_today() as today")).rows[0].today;
  await expect(db.query("select public.animal_profile_save_milk($1,$2::date,'morning',1.11,null,null,false)",[animal,date])).rejects.toThrow(/ANIMAL_MILK_INVALID/);
  await expect(db.query("select public.animal_profile_save_milk($1,$2::date,'morning',100.1,null,null,false)",[animal,date])).rejects.toThrow(/ANIMAL_MILK_INVALID/);
  await expect(db.query("select public.animal_profile_save_milk($1,($2::date+1),'morning',1,null,null,false)",[animal,date])).rejects.toThrow(/ANIMAL_MILK_INVALID/);

  const failedBatch = [
    { milk_date: date, milk_shift: "morning", litres: 7.5, notes: "" },
    { milk_date: date, milk_shift: "evening", litres: 101, notes: "" },
  ];
  await expect(db.query("select public.animal_profile_save_milk_bulk($1,$2::jsonb,false)",[animal,JSON.stringify(failedBatch)])).rejects.toThrow(/ANIMAL_MILK_INVALID/);
  expect((await db.query<{ count: number }>("select count(*)::int as count from public.animal_milk where animal_id=$1",[animal])).rows[0].count).toBe(0);

  const entries = [
    { milk_date: date, milk_shift: "morning", litres: 7.5, notes: "" },
    { milk_date: date, milk_shift: "evening", litres: 6.5, notes: "" },
  ];
  const result = (await db.query<{ result: { saved: number; updated: number } }>(
    "select public.animal_profile_save_milk_bulk($1,$2::jsonb,false) as result",[animal,JSON.stringify(entries)],
  )).rows[0].result;
  expect(result).toEqual({ confirm_updates: false, saved: 2, updated: 0 });

  const changed = entries.map((entry) => ({ ...entry, litres: 8 }));
  const conflict = (await db.query<{ result: { confirm_updates: boolean; conflicts: unknown[] } }>(
    "select public.animal_profile_save_milk_bulk($1,$2::jsonb,false) as result",[animal,JSON.stringify(changed)],
  )).rows[0].result;
  expect(conflict.confirm_updates).toBe(true);
  expect(conflict.conflicts).toHaveLength(2);
  expect((await db.query<{ count: number }>("select count(*)::int as count from public.animal_milk where animal_id=$1",[animal])).rows[0].count).toBe(2);

  const updated = (await db.query<{ result: { saved: number; updated: number } }>(
    "select public.animal_profile_save_milk_bulk($1,$2::jsonb,true) as result",[animal,JSON.stringify(changed)],
  )).rows[0].result;
  expect(updated).toEqual({ confirm_updates: false, saved: 0, updated: 2 });
});

it("rejects profile milk writes when the caller is neither the owner nor in demo mode", async () => {
  const animal = (await db.query<{ id: string }>("select id from public.animals limit 1")).rows[0].id;
  const date = (await db.query<{ today: string }>("select farm_today() as today")).rows[0].today;
  await db.exec("update private.demo_access set enabled=false where id=1");
  await expect(db.query("select public.animal_profile_save_milk($1,$2::date,'morning',5,null,null,false)",[animal,date])).rejects.toThrow(/ANIMAL_MILK_NOT_ALLOWED/);
  await db.exec("update private.demo_access set enabled=true where id=1");
});

it("does not mix animal-level entries into a whole-shift total", async () => {
  const animal = (await db.query<{ id: string }>("insert into public.animals(tag,arrival_date,sex,milking_status) values ('PROFILE-TOTAL-MODE-QA',farm_today()-9001,'female','milking') returning id")).rows[0].id;
  const date = (await db.query<{ day: string }>("select (farm_today() - 9000)::text as day")).rows[0].day;
  await db.query("insert into public.milk_shifts(milk_date,shift,total_litres,mode) values ($1,'morning',25,'total')",[date]);
  await expect(db.query("select public.animal_profile_save_milk($1,$2::date,'morning',7,null,null,false)",[animal,date])).rejects.toThrow(/ANIMAL_MILK_SHIFT_TOTAL_MODE/);
  expect((await db.query<{ total: string }>("select total_litres::text as total from public.milk_shifts where milk_date=$1 and shift='morning'",[date])).rows[0].total).toBe("25.00");
});

it("honors shared Super-worker milk create, edit and delete permissions", async () => {
  const ownerId = "90000000-0000-4000-8000-000000000001";
  const workerId = "90000000-0000-4000-8000-000000000002";
  const animalId = (await db.query<{ id: string }>("insert into public.animals(tag,arrival_date,sex,milking_status) values ('PROFILE-WORKER-MILK-QA',farm_today()-10,'female','milking') returning id")).rows[0].id;
  const date = (await db.query<{ today: string }>("select farm_today() as today")).rows[0].today;
  const staffId = (await db.query<{ id: string }>("insert into public.staff(name,role,phone) values ('Milk permission QA','Worker','03000000001') returning id")).rows[0].id;
  await db.query("insert into auth.users(id) values ($1),($2)",[ownerId,workerId]);
  await db.query("insert into private.app_owner(user_id) values ($1)",[ownerId]);
  await db.query("insert into private.team_members(admin_id,auth_user_id,staff_id,name,phone,internal_email,pin_hash) values ($1,$2,$3,'Milk permission QA','+923000000001','milk-permission-qa@example.test','12345678901234567890')",[ownerId,workerId,staffId]);
  await db.exec("update private.super_worker_access set permissions=jsonb_set(jsonb_set(permissions,'{milk.create}','true'::jsonb),'{milk.edit}','false'::jsonb) where id=1");
  await db.exec("update private.demo_access set enabled=false where id=1");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[workerId]);
  const created = (await db.query<{ result: { record_id: string } }>("select public.animal_profile_save_milk($1,$2::date,'morning',7,null,null,false) as result",[animalId,date])).rows[0].result;
  await expect(db.query("select public.animal_profile_save_milk($1,$2::date,'morning',8,null,$3,false)",[animalId,date,created.record_id])).rejects.toThrow(/ANIMAL_MILK_NOT_ALLOWED/);
  await expect(db.query("select public.animal_profile_delete_milk($1)",[created.record_id])).rejects.toThrow(/ANIMAL_MILK_NOT_ALLOWED/);
  await db.exec("update private.super_worker_access set permissions=jsonb_set(jsonb_set(permissions,'{milk.create}','false'::jsonb),'{milk.edit}','true'::jsonb) where id=1");
  const editOnlyBatch = [{ milk_date: date, milk_shift: "morning", litres: 8, notes: "edit-only" }];
  const editConflict = (await db.query<{ result: { confirm_updates: boolean; conflicts: unknown[] } }>("select public.animal_profile_save_milk_bulk($1,$2::jsonb,false) as result",[animalId,JSON.stringify(editOnlyBatch)])).rows[0].result;
  expect(editConflict).toMatchObject({ confirm_updates: true });
  const edited = (await db.query<{ result: { saved: number; updated: number } }>("select public.animal_profile_save_milk_bulk($1,$2::jsonb,true) as result",[animalId,JSON.stringify(editOnlyBatch)])).rows[0].result;
  expect(edited).toEqual({ confirm_updates: false, saved: 0, updated: 1 });
  await expect(db.query("select public.animal_profile_save_milk($1,($2::date-1),'morning',8,null,null,false)",[animalId,date])).rejects.toThrow(/ANIMAL_MILK_NOT_ALLOWED/);
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await db.exec("update private.demo_access set enabled=true where id=1");
});
