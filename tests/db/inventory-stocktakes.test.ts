import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { freshFarmDb } from "./db-fixture";
import type { PGlite } from "@electric-sql/pglite";

let db: PGlite;
let categoryId: string;
const owner = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-12-17" });
  await db.exec(`insert into auth.users(id) values ('${owner}');
    insert into private.app_owner(user_id) values ('${owner}');
    set role authenticated; set request.jwt.claim.sub = '${owner}';`);
  categoryId = (await db.query<{ id: string }>(
    "select id from inventory_categories where name='Animal feed & fodder'",
  )).rows[0].id;
}, 30_000);

afterAll(async () => { await db?.close(); });

async function createItem(name: string, opening = 10) {
  return (await db.query<{ id: string }>(
    `select create_inventory_item_once($1,$2,$3,'kg','consumable',0,$4,'kg','2026-12-17') as id`,
    [randomUUID(), name, categoryId, opening],
  )).rows[0].id;
}

async function startTake() {
  return (await db.query<{ id: string }>(
    "select create_inventory_stocktake($1,'2026-12-17') as id", [randomUUID()],
  )).rows[0].id;
}

async function lineFor(stocktakeId: string, itemId: string) {
  return (await db.query<{ line_id: string; expected_quantity: string }>(
    "select line_id,expected_quantity from inventory_stocktake_lines($1,null,50,0) where item_id=$2",
    [stocktakeId, itemId],
  )).rows[0];
}

async function saveCount(stocktakeId: string, lineId: string, quantity: number | null, reason = "") {
  return db.query(
    "select save_inventory_stocktake_counts($1,$2::jsonb)",
    [stocktakeId, JSON.stringify([{ line_id: lineId, counted_quantity: quantity, reason }])],
  );
}

async function saveAllOtherLines(stocktakeId: string, exceptLineId: string) {
  const rows = await db.query<{ line_id: string; expected_quantity: string }>(
    "select line_id,expected_quantity from inventory_stocktake_lines($1,null,500,0)", [stocktakeId],
  );
  const counts = rows.rows.filter((row) => row.line_id !== exceptLineId).map((row) => ({
    line_id: row.line_id, counted_quantity: Number(row.expected_quantity), reason: "",
  }));
  for (let offset = 0; offset < counts.length; offset += 50) {
    await db.query("select save_inventory_stocktake_counts($1,$2::jsonb)", [
      stocktakeId, JSON.stringify(counts.slice(offset, offset + 50)),
    ]);
  }
}

describe("physical inventory stock-take", () => {
  it("snapshots ledger quantity and finalizes an exact count without a financial entry", async () => {
    const itemId = await createItem(`Exact count ${randomUUID()}`, 12.5);
    const takeId = await startTake();
    const line = await lineFor(takeId, itemId);
    expect(Number(line.expected_quantity)).toBe(12.5);

    const expensesBefore = Number((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count);
    await saveCount(takeId, line.line_id, 12.5);
    const requestId = randomUUID();
    const result = (await db.query<{ result: { adjustment_count: number; money_effect: boolean } }>(
      "select finalize_inventory_stocktake($1,$2) result", [takeId, requestId],
    )).rows[0].result;
    expect(result).toMatchObject({ adjustment_count: 0, money_effect: false });
    expect((await db.query("select finalize_inventory_stocktake($1,$2)", [takeId, requestId])).rows).toHaveLength(1);
    await expect(db.query("select finalize_inventory_stocktake($1,$2)", [takeId, randomUUID()]))
      .rejects.toThrow(/INVENTORY_STOCKTAKE_ALREADY_FINALIZED/);
    expect(Number((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count)).toBe(expensesBefore);
    expect(Number((await db.query<{ current_stock: string }>(
      "select current_stock from inventory_stock_on('2026-12-17') where item_id=$1", [itemId],
    )).rows[0].current_stock)).toBe(12.5);
  });

  it("requires every count and a reason for variance, then records only an audited stock adjustment", async () => {
    const itemId = await createItem(`Variance count ${randomUUID()}`, 10);
    const takeId = await startTake();
    const line = await lineFor(takeId, itemId);
    const expensesBefore = Number((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count);

    await saveAllOtherLines(takeId, line.line_id);
    await expect(db.query("select finalize_inventory_stocktake($1,$2)", [takeId, randomUUID()]))
      .rejects.toThrow(/INVENTORY_STOCKTAKE_COUNTS_MISSING/);
    await saveCount(takeId, line.line_id, 8);
    await expect(db.query("select finalize_inventory_stocktake($1,$2)", [takeId, randomUUID()]))
      .rejects.toThrow(/INVENTORY_STOCKTAKE_REASON_REQUIRED/);
    await saveCount(takeId, line.line_id, 8, "Spillage");
    const result = (await db.query<{ result: { adjustment_count: number; variance_count: number; money_effect: boolean } }>(
      "select finalize_inventory_stocktake($1,$2) result", [takeId, randomUUID()],
    )).rows[0].result;
    expect(result).toMatchObject({ adjustment_count: 1, variance_count: 1, money_effect: false });
    expect(Number((await db.query<{ current_stock: string }>(
      "select current_stock from inventory_stock_on('2026-12-17') where item_id=$1", [itemId],
    )).rows[0].current_stock)).toBe(8);
    expect((await db.query<{ count: number }>(
      "select count(*)::int count from inventory_movements where item_id=$1 and movement_type='adjustment' and reason='Spillage'",
      [itemId],
    )).rows[0].count).toBe(1);
    expect(Number((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count)).toBe(expensesBefore);
  });

  it("rejects stale snapshots after a movement or a new active item", async () => {
    const itemId = await createItem(`Stale movement ${randomUUID()}`, 10);
    const takeId = await startTake();
    const line = await lineFor(takeId, itemId);
    await saveCount(takeId, line.line_id, 10);
    await db.query(
      `select record_inventory_adjustment($1,$2,1,'kg',1::smallint,'2026-12-17','adjustment','QA movement',null,null,null,null)`,
      [randomUUID(), itemId],
    );
    await expect(db.query("select finalize_inventory_stocktake($1,$2)", [takeId, randomUUID()]))
      .rejects.toThrow(/INVENTORY_STOCKTAKE_STALE/);
    await db.query("select cancel_inventory_stocktake($1)", [takeId]);

    const secondTake = await startTake();
    await createItem(`Added during count ${randomUUID()}`, 0);
    await expect(db.query("select finalize_inventory_stocktake($1,$2)", [secondTake, randomUUID()]))
      .rejects.toThrow(/INVENTORY_STOCKTAKE_STALE/);
    await db.query("select cancel_inventory_stocktake($1)", [secondTake]);
  });

  it("validates counts in the database and keeps stocktake data owner-only", async () => {
    const itemId = await createItem(`Validation count ${randomUUID()}`, 10);
    const takeId = await startTake();
    const line = await lineFor(takeId, itemId);
    await expect(saveCount(takeId, line.line_id, -1)).rejects.toThrow(/INVENTORY_STOCKTAKE_COUNTS_INVALID/);
    await expect(saveCount(takeId, line.line_id, 0.0000001)).rejects.toThrow(/INVENTORY_STOCKTAKE_COUNTS_INVALID/);

    const stranger = "22222222-2222-4222-8222-222222222222";
    await db.exec(`reset role; insert into auth.users(id) values ('${stranger}');
      set role authenticated; set request.jwt.claim.sub='${stranger}';`);
    expect(Number((await db.query<{ count: number }>("select count(*)::int count from inventory_stocktakes")).rows[0].count)).toBe(0);
    await expect(db.query("select inventory_stocktakes_page(20,0)")).rejects.toThrow(/INVENTORY_NOT_ALLOWED/);
    await db.exec(`reset role; set request.jwt.claim.sub='${owner}'; set role authenticated;`);
    await db.query("select cancel_inventory_stocktake($1)", [takeId]);
  });
});
