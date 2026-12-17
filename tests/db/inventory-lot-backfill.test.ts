import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

test("backfills same-day receipts without validating unallocated future issues mid-loop", async () => {
  db = await freshFarmDb({
    farmDay: "2026-11-25",
    stopAfterMigration: "20261213000004_super_worker_permissions_require_view.sql",
  });

  const owner = "11111111-1111-4111-8111-111111111111";
  await db.exec(`insert into auth.users(id) values ('${owner}');
    insert into private.app_owner(user_id) values ('${owner}');
    set request.jwt.claim.sub = '${owner}';
    set role authenticated;`);
  const categoryId = (await db.query<{ id: string }>(
    "select id from public.inventory_categories where name='Animal feed & fodder'",
  )).rows[0].id;
  const accountId = (await db.query<{ id: string }>(
    "select id from public.accounts where active and is_farm_cash limit 1",
  )).rows[0].id;
  const expenseCategoryId = (await db.query<{ id: string }>(
    "select id from public.expense_categories where active and is_farm_cost and not is_salary limit 1",
  )).rows[0].id;
  const itemId = (await db.query<{ id: string }>(
    "select public.create_inventory_item_once($1,$2,$3,'kg','consumable',0,80,'kg','2026-11-25') id",
    [randomUUID(), "Historical batch backfill QA", categoryId],
  )).rows[0].id;

  const purchase = async (quantity: number, date: string, batch: string) => db!.query(
    `select public.record_inventory_purchase($1,$2,$3,'kg',2,$4*2,$5,$6,$7,'Backfill QA',null,null,$8,$9)`,
    [randomUUID(), itemId, quantity, quantity, date, accountId, expenseCategoryId, batch, date],
  );
  const usage = async (quantity: number, date: string) => db!.query(
    "select public.record_inventory_usage($1,$2,$3,'kg',$4,'Backfill QA',null,null)",
    [randomUUID(), itemId, quantity, date],
  );

  // This is valid history: 80 opening + 80 batch, then 20 and 130 used,
  // followed by another same-day batch of 50. Stock never goes below zero.
  await purchase(80, "2026-11-25", "BACKFILL-OLD");
  await usage(20, "2026-11-25");
  await usage(130, "2026-11-25");
  await purchase(50, "2026-11-25", "BACKFILL-LATER");
  await db.exec("reset role");

  await db.exec(readFileSync(
    resolve("supabase/migrations/20261215173800_inventory_batches_expiry_alerts.sql"),
    "utf8",
  ));

  expect((await db.query<{ valid: boolean }>(
    "select private.inventory_lot_ledger_valid($1) valid", [itemId],
  )).rows[0].valid).toBe(true);
  expect((await db.query<{ stock: string }>(
    "select sum(quantity_delta)::numeric stock from public.inventory_movements where item_id=$1", [itemId],
  )).rows[0].stock).toBe("60.000000");
  expect((await db.query<{ batch_code: string; balance: string }>(
    `select l.batch_code,sum(a.quantity_delta)::numeric balance
     from public.inventory_lots l join public.inventory_lot_allocations a on a.lot_id=l.id
     where l.item_id=$1 group by l.batch_code order by l.batch_code`, [itemId],
  )).rows.map((row) => [row.batch_code, row.balance])).toEqual([
    ["BACKFILL-LATER", "50.000000"],
    ["BACKFILL-OLD", "0.000000"],
  ]);
});
