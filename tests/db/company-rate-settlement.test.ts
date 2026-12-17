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
    { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: -180 },
  ])])).rejects.toThrow(/COMPANY_RATE_RESULT_INVALID/);
  await expect(db.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: 3, max_value: 16, adjustment_per_litre: 1 },
  ])])).rejects.toThrow(/COMPANY_RATE_BAND_INVALID/);
  await expect(db.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 1.001 },
  ])])).rejects.toThrow(/COMPANY_RATE_BAND_PRECISION/);
  await expect(db.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: -1, max_value: 4, adjustment_per_litre: 1 },
  ])])).rejects.toThrow(/COMPANY_RATE_BAND_INVALID/);
  await expect(db.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 1 },
    { metric: "fat_percent", min_value: 3.5, max_value: 5, adjustment_per_litre: 2 },
  ])])).rejects.toThrow(/COMPANY_RATE_BAND_OVERLAP/);
  await db.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 5.25 },
    { metric: "snf_percent", min_value: 8, max_value: 9, adjustment_per_litre: -2.5 },
  ])]);
  await db.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 5.25 },
    { metric: "snf_percent", min_value: 8, max_value: 9, adjustment_per_litre: -2.5 },
  ])]);
  expect((await db.query<{ count: number }>("select count(*)::int as count from public.company_rate_bands b join public.customer_rates r on r.id=b.rate_id where r.customer_id=$1", [company])).rows[0].count).toBe(2);
  await db.query(`insert into public.milk_deliveries(delivery_date,shift,customer_id,litres)
    values ('${today}','morning',$1,10)`, [company]);
  const delivery = (await db.query<{ rate: string; amount: string; fat: string; snf: string; lr: string }>(
    "select rate::text,amount::text,company_fat_percent::text as fat,company_snf_percent::text as snf,company_lr::text as lr from public.milk_deliveries where customer_id=$1", [company],
  )).rows[0];
  expect(delivery).toEqual({ rate: "182.75", amount: "0.00", fat: "3.50", snf: "8.50", lr: "29.00" });
  await db.query(`select public.save_company_rate_chart($1,180,'2026-12-17',$2::jsonb)`, [company, JSON.stringify([
    { metric: "fat_percent", min_value: 14, max_value: 15, adjustment_per_litre: 3 },
  ])]);
  expect((await db.query<{ rate: string }>(`select public.company_rate_on_values($1,'2026-12-17',15,8,29)::text as rate`, [company])).rows[0].rate).toBe("183.00");
  await expect(db.query(`select public.save_company_rate_chart($1,181,'${today}','[]'::jsonb)`, [company]))
    .rejects.toThrow(/RATE_ALREADY_USED/);
  const afterRejectedEdit = (await db.query<{ count: number }>(
    "select count(*)::int as count from public.company_rate_bands b join public.customer_rates r on r.id=b.rate_id where r.customer_id=$1", [company],
  )).rows[0];
  expect(afterRejectedEdit.count).toBe(3);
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
  const statement = (await db.query<{ value: { deliveries: { net: number }[]; totals: { calculatedNet: number; gross: number; qualityAdjustment: number } } }>(
    `select public.company_statement($1,'${today}','${today}') as value`, [company],
  )).rows[0].value;
  expect(statement.deliveries).toHaveLength(1);
  expect(statement.totals).toMatchObject({ calculatedNet: 1952.5, gross: 1980, qualityAdjustment: -27.5 });
  expect(statement.totals.calculatedNet).toBe(statement.deliveries.reduce((sum, row) => sum + row.net, 0));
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
  await expect(db.query("delete from public.payments where company_bill_id=$1", [bill])).rejects.toThrow(/PAYMENT_REASON_REQUIRED/);
  await db.query("select public.void_manual_payment($1,1,'Wrong account')", [first]);
  expect((await db.query("select id from public.payments where company_bill_id=$1", [bill])).rows).toEqual([]);
  await db.exec("reset role");
  expect((await db.query<{ payment_id: string | null }>("select payment_id from private.company_bill_settlement_audit where bill_id=$1", [bill])).rows)
    .toEqual([{ payment_id: null }]);
  await db.exec("set role anon");
  const settledAgain = (await db.query<{ id: string }>(`select public.settle_company_bill_once($1,'${today}',$2) as id`, [bill, cash])).rows[0].id;
  expect(settledAgain).not.toBe(first);
  await db.exec("reset role");
  expect((await db.query<{ count: number; audits: number }>(`select
    (select count(*)::int from public.payments where company_bill_id=$1) as count,
    (select count(*)::int from private.company_bill_settlement_audit where bill_id=$1) as audits`, [bill])).rows[0])
    .toEqual({ count: 1, audits: 2 });
  await db.exec("set role anon");
  const otherCompany = (await db.query<{ id: string }>("insert into public.customers(name,kind,opening_date) values ('Ordinary payment customer','company','2026-10-01') returning id")).rows[0].id;
  const ordinaryPayment = (await db.query<{ id: string }>(`insert into public.payments(customer_id,payment_date,amount,kind,method,account_id)
    values ($1,'${today}',1,'payment','cash',$2) returning id`, [otherCompany, cash])).rows[0].id;
  await expect(db.query("update public.payments set company_bill_id=$1 where id=$2", [bill, ordinaryPayment]))
    .rejects.toThrow(/COMPANY_BILL_PAYMENT_IMMUTABLE/);
  const noRateCompany = (await db.query<{ id: string }>(
    "insert into public.customers(name,kind,opening_date) values ('Company without rate','company','2026-10-01') returning id",
  )).rows[0].id;
  const noRateDelivery = (await db.query<{ id: string }>(`insert into public.milk_deliveries(delivery_date,shift,customer_id,litres)
    values ('${today}','evening',$1,1) returning id`, [noRateCompany])).rows[0].id;
  await db.query("update public.milk_deliveries set litres=2 where id=$1", [noRateDelivery]);
  expect((await db.query<{ rate: string | null; fat: string | null }>("select rate::text,company_fat_percent::text as fat from public.milk_deliveries where id=$1", [noRateDelivery])).rows[0])
    .toEqual({ rate: null, fat: null });
  const saved = (await db.query<{ result: { backfilled_count: number; locked_skipped_count: number } }>(
    `select public.save_company_rate_chart($1,180,'${today}','[]'::jsonb) as result`, [noRateCompany],
  )).rows[0].result;
  expect(saved).toMatchObject({ backfilled_count: 1, locked_skipped_count: 0 });
  const newDelivery = (await db.query<{ id: string }>(`insert into public.milk_deliveries(delivery_date,shift,customer_id,litres)
    values ('${today}','morning',$1,1) returning id`, [noRateCompany])).rows[0].id;
  expect((await db.query<{ rate: string | null }>("select rate::text from public.milk_deliveries where id=$1", [newDelivery])).rows[0].rate).toBe("180.00");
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

test("chart backfill skips locked-month rows and reports the skipped count", async () => {
  const lockedCompany = (await db.query<{ id: string }>("insert into public.customers(name,kind,opening_date) values ('Locked backfill QA','company','2026-10-01') returning id")).rows[0].id;
  const slot = (await db.query<{ day: string; shift: string }>(`select d::date::text as day, s.shift from generate_series(date '2026-12-01', date '2026-12-16', interval '1 day') d
    cross join (values ('morning'),('noon'),('evening')) as s(shift)
    where not exists (select 1 from public.milk_shifts ms where ms.milk_date=d::date and ms.shift=s.shift) limit 1`)).rows[0];
  await db.query(`insert into public.milk_shifts(milk_date,shift,total_litres,mode) values ($1,$2,10,'total')`, [slot.day, slot.shift]);
  const delivery = (await db.query<{ id: string }>("insert into public.milk_deliveries(delivery_date,shift,customer_id,litres) values ($1,$2,$3,1) returning id", [slot.day, slot.shift, lockedCompany])).rows[0].id;
  await db.exec("reset role; insert into public.month_locks(month,note) values ('2026-12-01','locked backfill QA'); set role anon");
  const result = (await db.query<{ result: { backfilled_count: number; locked_skipped_count: number } }>(
    `select public.save_company_rate_chart($1,180,'2026-11-01','[]'::jsonb) as result`, [lockedCompany],
  )).rows[0].result;
  expect(result).toMatchObject({ backfilled_count: 0, locked_skipped_count: 1 });
  expect((await db.query<{ rate: string | null }>("select rate::text from public.milk_deliveries where id=$1", [delivery])).rows[0].rate).toBeNull();
  await db.exec("reset role; delete from public.month_locks where month='2026-12-01'; set role anon");
});

test("owner RPCs work while a Super worker with customers.edit is denied by RPC and RLS", async () => {
  const accessDb = await freshFarmDb({ farmDay: today, demoAccess: true });
  const owner = "8e87e191-2089-46a2-8c8c-000000000001";
  const worker = "8e87e191-2089-46a2-8c8c-000000000002";
  const staff = "8e87e191-2089-46a2-8c8c-000000000003";
  try {
    const target = (await accessDb.query<{ id: string }>(
      "insert into public.customers(name,kind,opening_date) values ('Company permission QA','company','2026-10-01') returning id",
    )).rows[0].id;
    await accessDb.exec("set role anon");
    await accessDb.query(`select public.save_company_rate_chart($1,180,'${today}',$2::jsonb)`, [target, JSON.stringify([
      { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 2 },
    ])]);
    const rateId = (await accessDb.query<{ id: string }>("select id from public.customer_rates where customer_id=$1", [target])).rows[0].id;
    const bill = (await accessDb.query<{ id: string }>(`insert into public.company_bills(customer_id,from_date,to_date,litres,amount)
      values ($1,'${today}','${today}',1,1) returning id`, [target])).rows[0].id;
    const account = (await accessDb.query<{ id: string }>("select id from public.accounts where is_farm_cash and active limit 1")).rows[0].id;
    await accessDb.exec(`reset role;
      insert into auth.users(id) values ('${owner}'), ('${worker}');
      insert into private.app_owner(user_id) values ('${owner}');
      insert into staff(id,name,phone,role,monthly_salary,joined_on)
        values ('${staff}','Synthetic Worker','03001234567','Mulazim',0,farm_today());
      insert into private.team_members (admin_id,auth_user_id,staff_id,name,phone,internal_email,pin_hash,permissions)
        values ('${owner}','${worker}','${staff}','Synthetic Worker','+923001234567','rate-qa@dairyfarm.internal',repeat('x',60),
          jsonb_set(private.standard_assistant_permissions(), array['customers.edit'], 'true'::jsonb));
      set role authenticated;
      set request.jwt.claim.sub = '${owner}';
      select public.set_super_worker_access(
        jsonb_set(jsonb_set((select permissions from public.super_worker_access_for_admin()), array['customers.view'], 'true'::jsonb),
          array['customers.edit'], 'true'::jsonb), 1
      );
      set request.jwt.claim.sub = '${worker}';`);
    expect((await accessDb.query<{ allowed: boolean }>("select private.has_farm_permission('customers.edit') as allowed")).rows)
      .toEqual([{ allowed: true }]);
    expect((await accessDb.query("select id from public.company_rate_bands")).rows).toEqual([]);
    await expect(accessDb.query(`insert into public.company_rate_bands(rate_id,metric,min_value,max_value,adjustment_per_litre)
      values ($1,'snf_percent',8,9,1)`, [rateId]))
      .rejects.toThrow(/COMPANY_RATE_NOT_FOUND/);
    await expect(accessDb.query(`select public.save_company_rate_chart($1,180,'${today}','[]'::jsonb)`, [target]))
      .rejects.toThrow(/NOT_ALLOWED/);
    await expect(accessDb.query(`select public.company_statement($1,'${today}','${today}')`, [target]))
      .rejects.toThrow(/NOT_ALLOWED/);
    await expect(accessDb.query(`select public.settle_company_bill_once($1,'${today}',$2)`, [bill, account]))
      .rejects.toThrow(/NOT_ALLOWED/);
    await expect(accessDb.query(`select public.reprice_company_deliveries($1,'${today}','${today}','Worker must not reprice')`, [target]))
      .rejects.toThrow(/NOT_ALLOWED/);

    await accessDb.exec(`set request.jwt.claim.sub = '${owner}'`);
    expect((await accessDb.query<{ bands: number }>("select count(*)::int as bands from public.company_rate_bands")).rows[0].bands).toBe(1);
    expect((await accessDb.query<{ statement: { deliveries: unknown[]; bills: { status: string }[] } }>(
      `select public.company_statement($1,'${today}','${today}') as statement`, [target],
    )).rows[0].statement).toMatchObject({ deliveries: [], bills: [{ status: "unpaid" }] });
    expect((await accessDb.query<{ changed: number }>(
      `select public.reprice_company_deliveries($1,'${today}','${today}','No deliveries to update') as changed`, [target],
    )).rows[0].changed).toBe(0);
    expect((await accessDb.query<{ payment: string }>(
      `select public.settle_company_bill_once($1,'${today}',$2) as payment`, [bill, account],
    )).rows[0].payment).toMatch(/^[0-9a-f-]{36}$/);
  } finally {
    await accessDb.close();
  }
});

test("reprice applies later shift quality once, audits changes, and blocks settled or locked ranges", async () => {
  const dbCompany = (await db.query<{ id: string }>("insert into public.customers(name,kind,opening_date) values ('Reprice quality QA','company','2026-10-01') returning id")).rows[0].id;
  const day = (await db.query<{ day: string }>(`select d::date::text as day from generate_series(date '2026-10-01', date '2026-12-15', interval '1 day') d
    where not exists (select 1 from public.milk_shifts s where s.milk_date=d::date and s.shift='noon') order by d desc limit 1`)).rows[0].day;
  await db.query(`insert into public.milk_shifts(milk_date,shift,total_litres,mode,fat_percent,snf_percent,lr)
    values ($1,'noon',10,'total',null,null,null)`, [day]);
  await db.query(`select public.save_company_rate_chart($1,180,'${day}',$2::jsonb)`, [dbCompany, JSON.stringify([
    { metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 5 },
  ])]);
  const delivery = (await db.query<{ id: string }>(`insert into public.milk_deliveries(delivery_date,shift,customer_id,litres)
    values ($2,'noon',$1,2) returning id`, [dbCompany, day])).rows[0].id;
  await db.query(`update public.milk_shifts set fat_percent=3.5,snf_percent=8.5,lr=29 where milk_date=$1 and shift='noon'`, [day]);
  expect((await db.query<{ count: number }>(`select public.reprice_company_deliveries($1,'${day}','${day}','Late quality entry') as count`, [dbCompany])).rows[0].count).toBe(1);
  expect((await db.query<{ rate: string; fat: string }>("select rate::text,company_fat_percent::text as fat from public.milk_deliveries where id=$1", [delivery])).rows[0])
    .toEqual({ rate: "185.00", fat: "3.50" });
  await db.exec("reset role");
  expect((await db.query<{ count: number }>("select count(*)::int as count from private.company_delivery_reprice_audit where delivery_id=$1", [delivery])).rows[0].count).toBe(1);
  await db.exec("set role anon");
  expect((await db.query<{ count: number }>(`select public.reprice_company_deliveries($1,'${day}','${day}','Late quality entry') as count`, [dbCompany])).rows[0].count).toBe(0);

  const bill = (await db.query<{ id: string }>(`insert into public.company_bills(customer_id,from_date,to_date,litres,amount)
    values ($1,'${day}','${day}',2,370) returning id`, [dbCompany])).rows[0].id;
  await db.query(`select public.settle_company_bill_once($1,'${today}',$2)`, [bill, cash]);
  const statement = (await db.query<{ value: { totals: { billNet: number; paid: number; outstanding: number }; bills: { status: string }[] } }>(
    `select public.company_statement($1,'${day}','${today}') as value`, [dbCompany],
  )).rows[0].value;
  expect(statement.totals).toMatchObject({ billNet: 370, paid: 370, outstanding: 0 });
  expect(statement.bills).toMatchObject([{ status: "paid" }]);
  await expect(db.query(`select public.reprice_company_deliveries($1,'${day}','${day}','Correction after settlement')`, [dbCompany]))
    .rejects.toThrow(/COMPANY_REPRICE_SETTLED_BILL/);
  await db.exec("reset role; insert into public.month_locks(month,note) values ('2026-12-01','company rate QA'); set role anon");
  await expect(db.query(`select public.reprice_company_deliveries($1,'${day}','${day}','Month closed check')`, [dbCompany]))
    .rejects.toThrow(/COMPANY_REPRICE_MONTH_LOCKED/);
  await db.exec("reset role; delete from public.month_locks where month='2026-12-01'; set role anon");
});
