import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { freshFarmDb } from "./db-fixture";
import type { PGlite } from "@electric-sql/pglite";

let db: PGlite;
let categoryId: string;
const owner = "11111111-1111-4111-8111-111111111111";
const worker = "22222222-2222-4222-8222-222222222222";

beforeEach(async () => {
  db = await freshFarmDb({ farmDay: "2026-12-17" });
  await db.exec(`insert into auth.users(id) values ('${owner}'), ('${worker}');
    insert into private.app_owner(user_id) values ('${owner}');
    set role authenticated; set request.jwt.claim.sub = '${owner}';`);
  categoryId = (await db.query<{ id: string }>(
    "select id from inventory_categories where name='Animal feed & fodder'",
  )).rows[0].id;
}, 30_000);

afterEach(async () => { await db?.close(); });

async function createItem(name: string, opening = 10) {
  return (await db.query<{ id: string }>(
    `select create_inventory_item_once($1,$2,$3,'kg','consumable',0,$4,'kg','2026-12-17') as id`,
    [randomUUID(), name, categoryId, opening],
  )).rows[0].id;
}

async function startCount(itemId: string, options: { blind?: boolean; counterId?: string } = {}) {
  return (await db.query<{ id: string }>(
    `select start_inventory_count($1,'2026-12-17','items',null,array[$2]::uuid[],$3,array_remove(array[$4]::uuid[],null),null) as id`,
    [randomUUID(), itemId, options.blind ?? false, options.counterId ?? null],
  )).rows[0].id;
}

async function lineFor(countId: string, itemId: string, found = false) {
  return (await db.query<{ line_id: string; expected_qty: string | null; version: number }>(
    `select line_id,expected_qty,version from inventory_count_sheet($1,'all',null,500,0)
     where item_id=$2 and is_found=$3 order by line_id limit 1`, [countId, itemId, found],
  )).rows[0];
}

async function saveLine(lineId: string, expectedVersion: number, quantity: number | null, note: string | null = null) {
  return db.query("select save_inventory_count_line($1,$2,$3,'kg',$4,false)", [lineId, expectedVersion, quantity, note]);
}

async function addAdjustment(itemId: string, quantity: number, direction: 1 | -1) {
  return db.query(`select record_inventory_adjustment($1,$2,$3,'kg',$4,'2026-12-17','adjustment','QA movement',null,null,null,null)`,
    [randomUUID(), itemId, quantity, direction]);
}

describe("physical inventory count", () => {
  it("updates low-stock and out-of-stock alerts when posted counts change stock", async () => {
    const itemId = (await db.query<{ id: string }>(
      `select create_inventory_item_once($1,$2,$3,'kg','consumable',5,10,'kg','2026-12-17') as id`,
      [randomUUID(), `Alert count ${randomUUID()}`, categoryId],
    )).rows[0].id;
    const alerts = async () => (await db.query<{ alert_kind: string; alert_id: string; is_read: boolean }>(
      "select alert_kind,alert_id,is_read from inventory_alerts() where item_id=$1 order by alert_kind", [itemId],
    )).rows;
    const postQuantity = async (quantity: number) => {
      const countId = await startCount(itemId);
      const line = await lineFor(countId, itemId);
      await saveLine(line.line_id, line.version, quantity, "Physical shelf count");
      await db.query("select submit_inventory_count($1)", [countId]);
      await db.query("select post_inventory_count($1,$2,'Physical shelf count')", [randomUUID(), countId]);
    };

    expect(await alerts()).toHaveLength(0);
    await postQuantity(4);
    const low = (await alerts()).find((alert) => alert.alert_kind === "low_stock");
    expect(low).toBeDefined();
    await db.query("select mark_alerts_seen(array[$1]::text[])", [low!.alert_id]);
    await postQuantity(0);
    expect((await alerts()).map((alert) => alert.alert_kind)).toEqual(["out_of_stock"]);
    await postQuantity(8);
    expect(await alerts()).toHaveLength(0);
    await postQuantity(3);
    const nextLow = (await alerts()).find((alert) => alert.alert_kind === "low_stock");
    expect(nextLow).toMatchObject({ is_read: false });
    expect(nextLow?.alert_id).not.toBe(low?.alert_id);
  });

  it("assigns stable worker numbers to newly added counters", async () => {
    const workers = await db.query<{ worker_no: string }>(
      "insert into public.staff(name,phone) values ('Stocktake counter','+923000000099'),('Second counter','+923000000098') returning worker_no",
    );
    expect(workers.rows).toHaveLength(2);
    expect(workers.rows.every(({ worker_no }) => /^W-\d{4,}$/.test(worker_no))).toBe(true);
    expect(new Set(workers.rows.map(({ worker_no }) => worker_no)).size).toBe(2);
  });

  it("snapshots stock, posts one audited adjustment, and leaves farm money unchanged", async () => {
    const itemId = await createItem(`Count ${randomUUID()}`, 12.5);
    const countId = await startCount(itemId);
    const line = await lineFor(countId, itemId);
    expect(Number(line.expected_qty)).toBe(12.5);

    const expenseBefore = Number((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count);
    await saveLine(line.line_id, line.version, 10, "Shelf count found 2.5 kg short");
    await db.query("select submit_inventory_count($1)", [countId]);
    const requestId = randomUUID();
    const posted = (await db.query<{ result: { adjustment_count: number; money_effect: boolean } }>(
      "select post_inventory_count($1,$2,'Shelf count found 2.5 kg short') result", [requestId, countId],
    )).rows[0].result;
    expect(posted).toMatchObject({ adjustment_count: 1, money_effect: false });
    await db.query("select post_inventory_count($1,$2,'Shelf count found 2.5 kg short')", [requestId, countId]);
    await expect(db.query("select post_inventory_count($1,$2,'Different retry')", [randomUUID(), countId]))
      .rejects.toThrow(/INVENTORY_COUNT_ALREADY_POSTED/);
    const currentStock = (await db.query<{ current_stock: string; last_count_date: Date | string | null }>(
      "select current_stock,last_count_date from inventory_stock_on('2026-12-17') where item_id=$1", [itemId],
    )).rows[0];
    expect(Number(currentStock.current_stock)).toBe(10);
    expect(currentStock.last_count_date instanceof Date
      ? currentStock.last_count_date.toISOString().slice(0, 10)
      : currentStock.last_count_date).toBe("2026-12-17");
    expect((await db.query<{ last_count_date: Date | string | null }>(
      "select last_count_date from inventory_stock_on('2026-12-16') where item_id=$1", [itemId],
    )).rows[0].last_count_date).toBeNull();
    expect((await db.query<{ reason: string; reference: string }>(
      "select reason,reference from public.inventory_movements where item_id=$1 and movement_date='2026-12-17' and movement_type='adjustment'", [itemId],
    )).rows[0]).toMatchObject({ reason: "Ginti SC-0001: Shelf count found 2.5 kg short", reference: expect.stringContaining("Ginti SC-0001") });
    expect((await db.query<{ inventory_count_id: string; reference: string }>(
      "select inventory_count_id,reference from inventory_item_history($1,'2026-12-17','2026-12-17') where movement_type='adjustment'", [itemId],
    )).rows[0]).toMatchObject({ inventory_count_id: countId, reference: expect.stringContaining("Ginti SC-0001") });
    expect(Number((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count)).toBe(expenseBefore);
    expect((await db.query<{ status: string; adjustment_count: number }>(
      "select status,adjustment_count from inventory_count_summary($1)", [countId],
    )).rows[0]).toMatchObject({ status: "posted", adjustment_count: 1 });
  });

  it("uses the required owner reason when a variance line has no separate note", async () => {
    const itemId = await createItem(`Owner reason ${randomUUID()}`, 12.5);
    const countId = await startCount(itemId);
    const line = await lineFor(countId, itemId);
    await saveLine(line.line_id, line.version, 10);
    await db.query("select submit_inventory_count($1)", [countId]);
    const reason = "Owner confirmed shelf recount " + "x".repeat(470);
    await db.query("select post_inventory_count($1,$2,$3)", [randomUUID(), countId, reason]);
    const movement = (await db.query<{ reason: string; note: string | null }>(
      "select reason,note from inventory_movements where inventory_count_id=$1 and movement_type='adjustment'", [countId],
    )).rows[0];
    expect(movement).toEqual({ reason: ("Ginti SC-0001: " + reason).slice(0, 500), note: null });
  });

  it("allows assigned view-only staff to inspect a blind count without exposing system stock or editing it", async () => {
    await db.exec("reset role; update private.super_worker_access set permissions=private.standard_assistant_permissions() where id=1;");
    const staffId = (await db.query<{ id: string }>("insert into public.staff(name,phone) values ('Read-only counter','+923000000002') returning id")).rows[0].id;
    await db.exec(`insert into private.team_members(admin_id,auth_user_id,staff_id,name,phone,internal_email,pin_hash,permissions)
      values ('${owner}','${worker}','${staffId}','Read-only counter','+923000000002','read-only@example.invalid',repeat('x',24),
        '{"inventory.view":true}'::jsonb);
      set role authenticated; set request.jwt.claim.sub='${owner}';`);
    const itemId = await createItem(`View-only ${randomUUID()}`, 6);
    const countId = await startCount(itemId, { blind: true, counterId: staffId });
    const line = await lineFor(countId, itemId);
    await saveLine(line.line_id, line.version, 5);
    await db.exec(`reset role; set request.jwt.claim.sub='${worker}'; set role authenticated;`);
    const workerLine = await db.query<{ expected_qty: number | null; variance: number | null; counted_qty: number }>(
      "select expected_qty,variance,counted_qty from inventory_count_sheet($1,'all',null,50,0) where item_id=$2", [countId, itemId],
    );
    expect(workerLine.rows[0]).toMatchObject({ expected_qty: null, variance: null });
    expect(Number(workerLine.rows[0].counted_qty)).toBe(5);
    expect((await db.query<{ variance_count: number | null }>("select variance_count from inventory_count_summary($1)", [countId])).rows[0].variance_count).toBeNull();
    await expect(saveLine(line.line_id, line.version + 1, 4)).rejects.toThrow(/INVENTORY_NOT_ALLOWED/);
  });

  it("enforces one open count and keeps cancellation stock-neutral", async () => {
    const firstItem = await createItem(`Open one ${randomUUID()}`, 4);
    const secondItem = await createItem(`Open two ${randomUUID()}`, 7);
    const first = await startCount(firstItem);
    await expect(startCount(secondItem)).rejects.toThrow(/INVENTORY_COUNT_ALREADY_OPEN/);
    await db.query("select cancel_inventory_count($1,'Wrong shelf selected')", [first]);
    expect(Number((await db.query<{ current_stock: string }>(
      "select current_stock from inventory_stock_on('2026-12-17') where item_id=$1", [firstItem],
    )).rows[0].current_stock)).toBe(4);
    const second = await startCount(secondItem);
    expect((await db.query<{ status: string }>("select status from inventory_count_summary($1)", [second])).rows[0].status).toBe("counting");
  });

  it("converts a physical count from grams into the item's base kilograms", async () => {
    const itemId = await createItem(`Unit conversion ${randomUUID()}`, 0.5);
    const countId = await startCount(itemId);
    const line = await lineFor(countId, itemId);
    await db.query("select save_inventory_count_line($1,$2,500,'g',null,false)", [line.line_id, line.version]);
    const saved = (await db.query<{ counted_qty: string; entered_qty: string; entered_unit: string }>(
      "select counted_qty,entered_qty,entered_unit from inventory_count_sheet($1,'all',null,50,0) where line_id=$2", [countId, line.line_id],
    )).rows[0];
    expect(saved).toMatchObject({ counted_qty: "0.500000", entered_qty: "500.000000", entered_unit: "g" });
  });

  it("rejects invalid values and hides blind expected quantities from an assigned worker", async () => {
    await db.exec("reset role; update private.super_worker_access set permissions=private.standard_assistant_permissions() || '{\"inventory.edit\":true}'::jsonb where id=1;");
    const staffId = (await db.query<{ id: string }>("insert into public.staff(name,phone) values ('Count worker','+923000000001') returning id")).rows[0].id;
    await db.exec(`insert into private.team_members(admin_id,auth_user_id,staff_id,name,phone,internal_email,pin_hash,permissions)
      values ('${owner}','${worker}','${staffId}','Count worker','+923000000001','count-worker@example.invalid',repeat('x',24),
        '{"inventory.view":true,"inventory.edit":true}'::jsonb);
      set role authenticated; set request.jwt.claim.sub='${owner}';`);
    const itemId = await createItem(`Blind ${randomUUID()}`, 9);
    const countId = await startCount(itemId, { blind: true, counterId: staffId });
    const line = await lineFor(countId, itemId);
    await expect(saveLine(line.line_id, line.version, -1)).rejects.toThrow(/INVENTORY_COUNT_LINE_INVALID/);
    await expect(saveLine(line.line_id, line.version, 0.0000001)).rejects.toThrow(/INVENTORY_COUNT_LINE_INVALID/);
    await expect(db.query("select save_inventory_count_line($1,$2,1,'litre',null,false)", [line.line_id, line.version]))
      .rejects.toThrow(/INVENTORY_UNIT_MISMATCH/);
    await saveLine(line.line_id, line.version, 0);
    await db.exec(`reset role; set request.jwt.claim.sub='${worker}'; set role authenticated;`);
    const workerLine = await db.query<{ expected_qty: number | null; variance: number | null; counted_qty: number }>(
      "select expected_qty,variance,counted_qty from inventory_count_sheet($1,'all',null,50,0) where item_id=$2", [countId, itemId],
    );
    expect(workerLine.rows[0]).toMatchObject({ expected_qty: null, variance: null });
    expect(Number(workerLine.rows[0].counted_qty)).toBe(0);
    await expect(db.query("select * from inventory_count_sheet($1,'variance',null,50,0)", [countId]))
      .rejects.toThrow(/INVENTORY_COUNT_VARIANCE_HIDDEN/);
    await expect(db.query("select expected_qty from inventory_count_lines"))
      .rejects.toThrow(/permission denied/);
    await db.exec(`reset role; set request.jwt.claim.sub='${owner}'; set role authenticated;`);
    await db.query("select submit_inventory_count($1)", [countId]);
    await expect(db.query("select post_inventory_count($1,$2,'no')", [randomUUID(), countId]))
      .rejects.toThrow(/INVENTORY_COUNT_POST_INVALID/);
    const ownerLine = await lineFor(countId, itemId);
    await db.query("select save_inventory_count_review_note($1,$2,'Counted empty shelf')", [ownerLine.line_id, ownerLine.version]);
    await db.query("select post_inventory_count($1,$2,'Blind count review')", [randomUUID(), countId]);
  });

  it("blocks a stale snapshot until the counter recounts after a stock movement", async () => {
    const itemId = await createItem(`Stale ${randomUUID()}`, 10);
    const countId = await startCount(itemId);
    const line = await lineFor(countId, itemId);
    await saveLine(line.line_id, line.version, 10);
    await addAdjustment(itemId, 1, 1);
    expect((await db.query<{ is_stale: boolean }>(
      "select is_stale from inventory_count_sheet($1,'all',null,50,0) where line_id=$2", [countId, line.line_id],
    )).rows[0].is_stale).toBe(true);
    await expect(db.query("select submit_inventory_count($1)", [countId])).rejects.toThrow(/INVENTORY_COUNT_STALE/);
    await db.query("select recount_inventory_count_line($1,'Rechecked shelf after delivery')", [line.line_id]);
    const updated = await lineFor(countId, itemId);
    expect(Number(updated.expected_qty)).toBe(11);
    await saveLine(updated.line_id, updated.version, 11);
    await db.query("select submit_inventory_count($1)", [countId]);
    await db.query("select post_inventory_count($1,$2,'Recount matched the shelf')", [randomUUID(), countId]);
    await expect(db.query("select cancel_inventory_count($1,'Too late')", [countId])).rejects.toThrow(/INVENTORY_COUNT_NOT_OPEN/);
  });

  it("reopens a submitted count when a later stock movement makes it stale", async () => {
    const itemId = await createItem(`Review stale ${randomUUID()}`, 10);
    const countId = await startCount(itemId);
    const line = await lineFor(countId, itemId);
    await saveLine(line.line_id, line.version, 10);
    await db.query("select submit_inventory_count($1)", [countId]);
    await addAdjustment(itemId, 1, 1);
    await expect(db.query("select post_inventory_count($1,$2,'Review stale test')", [randomUUID(), countId]))
      .rejects.toThrow(/INVENTORY_COUNT_STALE/);

    await db.query("select recount_inventory_count_line($1,'Rechecked after stock changed')", [line.line_id]);
    const reopened = await db.query<{ status: string; counted_count: number; stale_count: number }>(
      "select status,counted_count,stale_count from inventory_count_summary($1)", [countId],
    );
    expect(reopened.rows[0]).toMatchObject({ status: "counting", counted_count: 0, stale_count: 0 });
    const recounted = await lineFor(countId, itemId);
    expect(Number(recounted.expected_qty)).toBe(11);
    await saveLine(recounted.line_id, recounted.version, 11);
    await db.query("select submit_inventory_count($1)", [countId]);
    await db.query("select post_inventory_count($1,$2,'Reconciled after review')", [randomUUID(), countId]);
    expect((await db.query<{ status: string; stale_count: number }>(
      "select status,stale_count from inventory_count_summary($1)", [countId],
    )).rows[0]).toMatchObject({ status: "posted", stale_count: 0 });
  });

  it("blocks starting or posting a count in a locked month without changing stock", async () => {
    const startItemId = await createItem(`Locked start ${randomUUID()}`, 4);
    await db.exec(`reset role; insert into public.month_locks(month,note)
      values ('2026-12-01','Synthetic QA lock'); set role authenticated;`);
    await expect(startCount(startItemId)).rejects.toThrow(/MONTH_LOCKED/);
    await db.exec("reset role; delete from public.month_locks where month='2026-12-01'; set role authenticated;");

    const itemId = await createItem(`Locked post ${randomUUID()}`, 10);
    const countId = await startCount(itemId);
    const line = await lineFor(countId, itemId);
    await saveLine(line.line_id, line.version, 8, "Counted before lock");
    await db.query("select submit_inventory_count($1)", [countId]);
    await db.exec(`reset role; insert into public.month_locks(month,note)
      values ('2026-12-01','Synthetic QA lock'); set role authenticated;`);
    await expect(db.query("select post_inventory_count($1,$2,'Locked month test')", [randomUUID(), countId]))
      .rejects.toThrow(/MONTH_LOCKED/);
    expect(Number((await db.query<{ current_stock: string }>(
      "select current_stock from inventory_stock_on('2026-12-17') where item_id=$1", [itemId],
    )).rows[0].current_stock)).toBe(10);
  });

  it("captures a found batch as a stock adjustment with batch and expiry metadata", async () => {
    const itemId = await createItem(`Found lot ${randomUUID()}`, 0);
    const countId = await startCount(itemId);
    const emptyLine = await lineFor(countId, itemId);
    await db.query("select add_found_lot_line($1,$2,'FOUND-LOT-1','2027-01-31','kg',null)", [countId, itemId]);
    const sheet = await db.query<{ line_id: string; is_found: boolean; version: number }>(
      "select line_id,is_found,version from inventory_count_sheet($1,'all',null,50,0) where item_id=$2 order by is_found", [countId, itemId],
    );
    expect(sheet.rows).toHaveLength(2);
    await saveLine(emptyLine.line_id, emptyLine.version, 0);
    const found = sheet.rows.find((row) => row.is_found)!;
    await saveLine(found.line_id, found.version, 4, "Found an unrecorded sealed bag");
    await db.query("select submit_inventory_count($1)", [countId]);
    await db.query("select post_inventory_count($1,$2,'Found an unrecorded sealed bag')", [randomUUID(), countId]);
    const lot = await db.query<{ batch_code: string; remaining_quantity: string }>(
      "select batch_code,remaining_quantity from inventory_lot_balances('2026-12-17',$1) where batch_code='FOUND-LOT-1'", [itemId],
    );
    expect(lot.rows[0]).toMatchObject({ batch_code: "FOUND-LOT-1", remaining_quantity: "4.000000" });
  });

  it("posts a checked expired lot as wastage, clears its expiry alert, and leaves purchase money alone", async () => {
    const itemId = await createItem(`Expired stocktake ${randomUUID()}`, 0);
    const accountId = (await db.query<{ id: string }>("select id from accounts where active and is_farm_cash limit 1")).rows[0].id;
    const expenseCategoryId = (await db.query<{ id: string }>(
      "select id from expense_categories where active and is_farm_cost and not is_salary limit 1",
    )).rows[0].id;
    await db.query(
      `select record_inventory_purchase($1,$2,2,'kg',1,2,'2026-12-17',$3,$4,'QA supplier','EXPIRED-COUNT-1','Stocktake QA','EXPIRED-COUNT-1','2026-12-17')`,
      [randomUUID(), itemId, accountId, expenseCategoryId],
    );
    await db.exec(`reset role; create or replace function public.farm_today() returns date language sql immutable set search_path = '' as $$ select date '2026-12-18' $$; set role authenticated;`);
    const expensesBefore = Number((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count);
    const countId = (await db.query<{ id: string }>(
      "select start_inventory_count($1,'2026-12-18','items',null,array[$2]::uuid[],false,'{}',null) id", [randomUUID(), itemId],
    )).rows[0].id;
    const line = await lineFor(countId, itemId);
    expect(Number(line.expected_qty)).toBe(2);
    await db.query("select save_inventory_count_line($1,$2,2,'kg','Expired product discarded',true)", [line.line_id, line.version]);
    await db.query("select submit_inventory_count($1)", [countId]);
    const result = (await db.query<{ result: { adjustment_count: number; wastage_count: number; money_effect: boolean } }>(
      "select post_inventory_count($1,$2,'Expired lot discarded during count') result", [randomUUID(), countId],
    )).rows[0].result;
    expect(result).toEqual({ count_id: countId, count_no: 1, line_count: 1, adjustment_count: 0, wastage_count: 1, money_effect: false });
    expect(Number((await db.query<{ current_stock: string }>(
      "select current_stock from inventory_stock_on('2026-12-18') where item_id=$1", [itemId],
    )).rows[0].current_stock)).toBe(0);
    expect((await db.query<{ movement_type: string; quantity_delta: string; reason: string }>(
      "select movement_type,quantity_delta,reason from inventory_movements where item_id=$1 and movement_type='wastage'", [itemId],
    )).rows[0]).toMatchObject({ movement_type: "wastage", quantity_delta: "-2.000000", reason: "Ginti SC-0001: expired stock" });
    expect(Number((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count)).toBe(expensesBefore);
    expect((await db.query("select alert_id from inventory_alerts() where item_id=$1 and alert_kind='expired_stock'", [itemId])).rows).toHaveLength(0);
  });

  it("requires a complete recount after a newly active item joins an all-items count", async () => {
    await createItem(`Initial all-scope item ${randomUUID()}`, 0);
    const countId = (await db.query<{ id: string }>(
      "select start_inventory_count($1,'2026-12-17','all',null,'{}',false,'{}',null) id", [randomUUID()],
    )).rows[0].id;
    const initialLines = await db.query<{ line_id: string; expected_qty: string; base_unit: string; version: number }>(
      "select line_id,expected_qty,base_unit,version from inventory_count_sheet($1,'all',null,500,0)", [countId],
    );
    for (const line of initialLines.rows) {
      await db.query("select save_inventory_count_line($1,$2,$3,$4,null,false)",
        [line.line_id, line.version, line.expected_qty, line.base_unit]);
    }
    await createItem(`Added after snapshot ${randomUUID()}`, 0);
    await expect(db.query("select submit_inventory_count($1)", [countId])).rejects.toThrow(/INVENTORY_COUNT_STALE/);
    await db.query("select cancel_inventory_count($1,'QA scope-change count cancelled')", [countId]);
  });
});
