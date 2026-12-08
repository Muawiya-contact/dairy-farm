import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
let account: string;
const date = "2026-12-09";

type Receipt = { updated_at: string; status: string; bill: number; received: number; outstanding: number; advance_balance: number; advance_adjusted: number };

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: date, demoAccess: true });
  await db.exec(`insert into milk_shifts(milk_date, shift, mode, total_litres) values ('${date}', 'morning', 'total', 100)`);
  account = (await db.query<{ id: string }>("select id from accounts where is_farm_cash")).rows[0].id;
}, 30_000);
afterAll(async () => { await db?.close(); });

async function customer(name: string) {
  return (await db.query<{ id: string }>(
    "insert into customers(name, kind, opening_date) values ($1, 'regular', '2026-12-01') returning id",
    [name],
  )).rows[0].id;
}

async function version() {
  return (await db.query<{ version: string }>("select updated_at::text as version from milk_shifts where milk_date=$1 and shift='morning'", [date])).rows[0].version;
}

async function sale({ id = randomUUID(), buyer, received, rate = 100, advance = null, litres = 10,
  at, to = account }: { id?: string; buyer: string; received: number; rate?: number; advance?: number | null; litres?: number; at: string; to?: string }) {
  return (await db.query<{ receipt: Receipt }>(
    "select save_khata_milk_sale($1,$2,$3,'morning',$4,$5,$6,$7,$8,$3,$9) as receipt",
    [id, buyer, date, at, litres, rate, received, received > 0 ? to : null, advance],
  )).rows[0].receipt;
}

test("partial, exact and advance payments post once and use the same balances as Khata", async () => {
  for (const [name, rate, received, bill, outstanding, credit, status] of [
    ["Partial", 100, 800, 1000, 200, 0, "partial"],
    ["Exact", 100, 1000, 1000, 0, 0, "paid"],
    ["Extra", 90, 1000, 900, 0, 100, "advance"],
  ] as const) {
    const buyer = await customer(name);
    const request = { id: randomUUID(), buyer, received, rate, at: await version() };
    const receipt = await sale(request);
    expect(receipt).toMatchObject({ bill, received, outstanding, advance_balance: credit, status });
    expect(await sale(request)).toEqual(receipt);
    expect((await db.query("select amount::numeric as amount from payments where customer_id=$1", [buyer])).rows).toEqual([{ amount: received.toFixed(2) }]);
    expect((await db.query("select balance::text as balance from customer_balances where customer_id=$1", [buyer])).rows)
      .toEqual([{ balance: (outstanding - credit).toFixed(2) }]);
    if (credit) {
      await expect(sale({ buyer, received: 0, rate, litres: 5, advance: 101, at: receipt.updated_at })).rejects.toThrow("KHATA_ADVANCE_CHANGED");
      expect(await sale({ buyer, received: 350, rate, litres: 5, at: receipt.updated_at })).toMatchObject({
        bill: 450, previous_advance: 100, advance_adjusted: 100, outstanding: 0, advance_balance: 0, status: "paid",
      });
    }
  }
});

test("a bad receiving account or stale shift rolls the sale back", async () => {
  const buyer = await customer("Rollback");
  const at = await version();
  await expect(sale({ buyer, received: 800, at, to: randomUUID() })).rejects.toThrow("PAYMENT_ACCOUNT_REQUIRED");
  expect(await version()).toBe(at);
  await expect(sale({ buyer, received: 800, at: "2026-12-09T00:00:00.000Z" })).rejects.toThrow("MILK_STALE");
  const { rows } = await db.query("select count(*)::int as count from milk_deliveries where customer_id=$1", [buyer]);
  expect(rows).toEqual([{ count: 0 }]);
});

test("demo can read receipts and has no direct write grant", async () => {
  await db.exec("set role anon");
  try {
    expect((await db.query("select count(*)::int as count from khata_milk_receipts")).rows).toEqual([{ count: 4 }]);
    await expect(db.exec("delete from khata_milk_receipts")).rejects.toThrow(/permission denied/i);
  } finally { await db.exec("reset role"); }
});

test("standalone collection reduces outstanding and preserves the issued receipt after a correction", async () => {
  const buyer = await customer("Independent collection");
  await sale({ buyer, received: 0, litres: 5, at: await version() });
  const payment = randomUUID();
  await db.query("insert into payments(id,customer_id,payment_date,amount,kind,method,account_id) values ($1,$2,$3,300,'payment','cash',$4)", [payment, buyer, date, account]);
  expect((await db.query("select before_balance::text, after_balance::text from khata_payment_receipts where id=$1", [payment])).rows)
    .toEqual([{ before_balance: "500.00", after_balance: "200.00" }]);
  await db.query("select correct_manual_payment($1,1,$2,250,'cash',$3,'Raqam durust ki')", [payment, date, account]);
  expect((await db.query("select balance::text from customer_balances where customer_id=$1", [buyer])).rows).toEqual([{ balance: "250.00" }]);
  expect((await db.query("select amount::text from khata_payment_receipts where id=$1", [payment])).rows).toEqual([{ amount: "300.00" }]);
  expect((await db.query("select outstanding::text, advance::text, received::text from khata_collection_summary($1)", [date])).rows)
    .toEqual([{ outstanding: "450.00", advance: "0.00", received: "3400.00" }]);
});
