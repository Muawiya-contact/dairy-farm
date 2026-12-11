import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-12-11" });
}, 60_000);
afterAll(async () => { await db?.close(); });

const list = "select animal_workspace($1,'tag','',$2,'',array[]::text[],null,null,$3,$4) as result";
type Result = {
  result: { rows: { tag: string; weight: number; change: number }[]; total: number; herdSize: number; statuses: Record<string, number> };
};

describe("Animal workspace", () => {
  it("saves initial weight atomically and rejects duplicate tags regardless of case", async () => {
    const create = "select create_herd_animal($1,'female','cow','dry','2021-12-01',$2)";
    await db.query(create, [" Test-101 ", 250.25]);
    await expect(db.query(create, ["test-101", 260])).rejects.toThrow(/HERD_DUPLICATE_TAG/);
    await expect(db.query(create, ["Test-102", 19])).rejects.toThrow(/HERD_WEIGHT_RANGE/);
    const { rows: [{ result }] } = await db.query<Result>(list, ["test-", "", 1, true]);
    expect(result.rows).toMatchObject([{ tag: "Test-101", weight: 250.25 }]);
  });

  it("paginates a large herd while counts stay independent of the filter", async () => {
    await db.exec(`
      insert into animals(tag,species,sex,category,herd_status,source,arrival_date)
      select 'SCALE-' || lpad(n::text, 5, '0'), 'cow', 'female', 'cow', 'dry', 'other', farm_today()
      from generate_series(1, 5000) n
    `);
    const { rows: [{ result }] } = await db.query<Result>(list, ["scale-", "dry", 2, false]);
    expect(result.total).toBe(5000);
    expect(result.herdSize).toBeGreaterThanOrEqual(5000);
    expect(result.statuses.dry).toBeGreaterThanOrEqual(5000);
    expect(result.rows).toHaveLength(12);
    expect(result.rows[0].tag).toBe("SCALE-00013");
  });

  it("denies anonymous access outside the demo", async () => {
    await db.exec("set role anon");
    try {
      await expect(db.query(list, ["", "", 1, false])).rejects.toThrow(/permission|denied/i);
    } finally {
      await db.exec("reset role");
    }
  });
  it("seeds all 68 demo animals once, with the requested status and species totals", async () => {
    const sql = readFileSync("supabase/seed/animal-workspace-demo.sql", "utf8");
    const first = await db.query(sql);
    expect(first.affectedRows).toBeGreaterThan(250);
    expect((await db.query(sql)).affectedRows).toBe(0);
    const { rows: [counts] } = await db.query(`
      select count(*)::int as total, count(*) filter (where species = 'cow')::int as cows,
             count(*) filter (where species = 'buffalo')::int as buffaloes
      from animals where is_demo
    `);
    expect(counts).toEqual({ total: 68, cows: 34, buffaloes: 34 });
    const { rows: [statuses] } = await db.query<{ totals: Record<string, number> }>(`
      select jsonb_object_agg(herd_status, total) as totals
      from (select herd_status, count(*) as total from animals where is_demo group by herd_status) counts
    `);
    expect(statuses.totals).toEqual({ breeder: 2, pregnant: 3, dry: 32, milking: 11, pre_milk: 3, calf: 16, other: 1 });
  });
});
