import { afterAll, beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
let company: string;
let cash: string;
const today = "2026-12-16";

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: today, demo: true, demoAccess: true });
  company = (await db.query<{ id: string }>(
    "insert into public.customers(name,kind,opening_date) values ('Company rate QA','company','2026-10-01') returning id",
  )).rows[0].id;
  cash = (await db.query<{ id: string }>("select id from public.accounts where is_farm_cash and active limit 1")).rows[0].id;
  await db.exec(`insert into public.milk_shifts(milk_date,shift,total_litres,mode,fat_percent,snf_percent,lr)
    values ('${today}','morning',20,'total',3.50,8.50,29.00)`);
  await db.exec("set role anon");
}, 30_000);

afterAll(async () => { await db?.close(); });

test("company rate chart snapshots quality-adjusted rate without adding a Khata charge", async () => {
  await expect(db.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 1 },
    { metric: "fat_percent", min_value: 3.5, max_value: 5, adjustment_per_litre: 2 },
  ])])).rejects.toThrow(/COMPANY_RATE_BAND_OVERLAP/);
  await db.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 5.25 },
    { metric: "snf_percent", min_value: 8, max_value: 9, adjustment_per_litre: -2.5 },
  ])]);
  await db.query(`insert into public.milk_deliveries(delivery_date,shift,customer_id,litres)
    values ('${today}','morning',$1,10)`, [company]);
  const delivery = (await db.query<{ rate: string; amount: string; fat: string; snf: string; lr: string }>(
    "select rate::text,amount::text,company_fat_percent::text as fat,company_snf_percent::text as snf,company_lr::text as lr from public.milk_deliveries where customer_id=$1", [company],
  )).rows[0];
  expect(delivery).toEqual({ rate: "182.75", amount: "0.00", fat: "3.50", snf: "8.50", lr: "29.00" });
  await expect(db.query(`select public.save_company_rate_chart($1,181,'${today}','[]'::jsonb)`, [company]))
    .rejects.toThrow(/RATE_ALREADY_USED/);
  const afterRejectedEdit = (await db.query<{ count: number }>(
    "select count(*)::int as count from public.company_rate_bands b join public.customer_rates r on r.id=b.rate_id where r.customer_id=$1", [company],
  )).rows[0];
  expect(afterRejectedEdit.count).toBe(2);
  await db.query(`update public.milk_shifts set fat_percent=4.50 where milk_date='${today}' and shift='morning'`);
  expect((await db.query<{ rate: string; fat: string }>(
    "select rate::text,company_fat_percent::text as fat from public.milk_deliveries where customer_id=$1", [company],
  )).rows[0]).toEqual({ rate: "182.75", fat: "3.50" });
  await db.query("update public.milk_deliveries set litres=11,company_fat_percent=1 where customer_id=$1", [company]);
  expect((await db.query<{ rate: string; litres: string; fat: string }>(
    "select rate::text,litres::text,company_fat_percent::text as fat from public.milk_deliveries where customer_id=$1", [company],
  )).rows[0]).toEqual({ rate: "182.75", litres: "11.00", fat: "3.50" });
  await db.exec(`insert into public.milk_shifts(milk_date,shift,total_litres,mode,fat_percent,snf_percent,lr)
    values ('${today}','evening',20,'total',2.50,8.50,29.00)`);
  await db.query("update public.milk_deliveries set shift='evening' where customer_id=$1", [company]);
  expect((await db.query<{ rate: string; fat: string }>(
    "select rate::text,company_fat_percent::text as fat from public.milk_deliveries where customer_id=$1", [company],
  )).rows[0]).toEqual({ rate: "177.50", fat: "2.50" });
  expect((await db.query<{ amount: string }>(
    "select amount::text from public.milk_deliveries where customer_id=$1", [company],
  )).rows[0].amount).toBe("0.00");
});

test("settlement is full-amount, account-bound, immutable, and safe to retry", async () => {
  const bill = (await db.query<{ id: string }>(`insert into public.company_bills(customer_id,from_date,to_date,litres,amount)
    values ($1,'${today}','${today}',10,1827.50) returning id`, [company])).rows[0].id;
  await expect(db.query(`insert into public.payments(customer_id,payment_date,amount,kind,method,account_id,company_bill_id)
    values ($1,'${today}',100,'payment','cash',$2,$3)`, [company, cash, bill])).rejects.toThrow(/COMPANY_BILL_PAYMENT_INVALID/);
  const first = (await db.query<{ id: string }>(`select public.settle_company_bill_once($1,'${today}',$2) as id`, [bill, cash])).rows[0].id;
  const retry = (await db.query<{ id: string }>(`select public.settle_company_bill_once($1,'${today}',$2) as id`, [bill, cash])).rows[0].id;
  expect(retry).toBe(first);
  expect((await db.query<{ count: number; total: string }>(
    "select count(*)::int as count, sum(amount)::text as total from public.payments where company_bill_id=$1", [bill],
  )).rows[0]).toEqual({ count: 1, total: "1827.50" });
  await expect(db.query("update public.company_bills set amount=1 where id=$1", [bill])).rejects.toThrow(/COMPANY_BILL_SETTLED_IMMUTABLE/);
  await expect(db.query("update public.payments set amount=1 where company_bill_id=$1", [bill])).rejects.toThrow(/COMPANY_BILL_PAYMENT_IMMUTABLE/);
  const noRateCompany = (await db.query<{ id: string }>(
    "insert into public.customers(name,kind,opening_date) values ('Company without rate','company','2026-10-01') returning id",
  )).rows[0].id;
  await expect(db.query(`insert into public.milk_deliveries(delivery_date,shift,customer_id,litres)
    values ('${today}','evening',$1,1)`, [noRateCompany])).rejects.toThrow(/COMPANY_RATE_MISSING/);
});

test("settlement refuses to collect more than the remaining company balance", async () => {
  const anotherCompany = (await db.query<{ id: string }>(
    "insert into public.customers(name,kind,opening_date) values ('Company overpayment guard','company','2026-10-01') returning id",
  )).rows[0].id;
  await db.query(`insert into public.payments(customer_id,payment_date,amount,kind,method,account_id)
    values ($1,'${today}',75,'payment','cash',$2)`, [anotherCompany, cash]);
  const bill = (await db.query<{ id: string }>(`insert into public.company_bills(customer_id,from_date,to_date,litres,amount)
    values ($1,'${today}','${today}',10,50) returning id`, [anotherCompany])).rows[0].id;
  await expect(db.query(`select public.settle_company_bill_once($1,'${today}',$2)`, [bill, cash]))
    .rejects.toThrow(/COMPANY_BILL_EXCEEDS_BALANCE/);
});
