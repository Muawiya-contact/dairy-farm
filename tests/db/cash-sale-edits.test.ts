import { afterAll, beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
let entryId: string;
let accountId: string;
let newAccountId: string;
beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-10-20", demoAccess: true });
  await db.exec("insert into public.customers(name, kind, opening_date) values ('Cash buyer', 'cash', '2026-10-01')");
  await db.exec("insert into public.customer_rates(customer_id, rate, effective_from) select id, 150, '2026-10-01' from public.customers");
  await db.exec(`select public.save_milk_entry_checked('2026-10-20', 'morning', 10, 'total', '[]',
    jsonb_build_array(jsonb_build_object('customer_id', (select id from public.customers), 'litres', 2)), null, '')`);
  entryId = (await db.query<{ id: string }>("select id from public.milk_deliveries where delivery_date='2026-10-20'")).rows[0].id;
  accountId = (await db.query<{ id: string }>("select id from public.accounts where is_farm_cash")).rows[0].id;
  await db.exec("insert into public.accounts(name, kind, opening_date) values ('Sale bank', 'bank', '2026-10-01')");
  newAccountId = (await db.query<{ id: string }>("select id from public.accounts where name='Sale bank'")).rows[0].id;
}, 30_000);
afterAll(async () => { await db?.close(); });

test("cash sale edit keeps the entry ID, updates its linked receipt, and stores full audit details", async () => {
  await db.query(`select public.edit_cash_sale($1, 2, 150, 300, $2, 2.5, 160, 390, $3, 'Rate aur miktar durust ki')`, [entryId, accountId, newAccountId]);
  expect((await db.query("select id, litres::text, rate::text, amount::text from milk_deliveries where id=$1", [entryId])).rows)
    .toEqual([{ id: entryId, litres: "2.50", rate: "160.00", amount: "390.00" }]);
  expect((await db.query("select amount::text, account_id from payments where delivery_id=$1", [entryId])).rows)
    .toEqual([{ amount: "390.00", account_id: newAccountId }]);
  expect((await db.query(`select entry_id, original_sale_date::text, previous_litres::text, updated_litres::text,
    previous_rate::text, updated_rate::text, previous_amount::text, updated_amount::text, previous_account_id, updated_account_id, reason, actor_label
    from private.cash_sale_edit_audit`)).rows).toEqual([{
    entry_id: entryId, original_sale_date: "2026-10-20", previous_litres: "2.00", updated_litres: "2.50",
    previous_rate: "150.00", updated_rate: "160.00", previous_amount: "300.00", updated_amount: "390.00",
    previous_account_id: accountId, updated_account_id: newAccountId, reason: "Rate aur miktar durust ki", actor_label: "anonymous demo visitor",
  }]);
  expect((await db.query(`select has_table_privilege('anon', 'private.cash_sale_edit_audit', 'select') as can_read,
    has_table_privilege('anon', 'private.cash_sale_edit_audit', 'insert') as can_write,
    has_function_privilege('anon', 'public.edit_cash_sale(uuid,numeric,numeric,numeric,uuid,numeric,numeric,numeric,uuid,text)', 'execute') as can_edit_demo`)).rows)
    .toEqual([{ can_read: false, can_write: false, can_edit_demo: true }]);
});

test("cash sale edit rejects missing reasons and stale values without changing the saved sale", async () => {
  await expect(db.query(`select public.edit_cash_sale($1, 2, 150, 300, $2, 3, 150, 450, $2, '')`, [entryId, accountId]))
    .rejects.toThrow("CASH_SALE_EDIT_INVALID");
  await expect(db.query(`select public.edit_cash_sale($1, 2, 150, 300, $2, 3, 150, 450, $2, 'Valid reason')`, [entryId, accountId]))
    .rejects.toThrow("CASH_SALE_STALE");
  await db.query(`select public.edit_cash_sale($1, 2.5, 160, 390, $2, 2.25, 160, 360, $2, 'Quantity dobara durust ki')`, [entryId, newAccountId]);
  await expect(db.query(`select public.edit_cash_sale($1, 2.25, 160, 360, $2, 3000.01, 160, 480001, $2, 'Miktar limit se zyada')`, [entryId, newAccountId]))
    .rejects.toThrow("CASH_SALE_EDIT_INVALID");
  expect((await db.query("select litres::text from milk_deliveries where id=$1", [entryId])).rows)
    .toEqual([{ litres: "2.25" }]);
  expect((await db.query("select count(*)::int as count from private.cash_sale_edit_audit where entry_id=$1", [entryId])).rows)
    .toEqual([{ count: 2 }]);
});

test("anonymous staging can add Khata milk to a shift with an existing cash receipt", async () => {
  await db.exec("insert into public.customers(name, kind, opening_date) values ('Credit buyer', 'regular', '2026-10-01')");
  await db.exec("insert into public.customer_rates(customer_id, rate, effective_from) select id, 180, '2026-10-01' from public.customers where name = 'Credit buyer'");
  const { rows: [{ id: customerId }] } = await db.query<{ id: string }>("select id from customers where name = 'Credit buyer'");
  const { rows: [{ version }] } = await db.query<{ version: string }>("select updated_at::text as version from milk_shifts where milk_date = '2026-10-20' and shift = 'morning'");
  const { rows: [receipt] } = await db.query("select id, amount, account_id from payments where delivery_id = $1", [entryId]);

  await db.exec("set role anon");
  try {
    await expect(db.query("select 1 from public.customer_closures")).rejects.toThrow("permission denied");
    await db.query(`select public.save_milk_entry_with_dispositions(
      '2026-10-20', 'morning', 10, 'total', '[]',
      (select jsonb_agg(jsonb_build_object('customer_id', customer_id, 'litres', litres, 'rate', rate,
        'amount_override', amount_override, 'receipt_account_id', receipt_account_id))
        from milk_deliveries where delivery_date = '2026-10-20' and shift = 'morning')
        || jsonb_build_array(jsonb_build_object('customer_id', $1::uuid, 'litres', 2)),
      '[]', $2, '')`, [customerId, version]);
  } finally {
    await db.exec("reset role");
  }
  expect((await db.query("select litres::text, amount::text from milk_deliveries where customer_id = $1", [customerId])).rows)
    .toEqual([{ litres: "2.00", amount: "360.00" }]);
  expect((await db.query("select id, amount, account_id from payments where delivery_id = $1", [entryId])).rows)
    .toEqual([receipt]);
});
