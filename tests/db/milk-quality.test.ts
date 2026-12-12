import { afterAll, beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
const date = "2026-10-19";

beforeAll(async () => { db = await freshFarmDb({ farmDay: "2026-10-20", demoAccess: true }); }, 30_000);
afterAll(async () => { await db?.close(); });

test("saves optional quality, preserves it for old clients, and clears only explicit fields", async () => {
  const version = (await db.query<{ version: string }>(`
    select public.save_milk_entry_with_dispositions($1::date,'morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',4.25,8.5,28.5,4.0,'{}')::text version
  `, [date])).rows[0].version;
  expect((await db.query(`select fat_percent::text, snf_percent::text, lr::text, temperature_c::text from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows)
    .toEqual([{ fat_percent: "4.25", snf_percent: "8.50", lr: "28.50", temperature_c: "4.0" }]);

  // This simulates an older correction client that knows nothing about quality.
  await db.query(`select public.correct_milk_entry_with_dispositions($1::date,'morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$2::timestamptz,''::text,'old client correction'::text)`, [date, version]);
  expect((await db.query(`select fat_percent::text, snf_percent::text, lr::text, temperature_c::text from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows)
    .toEqual([{ fat_percent: "4.25", snf_percent: "8.50", lr: "28.50", temperature_c: "4.0" }]);

  const current = (await db.query<{ version: string }>(`select updated_at::text version from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows[0].version;
  await db.query(`select public.correct_milk_entry_with_dispositions($1::date,'morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$2::timestamptz,''::text,'quality clear'::text,null::numeric,null::numeric,null::numeric,null::numeric,array['lr','temperature_c']::text[])`, [date, current]);
  expect((await db.query(`select fat_percent::text, snf_percent::text, lr, temperature_c from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows)
    .toEqual([{ fat_percent: "4.25", snf_percent: "8.50", lr: null, temperature_c: null }]);
  const audit = (await db.query<{ after_fat: string }>(`select after_row->'shift'->>'fat_percent' after_fat from private.milk_entry_audit where milk_date=$1 order by changed_at desc limit 1`, [date])).rows[0];
  expect(audit.after_fat).toBe("4.25");
});

test("rejects bad bounds and precision without creating a shift", async () => {
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',0,null,null,null,'{}')`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',4.123,null,null,null,'{}')`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  expect((await db.query(`select count(*)::int count from milk_shifts where milk_date='2026-10-18'`)).rows).toEqual([{ count: 0 }]);
});

test("reports litre-weighted quality averages with measured-shift coverage", async () => {
  await db.query(`select public.save_milk_entry_with_dispositions($1::date,'evening',50,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',5,9,30,5,'{}')`, [date]);
  const row = (await db.query<{ shift_count: number; fat_coverage: number; fat_percent: string; snf_percent: string; lr: string; temperature_avg_c: string; temperature_min_c: string; temperature_max_c: string }>(`select * from public.milk_quality_summary($1::date,$1::date)`, [date])).rows[0];
  expect(row).toMatchObject({ shift_count: 2, fat_coverage: 2, fat_percent: "4.50", snf_percent: "8.67", lr: "30.00", temperature_avg_c: "5.0", temperature_min_c: "5.0", temperature_max_c: "5.0" });
});
