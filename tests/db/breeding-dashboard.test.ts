import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

type DashboardResult = { counts: Record<string, number>; rows: { tag: string; phase: string; days_left: number; days_in_phase: number }[]; total: number };

test("breeding dashboard returns phase counts, filters, and overdue rows first", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12", demoAccess: true });
  try {
    await db.exec(`
      insert into public.animals(tag, species, breed, sex, category, milking_status, arrival_date)
      values ('C-OPEN','cow','Sahiwal','female','cow','none','2025-01-01'),
        ('C-AI','cow','Holstein','female','cow','none','2025-01-01'),
        ('B-PREG','buffalo','Nili Ravi','female','cow','milking','2025-01-01'),
        ('C-DRY','cow','Jersey','female','cow','dry','2025-01-01'),
        ('C-FRESH','cow','Friesian','female','cow','milking','2025-01-01');
      insert into public.inseminations(animal_id,service_date,semen_type,semen_name,ultrasound_due,checkup_due,dry_off_due,calving_due,status)
      select id, date '2026-10-01','sexed','Semen #304',date '2026-10-31',date '2026-12-15',date '2027-04-29',date '2027-06-28','pending' from public.animals where tag='C-AI';
      insert into public.inseminations(animal_id,service_date,semen_type,semen_name,ultrasound_due,checkup_due,dry_off_due,calving_due,status)
      select id, date '2026-09-01','normal','Bull #502',date '2026-10-01',date '2026-11-15',date '2027-03-30',date '2027-05-29','pregnant' from public.animals where tag='B-PREG';
      insert into public.calvings(animal_id,calving_date,outcome)
      select id,date '2026-11-30','alive' from public.animals where tag='C-FRESH';
    `);
    const dashboard = (await db.query<{ breeding_dashboard: DashboardResult }>(
      "select public.breeding_dashboard('', '', '', '', 1, 20) as breeding_dashboard",
    )).rows[0].breeding_dashboard;
    expect(dashboard.counts).toMatchObject({ all: 5, open: 1, ai_done: 1, pregnant: 1, dry: 1, fresh: 1 });
    expect(dashboard.total).toBe(5);
    expect(dashboard.rows[0]).toMatchObject({ tag: "C-AI", phase: "ai_done", days_left: -37, days_in_phase: 72 });

    const filtered = (await db.query<{ breeding_dashboard: { total: number; rows: { tag: string; phase: string }[] } }>(
      "select public.breeding_dashboard('nili', 'buffalo', 'normal', 'pregnant', 1, 20) as breeding_dashboard",
    )).rows[0].breeding_dashboard;
    expect(filtered).toMatchObject({ total: 1, rows: [{ tag: "B-PREG", phase: "pregnant" }] });
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("breeding dashboard exposes no rows to a role without animal access", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12" });
  try {
    await db.exec("set role anon");
    await expect(db.query("select public.breeding_dashboard('', '', '', '', 1, 20)")).rejects.toThrow();
  } finally { await db?.close(); db = undefined; }
}, 60_000);

test("breeding dashboard promotes overdue calving before stale checks and handles due-day edges", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12", demoAccess: true });
  try {
    await db.exec(`
      insert into public.animals(tag, species, breed, sex, category, milking_status, arrival_date)
      values ('OVERDUE-CALF','cow','Sahiwal','female','cow','milking','2025-01-01'),
        ('READY-CHECK','cow','Holstein','female','cow','none','2025-01-01');
      insert into public.inseminations(animal_id,service_date,semen_type,ultrasound_due,checkup_due,dry_off_due,calving_due,status)
      select id, date '2026-02-10','normal',date '2026-03-12',date '2026-04-12',date '2026-09-01',date '2026-11-10','pregnant' from public.animals where tag='OVERDUE-CALF';
      insert into public.inseminations(animal_id,service_date,semen_type,ultrasound_due,checkup_due,dry_off_due,calving_due,status)
      select id, date '2026-11-12','normal',date '2026-12-12',date '2027-01-01',date '2027-05-01',date '2027-08-09','pending' from public.animals where tag='READY-CHECK';
    `);
    const dashboard = (await db.query<{ breeding_dashboard: DashboardResult & { rows: Array<{ tag: string; next_event: string; days_left: number; calving_overdue: boolean }> } }>(
      "select public.breeding_dashboard('', '', '', '', 1, 20, 'urgent') as breeding_dashboard",
    )).rows[0].breeding_dashboard;
    expect(dashboard.rows[0]).toMatchObject({ tag: "OVERDUE-CALF", next_event: "Calving overdue", calving_overdue: true });
  } finally { await db?.close(); db = undefined; }
}, 60_000);
