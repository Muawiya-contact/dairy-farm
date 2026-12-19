import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

async function addAnimal(tag: string, species = "cow", sex = "female", category = "cow") {
  const { rows } = await db!.query<{ id: string }>(
    "insert into public.animals(tag,species,sex,category,arrival_date) values($1,$2,$3,$4,'2025-01-01') returning id",
    [tag, species, sex, category],
  );
  return rows[0].id;
}

async function record(args: Record<string, unknown>) {
  const defaults = {
    p_animal_id: "00000000-0000-0000-0000-000000000000",
    p_service_date: "2026-12-12", p_service_shift: "morning", p_service_time: null, p_method: "ai",
    p_semen_type: "normal", p_semen_name: "Semen QA", p_sire_animal_id: null,
    p_technician: "Dr QA", p_service_cost: 1500, p_notes: "seed test",
    p_ultrasound_override: null, p_checkup_override: null, p_dry_off_override: null, p_calving_override: null,
    ...args,
  };
  return db!.query<{ id: string }>(`select public.insert_breeding_record(
    $1::uuid,$2::date,$3::text,$4::time,$5::text,$6::text,$7::text,$8::uuid,$9::text,$10::numeric,$11::text,
    $12::date,$13::date,$14::date,$15::date) id`, Object.values(defaults));
}

async function addSemen(species: string, name: string) {
  await db!.query("insert into public.breeding_materials(species,name) values ($1,$2)", [species, name]);
}

test("breeding entry saves species-scoped semen and computes the next attempt", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12", demoAccess: true });
  try {
    const cow = await addAnimal("ENTRY-COW");
    await addSemen("cow", "Semen QA");
    const { rows: categoryRows } = await db.query<{ id: string }>("select id from public.inventory_categories where name='Medicines & veterinary'");
    const { rows: itemRows } = await db.query<{ id: string }>("insert into public.inventory_items(name,category_id,base_unit,item_type) values('Semen QA',$1,'piece','consumable') returning id", [categoryRows[0].id]);
    await db.query(`insert into public.inventory_movements(item_id,movement_date,movement_type,quantity_delta,entered_quantity,entered_unit,stock_unit,recorded_stock_before,recorded_stock_after,request_id,request_payload)
      values($1,'2026-12-12','opening',1,1,'piece','piece',0,1,gen_random_uuid(),'{}'::jsonb)`, [itemRows[0].id]);
    await db.exec("set role anon");
    await expect(db.query("update public.inventory_items set name='Unauthorized semen edit' where id=$1", [itemRows[0].id]))
      .rejects.toThrow(/permission denied/i);
    const { rows } = await record({ p_animal_id: cow });
    await db.exec("reset role");
    expect(rows[0].id).toBeTruthy();
    const saved = await db.query<{ service_date: string; attempt_number: number; method: string; service_shift: string; service_time: string | null; ultrasound_due: string; checkup_due: string; semen_name: string }>(`
      select service_date::text, attempt_number, method, service_shift, service_time::text, ultrasound_due::text, checkup_due::text, semen_name
      from public.inseminations where id=$1::uuid
    `, [rows[0].id]);
    expect(saved.rows[0]).toMatchObject({ service_date: "2026-12-12", attempt_number: 1, method: "ai", service_shift: "morning", service_time: null, ultrasound_due: "2027-01-16", checkup_due: "2027-02-25", semen_name: "Semen QA" });
    const material = await db.query("select species,name from public.breeding_materials");
    expect(material.rows).toEqual([{ species: "cow", name: "Semen QA" }]);
    const stock = await db.query<{ quantity: string }>("select sum(quantity_delta)::text quantity from public.inventory_movements where item_id=$1", [itemRows[0].id]);
    expect(stock.rows[0].quantity).toBe("0.000000");
    const audit = await db.query<{ action: string }>("select action from public.breeding_audit where insemination_id=$1::uuid", [rows[0].id]);
    expect(audit.rows).toEqual([{ action: "breeding_record_created" }]);
    await expect(record({ p_animal_id: cow })).rejects.toThrow("BREEDING_CYCLE_ALREADY_OPEN");
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("exact time is stored and AI semen cannot cross species or use unlisted names", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12", demoAccess: true });
  try {
    const cow = await addAnimal("EXACT-TIME-COW");
    await addSemen("cow", "Cow Semen");
    await addSemen("buffalo", "Buffalo Semen");
    await expect(record({ p_animal_id: cow, p_semen_name: "Buffalo Semen" })).rejects.toThrow("BREEDING_SEMEN_SPECIES_MISMATCH");
    await expect(record({ p_animal_id: cow, p_semen_name: "Unlisted Semen" })).rejects.toThrow("BREEDING_SEMEN_SPECIES_MISMATCH");
    await expect(record({ p_animal_id: cow, p_service_shift: "exact", p_service_time: null })).rejects.toThrow("BREEDING_SHIFT_INVALID");
    const { rows } = await record({ p_animal_id: cow, p_semen_name: "Cow Semen", p_service_shift: "exact", p_service_time: "14:25",
      p_ultrasound_override: "2026-12-20", p_checkup_override: "2027-01-20", p_dry_off_override: "2027-06-01", p_calving_override: "2027-09-01" });
    const saved = await db.query<{ service_shift: string; service_time: string }>("select service_shift, service_time::text from public.inseminations where id=$1::uuid", [rows[0].id]);
    expect(saved.rows[0]).toEqual({ service_shift: "exact", service_time: "14:25:00" });
    const due = await db.query("select ultrasound_due::text,checkup_due::text,dry_off_due::text,calving_due::text,ultrasound_due_override::text,checkup_due_override::text,dry_off_due_override::text,calving_due_override::text from public.inseminations where id=$1::uuid", [rows[0].id]);
    expect(due.rows[0]).toEqual({ ultrasound_due: "2027-01-16", checkup_due: "2027-02-25", dry_off_due: "2027-07-10", calving_due: "2027-09-08", ultrasound_due_override: "2026-12-20", checkup_due_override: "2027-01-20", dry_off_due_override: "2027-06-01", calving_due_override: "2027-09-01" });
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("insufficient matching semen stock rolls back record and audit together", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12", demoAccess: true });
  try {
    const cow = await addAnimal("NO-STOCK-COW");
    await addSemen("cow", "Semen QA");
    const { rows: categoryRows } = await db.query<{ id: string }>("select id from public.inventory_categories where name='Medicines & veterinary'");
    await db.query("insert into public.inventory_items(name,category_id,base_unit,item_type) values('Semen QA',$1,'piece','consumable')", [categoryRows[0].id]);
    await expect(record({ p_animal_id: cow })).rejects.toThrow("INVENTORY_INSUFFICIENT_STOCK");
    const count = await db.query<{ records: number; audits: number }>(`select
      (select count(*)::int from public.inseminations where animal_id=$1) records,
      (select count(*)::int from public.breeding_audit where animal_id=$1) audits`, [cow]);
    expect(count.rows[0]).toEqual({ records: 0, audits: 0 });
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("natural service requires an active same-species bull and valid past-or-today date", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12", demoAccess: true });
  try {
    await addSemen("cow", "Semen QA");
    const cow = await addAnimal("NATURAL-COW");
    const buffaloBull = await addAnimal("BULL-BUFFALO", "buffalo", "male", "bull");
    await expect(record({ p_animal_id: cow, p_method: "natural", p_semen_type: "bull", p_semen_name: null, p_sire_animal_id: buffaloBull })).rejects.toThrow("BREEDING_BULL_SPECIES_MISMATCH");
    const cowBull = await addAnimal("BULL-COW", "cow", "male", "bull");
    const { rows } = await record({ p_animal_id: cow, p_method: "natural", p_semen_type: "bull", p_semen_name: null, p_sire_animal_id: cowBull });
    expect(rows[0].id).toBeTruthy();
    await expect(record({ p_animal_id: await addAnimal("FUTURE-COW"), p_service_date: "2026-12-13" })).rejects.toThrow("BREEDING_DATE_FUTURE");
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("new breeding rejects pregnancy, dry status, recent calving, malformed costs, and invalid date order", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12", demoAccess: true });
  try {
    await addSemen("cow", "Semen QA");
    const pregnant = await addAnimal("PREG-COW");
    await db.exec(`insert into public.inseminations(animal_id,service_date,status) values ('${pregnant}','2026-11-01','pregnant')`);
    await expect(record({ p_animal_id: pregnant })).rejects.toThrow("BREEDING_CYCLE_ALREADY_OPEN");
    const dry = await addAnimal("DRY-COW");
    await db.exec(`update public.animals set milking_status='dry' where id='${dry}'`);
    await expect(record({ p_animal_id: dry })).rejects.toThrow("BREEDING_ANIMAL_DRY");
    const fresh = await addAnimal("FRESH-COW");
    await db.exec(`insert into public.calvings(animal_id,calving_date,outcome) values ('${fresh}','2026-12-01','alive')`);
    await expect(record({ p_animal_id: fresh })).rejects.toThrow("BREEDING_FRESH_PERIOD_ACTIVE");
    const open = await addAnimal("BAD-INPUT-COW");
    await expect(record({ p_animal_id: open, p_service_cost: -1 })).rejects.toThrow("BREEDING_COST_INVALID");
    await expect(record({ p_animal_id: open, p_calving_override: "2027-02-01" })).rejects.toThrow("BREEDING_DUE_DATE_ORDER_INVALID");
    await expect(record({ p_animal_id: open, p_service_date: "2024-12-31" })).rejects.toThrow("BREEDING_BEFORE_ON_FARM");
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("catalog rows remain protected when public demo access is disabled", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12" });
  try {
    await db.exec("set role anon");
    await expect(db.query("select * from public.breeding_materials")).rejects.toThrow();
  } finally { await db?.close(); db = undefined; }
}, 60_000);
