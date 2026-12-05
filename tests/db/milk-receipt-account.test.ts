import { afterAll, beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
let customerId: string;
let bankAccountId: string;
let otherAccountId: string;
let receiptId: string;

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-10-20", demoAccess: true });
  await db.exec(
    "insert into customers(name, kind, opening_date) values ('Cash buyer', 'cash', '2026-10-01'); " +
    "insert into accounts(name, kind, opening_date) values ('JazzCash test', 'bank', '2026-10-01'), ('EasyPaisa test', 'bank', '2026-10-01');",
  );
  customerId = (await db.query<{ id: string }>("select id from customers where name='Cash buyer'")).rows[0].id;
  bankAccountId = (await db.query<{ id: string }>("select id from accounts where name='JazzCash test'")).rows[0].id;
  otherAccountId = (await db.query<{ id: string }>("select id from accounts where name='EasyPaisa test'")).rows[0].id;
}, 30_000);

afterAll(async () => { await db?.close(); });

test("cash sale stores a custom six-decimal rate and posts its exact amount to the selected account", async () => {
  const deliveries = JSON.stringify([{ customer_id: customerId, litres: 4, rate: 50.06, amount_override: 200.25, receipt_account_id: bankAccountId }]);
  await db.query("select public.save_milk_entry_with_dispositions('2026-10-20','morning',10,'total','[]'::jsonb,$1::jsonb,'[]'::jsonb,null,'')", [deliveries]);
  const delivery = (await db.query<{ rate: string; amount: string; amount_override: string; receipt_account_id: string }>(
    "select rate::text, amount::text, amount_override::text, receipt_account_id from milk_deliveries where customer_id=$1", [customerId],
  )).rows[0];
  expect(delivery).toEqual({ rate: "50.06", amount: "200.25", amount_override: "200.25", receipt_account_id: bankAccountId });
  const payment = (await db.query<{ id: string; amount: string; method: string; account_id: string }>(
    "select id, amount::text, method, account_id from payments where customer_id=$1", [customerId],
  )).rows[0];
  expect(payment).toMatchObject({ amount: "200.25", method: "bank", account_id: bankAccountId });
  receiptId = payment.id;
});

test("cash correction changes the selected account and amount without duplicating its receipt", async () => {
  await db.query("update milk_deliveries set rate=60, amount_override=null, receipt_account_id=$2 where customer_id=$1", [customerId, otherAccountId]);
  const payment = (await db.query<{ id: string; amount: string; method: string; account_id: string }>(
    "select id, amount::text, method, account_id from payments where customer_id=$1", [customerId],
  )).rows[0];
  expect(payment).toEqual({ id: receiptId, amount: "240.00", method: "bank", account_id: otherAccountId });
  expect((await db.query("select count(*)::int as count from payments where customer_id=$1", [customerId])).rows[0]).toEqual({ count: 1 });
});

test("cash sale rejects an inactive account and rolls back the whole shift save", async () => {
  await db.query("update accounts set active=false where id=$1", [bankAccountId]);
  const deliveries = JSON.stringify([{ customer_id: customerId, litres: 2, rate: 75, receipt_account_id: bankAccountId }]);
  await expect(db.query("select public.save_milk_entry_with_dispositions('2026-10-20','evening',2,'total','[]'::jsonb,$1::jsonb,'[]'::jsonb,null,'')", [deliveries]))
    .rejects.toThrow(/MILK_RECEIPT_ACCOUNT_INVALID/);
  expect((await db.query("select amount::text from payments where id=$1", [receiptId])).rows[0]).toEqual({ amount: "240.00" });
  expect((await db.query("select count(*)::int as count from milk_shifts where milk_date='2026-10-20' and shift='evening'")).rows[0]).toEqual({ count: 0 });
});
