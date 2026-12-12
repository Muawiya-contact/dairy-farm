import { afterAll, beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
let customerId: string;
let otherCustomerId: string;
let noHistoryClosedId: string;
let farmCashId: string;
let deliveryId: string;

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-12-10", demoAccess: true });
  customerId = (await db.query<{ id: string }>(`
    insert into customers(name, kind, opening_date) values ('Closed allocation QA', 'regular', '2026-12-01') returning id
  `)).rows[0].id;
  otherCustomerId = (await db.query<{ id: string }>(`
    insert into customers(name, kind, opening_date) values ('Active allocation QA', 'regular', '2026-12-01') returning id
  `)).rows[0].id;
  noHistoryClosedId = (await db.query<{ id: string }>(`
    insert into customers(name, kind, opening_date) values ('Closed empty allocation QA', 'regular', '2026-12-01') returning id
  `)).rows[0].id;
  await db.query("insert into customer_rates(customer_id, effective_from, rate) values ($1, '2026-12-01', 180), ($2, '2026-12-01', 175)", [customerId, otherCustomerId]);
  farmCashId = (await db.query<{ id: string }>("select id from accounts where is_farm_cash and active limit 1")).rows[0].id;
  await db.query(`select public.save_milk_entry_with_dispositions(
    '2026-12-10', 'morning', 10, 'total', '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('customer_id', $1::uuid, 'litres', 2, 'rate', 100)), '[]'::jsonb, null, ''
  )`, [customerId]);
  deliveryId = (await db.query<{ id: string }>("select id from milk_deliveries where customer_id=$1", [customerId])).rows[0].id;
  await db.query("select public.finalize_customer_khata($1, 'payment', '2026-12-10', 'cash', $2, 'QA close before allocation')", [customerId, farmCashId]);
  await db.query("select public.finalize_customer_khata($1, 'zero', '2026-12-10', null, null, 'Closed without milk history')", [noHistoryClosedId]);
}, 30_000);

afterAll(async () => { await db?.close(); });

test("a closed Khata rejects new milk charges and corrections, but keeps old rows during other allocations", async () => {
  const version = (await db.query<{ updated_at: string }>("select updated_at::text from milk_shifts where milk_date='2026-12-10' and shift='morning'")).rows[0].updated_at;
  const balanceAfterClosure = (await db.query<{ balance: string }>("select balance::text from customer_balances where customer_id=$1", [customerId])).rows[0].balance;
  expect(Number(balanceAfterClosure)).toBe(0);

  await expect(db.query(`select public.save_milk_entry_with_dispositions(
    '2026-12-10', 'morning', 10, 'total', '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('customer_id', $1::uuid, 'litres', 1)), '[]'::jsonb, $2::timestamptz, ''
  )`, [noHistoryClosedId, version])).rejects.toThrow(/CUSTOMER_CLOSED_MILK_ALLOCATION/);

  await expect(db.query(`select public.save_khata_milk_sale(
    '80000000-0000-4000-8000-000000000001', $1::uuid, '2026-12-10', 'morning', $2::timestamptz,
    1, 180, 0, null, null, null
  )`, [customerId, version])).rejects.toThrow(/KHATA_SALE_CUSTOMER/);

  await expect(db.query(`select public.save_milk_entry_with_dispositions(
    '2026-12-10', 'morning', 10, 'total', '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('customer_id', $1::uuid, 'litres', 3)), '[]'::jsonb, $2::timestamptz, ''
  )`, [customerId, version])).rejects.toThrow(/CUSTOMER_CLOSED_MILK_ALLOCATION/);

  const before = (await db.query<{ litres: string; rate: string; amount: string }>("select litres::text, rate::text, amount::text from milk_deliveries where id=$1", [deliveryId])).rows[0];
  const stillClosed = (await db.query<{ active: boolean }>("select active from customers where id=$1", [customerId])).rows[0].active;
  expect(before).toEqual({ litres: "2.00", rate: "100.00", amount: "200.00" });
  expect(stillClosed).toBe(false);
  expect((await db.query<{ balance: string }>("select balance::text from customer_balances where customer_id=$1", [customerId])).rows[0].balance).toBe(balanceAfterClosure);

  const currentVersion = (await db.query<{ updated_at: string }>("select updated_at::text from milk_shifts where milk_date='2026-12-10' and shift='morning'")).rows[0].updated_at;
  // A production correction sends the active allocation payload without the
  // closed row. That omission must preserve its saved rate, charge, and balance.
  await db.query(`select public.save_milk_entry_with_dispositions(
    '2026-12-10', 'morning', 11, 'total', '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('customer_id', $1::uuid, 'litres', 1)), '[]'::jsonb, $2::timestamptz, ''
  )`, [otherCustomerId, currentVersion]);
  expect((await db.query<{ id: string; litres: string; rate: string; amount: string }>("select id, litres::text, rate::text, amount::text from milk_deliveries where customer_id=$1", [customerId])).rows)
    .toEqual([{ id: deliveryId, litres: "2.00", rate: "100.00", amount: "200.00" }]);
  expect((await db.query<{ balance: string }>("select balance::text from customer_balances where customer_id=$1", [customerId])).rows[0].balance)
    .toBe(balanceAfterClosure);
  expect(Number((await db.query<{ balance: string }>("select balance from customer_balances where customer_id=$1", [otherCustomerId])).rows[0].balance)).toBe(175);

  const nextVersion = (await db.query<{ updated_at: string }>("select updated_at::text from milk_shifts where milk_date='2026-12-10' and shift='morning'")).rows[0].updated_at;
  await db.query(`select public.save_milk_entry_with_dispositions(
    '2026-12-10', 'morning', 12, 'total', '[]'::jsonb,
    jsonb_build_array(
      jsonb_build_object('customer_id', $1::uuid, 'litres', 2),
      jsonb_build_object('customer_id', $2::uuid, 'litres', 1)
    ), '[]'::jsonb, $3::timestamptz, ''
  )`, [customerId, otherCustomerId, nextVersion]);
  expect((await db.query<{ id: string; litres: string; rate: string; amount: string }>("select id, litres::text, rate::text, amount::text from milk_deliveries where customer_id=$1", [customerId])).rows)
    .toEqual([{ id: deliveryId, litres: "2.00", rate: "100.00", amount: "200.00" }]);
  expect((await db.query<{ balance: string }>("select balance::text from customer_balances where customer_id=$1", [customerId])).rows[0].balance)
    .toBe(balanceAfterClosure);

  await expect(db.query("delete from milk_deliveries where id=$1", [deliveryId]))
    .rejects.toThrow(/CUSTOMER_CLOSED_MILK_ALLOCATION/);
});

test("reopening the Khata restores the normal dated milk-sale flow", async () => {
  await db.query("select public.reopen_customer_khata($1)", [customerId]);
  const version = (await db.query<{ updated_at: string }>("select updated_at::text from milk_shifts where milk_date='2026-12-10' and shift='morning'")).rows[0].updated_at;
  const result = await db.query<{ receipt: { bill: number } }>(`select public.save_khata_milk_sale(
    '80000000-0000-4000-8000-000000000002', $1::uuid, '2026-12-10', 'morning', $2::timestamptz,
    1, 100, 0, null, null, null
  ) as receipt`, [customerId, version]);
  expect(Number(result.rows[0].receipt.bill)).toBe(100);
  expect(Number((await db.query<{ balance: string }>("select balance from customer_balances where customer_id=$1", [customerId])).rows[0].balance)).toBe(100);
});
