import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

async function createAnimal(tag: string, arrival = "2024-01-01") {
  const { rows } = await db!.query<{ id: string }>(
    "insert into public.animals(tag,species,sex,category,arrival_date,milking_status) values($1,'cow','female','cow',$2,'milking') returning id",
    [tag, arrival],
  );
  return rows[0].id;
}

test("custom reminders save, edit, complete once, and remain separate from breeding history", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const id = await createAnimal("CAL-REMINDER");
    const saved = await db.query<{ id: string }>("select public.save_breeding_reminder(null,$1::uuid,'2026-12-20','Vet follow-up') id", [id]);
    const reminderId = saved.rows[0].id;
    await db.query("select public.save_breeding_reminder($1::uuid,$2::uuid,'2026-12-22','Rebook vet')", [reminderId, id]);
    expect((await db.query("select reminder_date::text,note,done_at from public.breeding_custom_reminders where id=$1::uuid", [reminderId])).rows[0])
      .toMatchObject({ reminder_date: "2026-12-22", note: "Rebook vet", done_at: null });
    await db.query("select public.complete_breeding_reminder($1::uuid)", [reminderId]);
    await expect(db.query("select public.complete_breeding_reminder($1::uuid)", [reminderId])).rejects.toThrow("BREEDING_REMINDER_NOT_FOUND");
    expect((await db.query<{ done: boolean }>("select done_at is not null done from public.breeding_custom_reminders where id=$1::uuid", [reminderId])).rows[0].done).toBe(true);
    expect((await db.query<{ action: string }>("select action from public.breeding_reminder_audit where reminder_id=$1::uuid order by changed_at", [reminderId])).rows)
      .toEqual([{ action: "reminder_saved" }, { action: "reminder_updated" }, { action: "reminder_completed" }]);
    expect((await db.query<{ count: number }>("select count(*)::int count from public.inseminations where animal_id=$1::uuid", [id])).rows[0].count).toBe(0);
    expect((await db.query("select status from public.breeding_existing_status where animal_id=$1::uuid and is_current", [id])).rows).toHaveLength(0);
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("reminder validation blocks missing animals, inactive animals, bad dates, and blank or oversized notes", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const id = await createAnimal("CAL-EXITED");
    await db.query("select public.close_animal($1::uuid,'dead','2026-12-12','QA only',null,null)", [id]);
    await expect(db.query("select public.save_breeding_reminder(null,$1::uuid,'2026-12-20','Call vet')", [id])).rejects.toThrow("BREEDING_REMINDER_ANIMAL_INVALID");
    const active = await createAnimal("CAL-ARRIVAL", "2026-01-01");
    await expect(db.query("select public.save_breeding_reminder(null,$1::uuid,'2025-12-31','Call vet')", [active])).rejects.toThrow("BREEDING_REMINDER_ANIMAL_INVALID");
    await expect(db.query("select public.save_breeding_reminder(null,$1::uuid,'2026-12-20','   ')", [active])).rejects.toThrow("BREEDING_REMINDER_INVALID");
    await expect(db.query("select public.save_breeding_reminder(null,$1::uuid,'2026-12-20',$2)", [active, "x".repeat(241)])).rejects.toThrow("BREEDING_REMINDER_INVALID");
    expect((await db.query<{ count: number }>("select count(*)::int count from public.breeding_custom_reminders")).rows[0].count).toBe(0);
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("reschedule changes only the selected expected date and keeps it before the next event", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const id = await createAnimal("CAL-RESCHEDULE");
    await db.query("insert into public.inseminations(animal_id,service_date,status,semen_name) values($1::uuid,'2026-11-10','pending','QA bull')", [id]);
    const record = (await db.query<{ ultrasound_due: string; checkup_due: string }>("select ultrasound_due::text,checkup_due::text from public.inseminations where animal_id=$1::uuid", [id])).rows[0];
    await db.query("select public.reschedule_breeding_event($1::uuid,'ultrasound','2026-12-20')", [id]);
    expect((await db.query("select ultrasound_due::text,ultrasound_due_override::text from public.inseminations where animal_id=$1::uuid", [id])).rows[0])
      .toEqual({ ultrasound_due: record.ultrasound_due, ultrasound_due_override: "2026-12-20" });
    await expect(db.query("select public.reschedule_breeding_event($1::uuid,'ultrasound',$2::date)", [id, record.checkup_due])).rejects.toThrow("BREEDING_RESCHEDULE_ORDER_INVALID");
    await expect(db.query("select public.reschedule_breeding_event($1::uuid,'checkup','2026-11-01')", [id])).rejects.toThrow("BREEDING_RESCHEDULE_NOT_AVAILABLE");
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("demo-disabled anonymous users cannot read or mutate breeding reminders", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13" });
  try {
    const id = await createAnimal("CAL-PRIVATE");
    await db.exec("set role anon");
    await expect(db.query("select public.save_breeding_reminder(null,$1::uuid,'2026-12-20','Call vet')", [id])).rejects.toThrow();
    await expect(db.query("select id from public.breeding_custom_reminders")).rejects.toThrow();
  } finally { await db?.close(); db = undefined; }
}, 60_000);
