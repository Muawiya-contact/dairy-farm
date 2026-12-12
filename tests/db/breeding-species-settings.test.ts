import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

test("species settings seed separately and new inseminations use the selected species schedule", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12", demoAccess: true });
  try {
    const defaults = await db.query<{ species: string; dry_off_days: number; calving_days: number }>(
      "select species, dry_off_days, calving_days from public.breeding_species_settings order by species",
    );
    expect(defaults.rows).toEqual([
      { species: "buffalo", dry_off_days: 250, calving_days: 310 },
      { species: "cow", dry_off_days: 210, calving_days: 270 },
    ]);
    await db.exec(`
      insert into public.animals(tag,species,sex,category,arrival_date) values
        ('RULE-COW','cow','female','cow','2025-01-01'),
        ('RULE-BUFFALO','buffalo','female','cow','2025-01-01');
      insert into public.inseminations(animal_id,service_date,semen_type,semen_name,ultrasound_due,checkup_due,dry_off_due,calving_due,status)
      select id,date '2026-12-12','normal','Guide test',date '2027-01-16',date '2027-02-25',date '2027-07-11',date '2027-09-08','pending'
      from public.animals where tag='RULE-COW';
      insert into public.inseminations(animal_id,service_date,semen_type,semen_name,ultrasound_due,checkup_due,dry_off_due,calving_due,status)
      select id,date '2026-12-12','normal','Guide test',date '2027-01-16',date '2027-02-25',date '2027-08-19',date '2027-10-18','pending'
      from public.animals where tag='RULE-BUFFALO';
    `);
    const schedules = await db.query<{ tag: string; ultrasound_due: string; checkup_due: string; dry_off_due: string; calving_due: string }>(`
      select a.tag, i.ultrasound_due::text, i.checkup_due::text, i.dry_off_due::text, i.calving_due::text
      from public.inseminations i join public.animals a on a.id=i.animal_id order by a.tag
    `);
    expect(schedules.rows).toEqual([
      { tag: "RULE-BUFFALO", ultrasound_due: "2027-01-16", checkup_due: "2027-02-25", dry_off_due: "2027-08-19", calving_due: "2027-10-18" },
      { tag: "RULE-COW", ultrasound_due: "2027-01-16", checkup_due: "2027-02-25", dry_off_due: "2027-07-10", calving_due: "2027-09-08" },
    ]);
    await db.exec("update public.breeding_species_settings set calving_days=280 where species='cow'; update public.inseminations set notes='updated later' where animal_id=(select id from public.animals where tag='RULE-COW');");
    const oldDue = await db.query<{ calving_due: string }>("select calving_due::text from public.inseminations i join public.animals a on a.id=i.animal_id where a.tag='RULE-COW'");
    expect(oldDue.rows[0].calving_due).toBe("2027-09-08");
  } finally { await db.close(); db = undefined; }
}, 60_000);

test("species settings use owner/demo access policies", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-12" });
  try {
    await db.exec("set role anon");
    await expect(db.query("select * from public.breeding_species_settings")).rejects.toThrow();
  } finally { await db?.close(); db = undefined; }
}, 60_000);
