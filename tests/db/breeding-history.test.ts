import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

async function createAnimal(input: { tag: string; sex?: string; category?: string; arrival?: string; birth?: string | null; lactation?: number } ) {
  const sex = input.sex ?? "female";
  const { rows } = await db!.query<{ id: string }>(`insert into public.animals(tag,species,sex,category,arrival_date,birth_date,milking_status,lactation_no)
    values($1,'cow',$2,$3,$4,$5,$6,$7) returning id`, [input.tag, sex, input.category ?? (sex === "male" ? "bull" : "cow"), input.arrival ?? "2018-01-01", input.birth ?? "2017-01-01", sex === "male" ? "none" : "milking", input.lactation ?? 0]);
  return rows[0].id;
}
async function addPast(animalId: string, lactation: number, calvingDate: string, overrides: Record<string, unknown> = {}) {
  const values = { service: "2020-02-01", dry: "2020-10-01", sex: "female", tag: "CALF-HIST", status: "on_farm", notes: "Historical delivery", semen: "Imported bull", ...overrides };
  return db!.query<{ id: string }>(`select public.add_breeding_past_record($1::uuid,$2,$3::date,$4::date,$5,$6::date,$7,$8,$9,$10) id`,
    [animalId, lactation, values.service, values.dry, values.semen, calvingDate, values.sex, values.tag, values.status, values.notes]);
}

test("manual history saves auditably without changing current status, lactation, reminders, or breeding alerts", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const id = await createAnimal({ tag: "HISTORY-01", lactation: 3 });
    await addPast(id, 1, "2020-12-01");
    const state = (await db.query(`select milking_status,lactation_no,life_status from public.animals where id=$1::uuid`, [id])).rows[0];
    expect(state).toEqual({ milking_status: "milking", lactation_no: 3, life_status: "active" });
    expect((await db.query("select id from public.inseminations where animal_id=$1::uuid", [id])).rows).toHaveLength(0);
    expect((await db.query("select id from public.calvings where animal_id=$1::uuid", [id])).rows).toHaveLength(0);
    expect((await db.query("select id from public.breeding_custom_reminders where animal_id=$1::uuid", [id])).rows).toHaveLength(0);
    expect((await db.query("select id from public.breeding_existing_status where animal_id=$1::uuid", [id])).rows).toHaveLength(0);
    expect((await db.query("select action from public.breeding_past_record_audit where animal_id=$1::uuid", [id])).rows).toEqual([{ action: "past_record_added" }]);
    const summary = await db.query<{ value: { rows: { total_cycles: number; current_lactation: number }[] } }>("select public.breeding_history_list('HISTORY-01',null,'','recent',1,4) value");
    expect(summary.rows[0].value.rows[0]).toMatchObject({ total_cycles: 1, current_lactation: 3 });
    const full = await db.query<{ value: { animal: { tag: string }; cycles: { cycle_no: number; source: string; calves: { sex: string; tag: string }[] }[] } }>("select public.breeding_full_history($1::uuid) value", [id]);
    expect(full.rows[0].value).toMatchObject({ animal: { tag: "HISTORY-01" }, cycles: [{ cycle_no: 1, source: "past", calves: [{ sex: "female", tag: "CALF-HIST" }] }] });
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("history filters search/year/species and pagination return stable newest-first records", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const animalIds = [] as string[];
    for (let number = 1; number <= 5; number += 1) {
      const id = await createAnimal({ tag: `HIST-${number}`, lactation: number });
      animalIds.push(id);
      await addPast(id, 1, `202${number % 3 + 2}-0${number}-10`, { service: null, dry: null, semen: `Bull ${number}`, tag: `CALF-${number}` });
    }
    const tagged = await db.query<{ value: { rows: { tag: string }[]; total: number; page: number; page_size: number } }>("select public.breeding_history_list('',null,'','tag',1,2) value");
    expect(tagged.rows[0].value).toMatchObject({ total: 5, page: 1, page_size: 2 });
    expect(tagged.rows[0].value.rows.map((row) => row.tag)).toEqual(["HIST-1", "HIST-2"]);
    const availableYears = await db.query<{ years: number[] }>("select public.breeding_history_years() years");
    expect(availableYears.rows[0].years).toEqual([2024, 2023, 2022]);
    const clamped = await db.query<{ value: { rows: unknown[]; page: number; page_size: number } }>("select public.breeding_history_list('',null,'','recent',0,0) value");
    expect(clamped.rows[0].value).toMatchObject({ page: 1, page_size: 1 });
    const pageTwo = await db.query<{ value: { rows: { tag: string }[] } }>("select public.breeding_history_list('',null,'','tag',2,2) value");
    expect(pageTwo.rows[0].value.rows.map((row) => row.tag)).toEqual(["HIST-3", "HIST-4"]);
    const year = await db.query<{ value: { total: number; rows: { tag: string }[] } }>("select public.breeding_history_list('',2024,'','recent',1,4) value");
    expect(year.rows[0].value).toMatchObject({ total: 2 });
    const search = await db.query<{ value: { total: number; rows: { tag: string }[] } }>("select public.breeding_history_list('HIST-4',null,'cow','recent',1,4) value");
    expect(search.rows[0].value).toMatchObject({ total: 1, rows: [{ tag: "HIST-4" }] });
    expect(animalIds).toHaveLength(5);
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("history validation rejects invalid dates, male/calf animals, duplicate cycles, and oversized text", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const female = await createAnimal({ tag: "VALID-HIST" });
    await expect(addPast(female, 1, "2020-01-01", { service: "2020-02-01" })).rejects.toThrow("BREEDING_PAST_RECORD_INVALID");
    await expect(addPast(female, 1, "2027-01-01", { service: null, dry: null })).rejects.toThrow("BREEDING_PAST_RECORD_INVALID");
    await expect(addPast(female, 1, "2020-01-01", { service: null, dry: "2020-02-01" })).rejects.toThrow("BREEDING_PAST_RECORD_INVALID");
    await addPast(female, 1, "2020-12-01");
    await expect(addPast(female, 1, "2021-12-01")).rejects.toThrow("BREEDING_PAST_CYCLE_CONFLICT");
    await expect(addPast(female, 2, "2021-12-01", { notes: "x".repeat(1001) })).rejects.toThrow("BREEDING_PAST_RECORD_INVALID");
    const male = await createAnimal({ tag: "HISTORY-MALE", sex: "male" });
    await expect(addPast(male, 1, "2020-12-01")).rejects.toThrow("BREEDING_PAST_ANIMAL_INVALID");
    const calf = await createAnimal({ tag: "HISTORY-CALF", category: "calf" });
    await expect(addPast(calf, 1, "2020-12-01")).rejects.toThrow("BREEDING_PAST_ANIMAL_INVALID");
    const lateArrival = await createAnimal({ tag: "HISTORY-ARRIVAL", arrival: "2022-01-01", birth: "2021-01-01" });
    await expect(addPast(lateArrival, 1, "2021-12-31")).rejects.toThrow("BREEDING_PAST_RECORD_OUTSIDE_FARM_DATES");
    expect((await db.query<{ count: number }>("select count(*)::int count from public.breeding_past_records where animal_id=$1::uuid", [female])).rows[0].count).toBe(1);
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("real calvings retain lactation snapshots and appear beside manual history", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const mother = await createAnimal({ tag: "HISTORY-LIVE", lactation: 2 });
    const { rows: insemRows } = await db.query<{ id: string }>("insert into public.inseminations(animal_id,service_date,status,semen_name) values($1::uuid,'2024-01-01','pregnant','Live semen') returning id", [mother]);
    await db.query("select public.record_breeding_calving($1::uuid,$2::uuid,$3::uuid,'2024-12-01',$4::jsonb,'test calving')", ["cccccccc-cccc-4ccc-8ccc-cccccccccccc", mother, insemRows[0].id, JSON.stringify([{ sex: "male", tag: "LIVE-CALF", farm_status: "sold" }])]);
    const live = await db.query<{ lactation_no: number }>("select lactation_no from public.calvings where animal_id=$1::uuid", [mother]);
    expect(live.rows[0].lactation_no).toBe(3);
    await addPast(mother, 1, "2020-12-01", { service: null, dry: null, semen: "Older bull" });
    const history = await db.query<{ cycles: { cycle_no: number; source: string; calves: { sex: string; status: string }[] }[] }>("select public.breeding_full_history($1::uuid)->'cycles' cycles", [mother]);
    expect(history.rows[0].cycles).toEqual(expect.arrayContaining([
      expect.objectContaining({ cycle_no: 1, source: "past", calves: [{ sex: "female", tag: "CALF-HIST", status: "on_farm" }] }),
      expect.objectContaining({ cycle_no: 3, source: "recorded", calves: [{ sex: "male", tag: "LIVE-CALF", status: "sold" }] }),
    ]));
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("demo-disabled anonymous access cannot list or add past breeding history", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13" });
  try {
    const id = await createAnimal({ tag: "HISTORY-PRIVATE" });
    await db.exec("set role anon");
    await expect(db.query("select public.breeding_history_list('',null,'','recent',1,4)")).rejects.toThrow();
    await expect(db.query("select public.add_breeding_past_record($1::uuid,1,null,null,null,'2020-12-01','female',null,'sold',null)", [id])).rejects.toThrow();
  } finally { await db?.close(); db = undefined; }
}, 60_000);
