import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { freshFarmDb } from "./db-fixture";
import type { PGlite } from "@electric-sql/pglite";

let db: PGlite;
let categoryId: string;
let accountId: string;
let expenseCategoryId: string;
const owner = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-11-25", demo: true });
  await db.exec(`insert into auth.users(id) values ('${owner}');
    insert into private.app_owner(user_id) values ('${owner}');
    set role authenticated; set request.jwt.claim.sub = '${owner}';`);
  categoryId = (await db.query<{ id: string }>("select id from inventory_categories where name='Animal feed & fodder'")).rows[0].id;
  accountId = (await db.query<{ id: string }>("select id from accounts where active and is_farm_cash limit 1")).rows[0].id;
  expenseCategoryId = (await db.query<{ id: string }>("select id from expense_categories where active and is_farm_cost and not is_salary limit 1")).rows[0].id;
}, 30_000);

afterAll(async () => { await db?.close(); });

async function createItem(name: string, opening = 0, minimum = 0) {
  return (await db.query<{ id: string }>(
    "select create_inventory_item_once($1,$2,$3,'kg','consumable',$4,$5,'kg','2026-11-20') id",
    [randomUUID(), name, categoryId, minimum, opening],
  )).rows[0].id;
}

async function purchase(itemId: string, quantity: number, batch: string, expiry: string | null, date = "2026-11-20") {
  return (await db.query<{ id: string }>(
    "select record_inventory_purchase($1,$2,$3,'kg',2,$4*2,$5,$6,$7,'QA supplier',null,null,$8,$9) id",
    [randomUUID(), itemId, quantity, quantity, date, accountId, expenseCategoryId, batch, expiry],
  )).rows[0].id;
}

describe("inventory lot ledger", () => {
  it("allows legacy batch relabeling only when the shared inventory edit rule permits it", async () => {
    const assistant = "22222222-2222-4222-8222-222222222222";
    const itemId = await createItem("Assistant lot permission QA", 5);
    await db.exec(`reset role;
      insert into auth.users(id) values ('${assistant}');
      insert into staff(id,name,phone,role,monthly_salary,joined_on)
        values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Ali','03001234567','Mulazim',0,farm_today());
      insert into private.team_members (admin_id,auth_user_id,staff_id,name,phone,internal_email,pin_hash)
        values ('${owner}','${assistant}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Ali','+923001234567','qa-assistant@dairyfarm.internal','${"x".repeat(60)}');
      set role authenticated; set request.jwt.claim.sub = '${assistant}';`);

    expect((await db.query<{ allowed: boolean }>("select private.has_farm_permission('inventory.view') allowed")).rows)
      .toEqual([{ allowed: true }]);
    expect((await db.query<{ allowed: boolean }>("select private.has_farm_permission('inventory.edit') allowed")).rows)
      .toEqual([{ allowed: false }]);
    await expect(db.query(
      "select assign_legacy_stock_to_lot($1,$2,2,'ASSISTANT-BATCH','2026-12-01','Verified label')",
      [randomUUID(), itemId],
    )).rejects.toThrow(/INVENTORY_NOT_ALLOWED/);

    await db.exec(`reset role; set request.jwt.claim.sub = '${owner}'; set role authenticated;
      select public.set_super_worker_access(
        jsonb_set((select permissions from public.super_worker_access_for_admin()), '{inventory.edit}', 'true'::jsonb),
        (select version from public.super_worker_access_for_admin())
      );
      set request.jwt.claim.sub = '${assistant}';`);
    expect((await db.query<{ allowed: boolean }>("select private.has_farm_permission('inventory.edit') allowed")).rows)
      .toEqual([{ allowed: true }]);
    const relabeledId = (await db.query<{ id: string }>(
      "select assign_legacy_stock_to_lot($1,$2,2,'ASSISTANT-BATCH','2026-12-01','Verified label') id",
      [randomUUID(), itemId],
    )).rows[0].id;
    expect(relabeledId).toBeTruthy();
    expect((await db.query<{ remaining_quantity: string; is_legacy: boolean }>(
      "select remaining_quantity,is_legacy from inventory_lot_balances('2026-11-25',$1) order by is_legacy desc",
      [itemId],
    )).rows.map((row) => [Number(row.remaining_quantity), row.is_legacy])).toEqual([[3, true], [2, false]]);

    await db.exec(`reset role; set request.jwt.claim.sub = '${owner}'; set role authenticated;
      select public.set_super_worker_access(
        jsonb_set((select permissions from public.super_worker_access_for_admin()), '{inventory.edit}', 'false'::jsonb),
        (select version from public.super_worker_access_for_admin())
      );`);
  });

  it("backfills opening stock as Purana and reclassifies without changing stock or money", async () => {
    const itemId = await createItem("Lot relabel QA", 5);
    const beforeMoney = Number((await db.query<{ balance: string }>(
      "select account_balance_on($1,'2026-11-25') balance", [accountId],
    )).rows[0].balance);
    const legacy = (await db.query<{ lot_id: string; remaining_quantity: string; is_legacy: boolean }>(
      "select lot_id,remaining_quantity,is_legacy from inventory_lot_balances('2026-11-25',$1)", [itemId],
    )).rows[0];
    expect([Number(legacy.remaining_quantity), legacy.is_legacy]).toEqual([5, true]);
    const requestId = randomUUID();
    const newLotId = (await db.query<{ id: string }>(
      "select assign_legacy_stock_to_lot($1,$2,3,'PURANA-NEW','2026-12-01','Batch label verified') id", [requestId, itemId],
    )).rows[0].id;
    expect((await db.query<{ id: string }>(
      "select assign_legacy_stock_to_lot($1,$2,3,'PURANA-NEW','2026-12-01','Batch label verified') id", [requestId, itemId],
    )).rows[0].id).toBe(newLotId);
    const balances = await db.query<{ batch_code: string | null; is_legacy: boolean; remaining_quantity: string }>(
      "select batch_code,is_legacy,remaining_quantity from inventory_lot_balances('2026-11-25',$1) order by is_legacy desc", [itemId],
    );
    expect(balances.rows.map((row) => [row.batch_code, row.is_legacy, Number(row.remaining_quantity)])).toEqual([
      [null, true, 2], ["PURANA-NEW", false, 3],
    ]);
    expect(Number((await db.query<{ current_stock: string }>(
      "select current_stock from inventory_stock_on('2026-11-25') where item_id=$1", [itemId],
    )).rows[0].current_stock)).toBe(5);
    expect(Number((await db.query<{ balance: string }>("select account_balance_on($1,'2026-11-25') balance", [accountId])).rows[0].balance)).toBe(beforeMoney);
  });

  it("allocates usage across FEFO lots and rejects explicit expired or unavailable lots", async () => {
    const itemId = await createItem("Lot FEFO QA", 2);
    const later = await purchase(itemId, 4, "LOT-LATE", "2026-11-25");
    await purchase(itemId, 3, "LOT-SOON", "2026-11-23");
    const usageId = (await db.query<{ id: string }>(
      "select record_inventory_usage($1,$2,6,'kg','2026-11-22','FEFO QA',null,null) id", [randomUUID(), itemId],
    )).rows[0].id;
    await db.exec("reset role");
    const usageLots = await db.query<{ batch_code: string | null; quantity_delta: string }>(
      `select l.batch_code,a.quantity_delta from inventory_lot_allocations a
       join inventory_lots l on l.id=a.lot_id where a.movement_id=$1 order by l.batch_code`, [usageId],
    );
    expect(usageLots.rows.map((row) => [row.batch_code, Number(row.quantity_delta)])).toEqual([
      ["LOT-LATE", -3], ["LOT-SOON", -3],
    ]);
    await db.exec("set role authenticated");
    const expiredItem = await createItem("Lot expired QA");
    await purchase(expiredItem, 2, "LOT-EXPIRED", "2026-11-23");
    await db.exec("reset role");
    const expiredLot = (await db.query<{ lot_id: string }>(
      "select lot_id from inventory_lot_balances('2026-11-25',$1) where batch_code='LOT-EXPIRED'", [expiredItem],
    )).rows[0].lot_id;
    await db.exec("set role authenticated");
    await expect(db.query(
      `select record_inventory_usage_with_lots($1,$2,1,'kg','2026-11-25','Explicit expired',
        jsonb_build_array(jsonb_build_object('lot_id',$3::text,'quantity',1)),null,null)`,
      [randomUUID(), expiredItem, expiredLot],
    )).rejects.toThrow(/INVENTORY_LOT_EXPIRED/);
    const futureOnly = await createItem("Lot receipt date QA");
    await purchase(futureOnly, 2, "FUTURE-LOT", "2026-12-01", "2026-11-21");
    await expect(db.query(
      "select record_inventory_usage($1,$2,1,'kg','2026-11-20','Before receipt',null,null)",
      [randomUUID(), futureOnly],
    )).rejects.toThrow(/INVENTORY_INSUFFICIENT_STOCK/);
    expect(later).toBeTruthy();
  });

  it("tracks usable versus expired stock and creates a new alert episode after recovery", async () => {
    const itemId = await createItem("Lot alert QA", 6, 10);
    await purchase(itemId, 2, "ALERT-EXPIRY", "2026-11-25");
    const first = await db.query<{ alert_id: string; alert_kind: string; is_read: boolean }>(
      "select alert_id,alert_kind,is_read from inventory_alerts() where item_id=$1", [itemId],
    );
    expect(first.rows.map((row) => row.alert_kind)).toContain("expiry_soon");
    const lowId = first.rows.find((row) => row.alert_kind === "low_stock")?.alert_id;
    expect(lowId).toBeTruthy();
    await db.query("select mark_alerts_seen(array[$1]::text[])", [lowId]);
    expect((await db.query<{ is_read: boolean }>("select is_read from inventory_alerts() where alert_id=$1", [lowId])).rows[0].is_read).toBe(true);
    await purchase(itemId, 10, "ALERT-RESTOCK", "2026-12-20");
    expect((await db.query("select alert_id from inventory_alerts() where item_id=$1 and alert_kind='low_stock'", [itemId])).rows).toHaveLength(0);
    await db.query("select record_inventory_usage($1,$2,12,'kg','2026-11-25','Re-enter low state',null,null)", [randomUUID(), itemId]);
    const next = await db.query<{ alert_id: string; is_read: boolean }>(
      "select alert_id,is_read from inventory_alerts() where item_id=$1 and alert_kind='low_stock'", [itemId],
    );
    expect(next.rows).toHaveLength(1);
    expect(next.rows[0].alert_id).not.toBe(lowId);
    expect(next.rows[0].is_read).toBe(false);
  });
});
