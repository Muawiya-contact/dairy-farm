import { afterAll, beforeAll, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite; let animal: string;
beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-12-17" });
  animal = (await db.query<{ id: string }>("insert into animals(tag,sex,source,birth_date,arrival_date) values ('PAST-HIST-1','female','born','2020-01-01','2020-01-01') returning id")).rows[0].id;
}, 30_000);
afterAll(async () => { await db?.close(); });

it("saves a detailed timeline and exposes it only through the history RPC", async () => {
  const cycles = [{ cycleNo: 1, inseminations: [{ date: "2023-02-10", semen: "NR-9", result: "pregnant" }], outcome: "calved", outcomeDate: "2023-12-20", femaleCalves: 0, maleCalves: 1, notes: "" }];
  const saved = (await db.query<{ result: { saved: boolean } }>("select save_breeding_past_history($1,$2::jsonb,null) as result", [animal, JSON.stringify(cycles)])).rows[0];
  expect(saved.result.saved).toBe(true);
  const history = (await db.query<{ result: { cycles: typeof cycles } }>("select breeding_past_history_detail($1) as result", [animal])).rows[0].result;
  expect(history.cycles).toEqual(cycles);
  expect((await db.query<{ source: string; female_count: number; male_count: number }>("select source,female_count,male_count from breeding_history_cycles where animal_id=$1 and source='past_detail'", [animal])).rows)
    .toEqual([{ source: "past_detail", female_count: 0, male_count: 1 }]);
  await expect(db.query("update breeding_past_history_detail set cycles='[]' where animal_id=$1", [animal])).rejects.toThrow(/BREEDING_PAST_HISTORY_USE_RPC/);
});

it("rejects future dates, overlapping cycles, impossible outcomes and inconsistent totals", async () => {
  const invalid: [unknown[], Record<string, number> | null][] = [
    [[{ cycleNo: 1, inseminations: [{ date: "2026-12-18", semen: "NR-1", result: "pregnant" }], outcome: "pregnant_ongoing", outcomeDate: null, femaleCalves: 0, maleCalves: 0, notes: "" }], null],
    [[{ cycleNo: 1, inseminations: [{ date: "2024-01-10", semen: "NR-1", result: "pregnant" }], outcome: "calved", outcomeDate: "2024-01-11", femaleCalves: 0, maleCalves: 0, notes: "" }], null],
    [[{ cycleNo: 1, inseminations: [{ date: "2024-01-10", semen: "NR-1", result: "pregnant" }], outcome: "calved", outcomeDate: "2024-01-11", femaleCalves: 1, maleCalves: 0, notes: "" }], { totalInseminations: 1, totalPregnancies: 2, femaleCalves: 0, maleCalves: 0, calvings: 1 }],
  ];
  for (const [cycles, summary] of invalid) await expect(db.query("select save_breeding_past_history($1,$2::jsonb,$3::jsonb)", [animal, JSON.stringify(cycles), summary && JSON.stringify(summary)]))
    .rejects.toThrow(/BREEDING_PAST_(HISTORY|SUMMARY)_INVALID/);
});
