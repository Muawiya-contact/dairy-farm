import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

async function animal(tag: string, species = "cow", milkingStatus = "milking") {
  const { rows } = await db!.query<{ id: string }>(
    "insert into public.animals(tag,species,sex,category,arrival_date,milking_status) values($1,$2,'female',$3,'2025-01-01',$4) returning id",
    [tag, species, species, milkingStatus],
  );
  return rows[0].id;
}

async function setStatus(args: Record<string, unknown>) {
  const values = {
    p_animal_id: "00000000-0000-0000-0000-000000000000", p_status: "open",
    p_service_date: null, p_last_calving_date: null, p_semen_detail: null,
    p_ultrasound_override: null, p_checkup_override: null, p_dry_off_override: null, p_calving_override: null,
    ...args,
  };
  return db!.query<{ id: string | null }>(`select public.set_breeding_existing_status(
    $1::uuid,$2::text,$3::date,$4::date,$5::text,$6::date,$7::date,$8::date,$9::date) id`, Object.values(values));
}

test("existing pregnant setup preserves schedule, dashboard status and alert boundaries", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const cow = await animal("EXISTING-PREGNANT");
    await setStatus({
      p_animal_id: cow, p_status: "pregnant", p_service_date: "2026-10-01", p_semen_detail: "Bull #502",
      p_ultrasound_override: "2026-11-05", p_checkup_override: "2026-12-15",
      p_dry_off_override: "2027-04-01", p_calving_override: "2027-06-28",
    });
    const record = await db.query<{ status: string; semen_detail: string; is_current: boolean; ultrasound_due: string; checkup_due: string }>(
      "select status,semen_detail,is_current,ultrasound_due::text,checkup_due::text from public.breeding_existing_status where animal_id=$1", [cow],
    );
    expect(record.rows).toEqual([{ status: "pregnant", semen_detail: "Bull #502", is_current: true, ultrasound_due: "2026-11-05", checkup_due: "2026-12-15" }]);
    const alerts = await db.query<{ alert_kind: string; due_date: string; severity: string }>(
      "select alert_kind,due_date::text,severity from public.animal_breeding_alerts('2026-12-13') where animal_id=$1", [cow],
    );
    expect(alerts.rows).toEqual([{ alert_kind: "checkup", due_date: "2026-12-15", severity: "soon" }]);
    const audit = await db.query<{ action: string; before_state: unknown; after_state: { status: string } }>("select action,before_state,after_state from public.breeding_status_audit where animal_id=$1", [cow]);
    expect(audit.rows).toMatchObject([{ action: "status_set", before_state: null, after_state: { status: "pregnant" } }]);
    const dashboard = await db.query<{ value: { phase: string; existing_status: boolean }[] }>(
      "select public.breeding_dashboard(p_search=>$1)->'rows' value", ["EXISTING-PREGNANT"],
    );
    expect(dashboard.rows[0].value[0]).toMatchObject({ phase: "pregnant", existing_status: true });
    const realRecordCount = await db.query("select count(*)::int count from public.inseminations where animal_id=$1", [cow]);
    expect(realRecordCount.rows).toEqual([{ count: 0 }]);
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("existing Fresh, Dry and Open statuses do not invent calving history or alter milk status", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const fresh = await animal("EXISTING-FRESH");
    await setStatus({ p_animal_id: fresh, p_status: "fresh", p_last_calving_date: "2026-11-20" });
    const calving = await db.query("select count(*)::int count from public.calvings where animal_id=$1", [fresh]);
    expect(calving.rows).toEqual([{ count: 0 }]);
    const freshStatus = await db.query<{ status: string; last_calving_date: string }>(
      "select status,last_calving_date::text from public.breeding_existing_status where animal_id=$1", [fresh],
    );
    expect(freshStatus.rows).toEqual([{ status: "fresh", last_calving_date: "2026-11-20" }]);
    const dry = await animal("EXISTING-DRY", "cow", "milking");
    await setStatus({ p_animal_id: dry, p_status: "dry" });
    const dryStatus = await db.query<{ status: string }>("select status from public.breeding_existing_status where animal_id=$1", [dry]);
    const state = await db.query<{ milking_status: string }>("select milking_status from public.animals where id=$1", [dry]);
    expect(dryStatus.rows).toEqual([{ status: "dry" }]);
    expect(state.rows).toEqual([{ milking_status: "milking" }]);
    const open = await animal("EXISTING-OPEN");
    await setStatus({ p_animal_id: open, p_status: "open", p_last_calving_date: "2026-10-01" });
    const openDashboard = await db.query<{ value: { phase: string }[] }>(
      "select public.breeding_dashboard(p_search=>$1)->'rows' value", ["EXISTING-OPEN"],
    );
    expect(openDashboard.rows[0].value[0].phase).toBe("open");
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("an onboarding Open animal can later receive a calculated AI schedule", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const cow = await animal("EXISTING-OPEN-TO-AI");
    await setStatus({ p_animal_id: cow, p_status: "open", p_last_calving_date: "2026-10-01" });
    await setStatus({ p_animal_id: cow, p_status: "ai_done", p_service_date: "2026-12-01", p_semen_detail: "Bull #7" });
    const schedule = await db.query<{ status: string; ultrasound_due: string; checkup_due: string }>(
      "select status,ultrasound_due::text,checkup_due::text from public.breeding_existing_status where animal_id=$1 and is_current", [cow],
    );
    expect(schedule.rows).toEqual([{ status: "ai_done", ultrasound_due: "2027-01-05", checkup_due: "2027-02-14" }]);
    await setStatus({ p_animal_id: cow, p_status: "open", p_last_calving_date: "2026-10-01" });
    expect((await db.query("select ultrasound_due,checkup_due from public.breeding_existing_status where animal_id=$1 and is_current", [cow])).rows)
      .toEqual([{ ultrasound_due: null, checkup_due: null }]);
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("existing status blocks future or inconsistent dates and an active cycle", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-13", demoAccess: true });
  try {
    const cow = await animal("EXISTING-INVALID");
    await expect(setStatus({ p_animal_id: cow, p_status: "ai_done", p_service_date: "2026-12-14" })).rejects.toThrow("BREEDING_EXISTING_DATE_INVALID");
    await expect(setStatus({ p_animal_id: cow, p_status: "fresh", p_last_calving_date: "2026-08-01" })).rejects.toThrow("BREEDING_EXISTING_FRESH_PERIOD_COMPLETE");
    await db.query("insert into public.inseminations(animal_id,service_date,status) values($1,'2026-12-01','pending')", [cow]);
    await expect(setStatus({ p_animal_id: cow, p_status: "open" })).rejects.toThrow("BREEDING_CYCLE_ALREADY_OPEN");
  } finally { await db.close(); db = undefined; }
}, 60_000);
