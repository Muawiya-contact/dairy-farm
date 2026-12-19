import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

async function animal(tag: string) {
  const { rows } = await db!.query<{ id: string }>("insert into public.animals(tag,species,sex,category,arrival_date,milking_status) values($1,'cow','female','cow','2024-01-01','milking') returning id", [tag]);
  return rows[0].id;
}
async function cycle(animalId: string, status: "pending" | "pregnant" = "pending") {
  const { rows } = await db!.query<{ id: string }>("insert into public.inseminations(animal_id,service_date,status,semen_name) values($1,'2026-10-01',$2,'QA Bull') returning id", [animalId, status]);
  return rows[0].id;
}
async function check(animalId: string, kind: "ultrasound" | "checkup", result: "pregnant" | "not_pregnant" | "doubtful", date = "2026-11-10", nextDate: string | null = null) {
  return db!.query<{ id: string }>("select public.record_breeding_check($1::uuid,$2,$3,$4::date,'Dr QA','test',$5::date) id", [animalId, kind, result, date, nextDate]);
}
async function calve(animalId: string, insem: string | null, request: string, offspring: unknown[]) {
  return db!.query<{ id: string }>("select public.record_breeding_calving($1::uuid,$2::uuid,$3::uuid,'2026-12-12',$4::jsonb,'normal delivery') id", [request, animalId, insem, JSON.stringify(offspring)]);
}

test("ultrasound, doubtful follow-up, positive result and checkup advance the next event in order", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const id = await animal("ACTION-COW");
    await cycle(id);
    await expect(check(id, "ultrasound", "doubtful")).rejects.toThrow("BREEDING_DOUBTFUL_FOLLOWUP_REQUIRED");
    await check(id, "ultrasound", "doubtful", "2026-11-10", "2026-11-24");
    const due = await db.query("select status,coalesce(ultrasound_due_override,ultrasound_due)::text due from public.inseminations where animal_id=$1::uuid", [id]);
    expect(due.rows[0]).toEqual({ status: "pending", due: "2026-11-24" });
    await check(id, "ultrasound", "pregnant", "2026-11-24");
    await expect(check(id, "ultrasound", "not_pregnant", "2026-11-25")).rejects.toThrow("BREEDING_CHECK_NOT_AVAILABLE");
    let dashboard = await db.query<{ data: { rows: { phase: string; next_event: string }[] } }>("select public.breeding_dashboard() data");
    expect(dashboard.rows[0].data.rows.find((row) => row.phase === "pregnant")?.next_event).toBe("Checkup");
    await check(id, "checkup", "pregnant", "2026-12-01");
    dashboard = await db.query("select public.breeding_dashboard() data");
    expect(dashboard.rows[0].data.rows.find((row) => row.phase === "pregnant")?.next_event).toBe("Dry-off check");
    const log = await db.query("select kind,result from public.breeding_pregnancy_checks where animal_id=$1::uuid order by created_at", [id]);
    expect(log.rows).toEqual([{ kind: "ultrasound", result: "doubtful" }, { kind: "ultrasound", result: "pregnant" }, { kind: "checkup", result: "pregnant" }]);
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("not-pregnant closes the real cycle without creating pregnancy or calving", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const id = await animal("EMPTY-COW");
    await cycle(id);
    await check(id, "ultrasound", "not_pregnant");
    const state = await db.query("select status,ultrasound_result result from public.inseminations where animal_id=$1::uuid", [id]);
    expect(state.rows[0]).toEqual({ status: "empty", result: "empty" });
    const counts = await db.query("select (select count(*)::int from public.calvings where animal_id=$1::uuid) calvings,(select count(*)::int from public.breeding_pregnancy_checks where animal_id=$1::uuid) checks", [id]);
    expect(counts.rows[0]).toEqual({ calvings: 0, checks: 1 });
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("checkup is required before dry-off, which changes milk status and dashboard phase", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const id = await animal("DRY-COW");
    await cycle(id, "pregnant");
    await expect(db.query("select public.record_breeding_dry_off($1::uuid,'2026-12-12','')", [id])).rejects.toThrow("BREEDING_DRY_OFF_NOT_AVAILABLE");
    await check(id, "checkup", "pregnant", "2026-12-01");
    await db.query("select public.record_breeding_dry_off($1::uuid,'2026-12-12','dry test')", [id]);
    const { rows } = await db.query<{ milk: string; phase: string; next: string; date: string }>(`select a.milking_status milk,d.value->'rows'->0->>'phase' phase,d.value->'rows'->0->>'next_event' next,i.dry_off_date::text date
      from public.animals a join public.inseminations i on i.animal_id=a.id cross join lateral (select public.breeding_dashboard() value) d where a.id=$1::uuid`, [id]);
    expect(rows[0]).toEqual({ milk: "dry", phase: "dry", next: "Expected calving", date: "2026-12-12" });
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("calving creates only on-farm calves, increments lactation once, and idempotent retry returns same event", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const mother = await animal("CALVE-COW");
    const insem = await cycle(mother, "pregnant");
    const request = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const offspring = [{ sex: "female", tag: "CALF-QA-1", farm_status: "on_farm" }, { sex: "male", tag: "CALF-QA-SOLD", farm_status: "sold" }];
    const first = await calve(mother, insem, request, offspring);
    const retry = await calve(mother, insem, request, offspring);
    expect(retry.rows[0].id).toBe(first.rows[0].id);
    await expect(calve(mother, insem, request, [{ ...offspring[0], tag: "CHANGED" }, offspring[1]])).rejects.toThrow("CALVING_REQUEST_CHANGED");
    const { rows } = await db.query<{ milk: string; lactation: number; status: string; calves: number; linked: number; sold: number }>(`select a.milking_status milk,a.lactation_no lactation,i.status,
      (select count(*)::int from public.calving_offspring where calving_id=$2::uuid) calves,
      (select count(*)::int from public.calving_offspring where calving_id=$2::uuid and animal_id is not null) linked,
      (select count(*)::int from public.calving_offspring where calving_id=$2::uuid and farm_status='sold') sold
      from public.animals a join public.inseminations i on i.animal_id=a.id where a.id=$1::uuid`, [mother, first.rows[0].id]);
    expect(rows[0]).toEqual({ milk: "milking", lactation: 1, status: "calved", calves: 2, linked: 1, sold: 1 });
    expect((await db.query("select id from public.animals where tag='CALF-QA-SOLD'")).rows).toHaveLength(0);
    expect((await db.query("select mother_id,source from public.animals where tag='CALF-QA-1'")).rows[0]).toEqual({ mother_id: mother, source: "born" });
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("onboarding pregnancy can be checked, dried off and calved without fabricated insemination rows", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const mother = await animal("EXISTING-COW");
    await db.query("select public.set_breeding_existing_status($1::uuid,'pregnant','2026-10-01',null,'Prior bull',null,null,null,null)", [mother]);
    await check(mother, "checkup", "pregnant", "2026-12-01");
    await db.query("select public.record_breeding_dry_off($1::uuid,'2026-12-12',null)", [mother]);
    const saved = await calve(mother, null, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", [{ sex: "male", tag: "", farm_status: "on_farm" }]);
    const { rows } = await db.query<{ status: string; service_date: string | null; calving_date: string; lactation: number; inseminations: number }>(`select e.status,e.service_date::text,c.calving_date::text,a.lactation_no lactation,
      (select count(*)::int from public.inseminations where animal_id=a.id) inseminations
      from public.breeding_existing_status e join public.animals a on a.id=e.animal_id join public.calvings c on c.id=$2::uuid where e.animal_id=$1::uuid and e.is_current`, [mother, saved.rows[0].id]);
    expect(rows[0]).toEqual({ status: "fresh", service_date: null, calving_date: "2026-12-12", lactation: 1, inseminations: 0 });
  } finally { await db.close(); db = undefined; }
}, 60_000);
