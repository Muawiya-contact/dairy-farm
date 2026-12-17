import { expect, test } from "vitest";
import { freshFarmDb } from "./db-fixture";

const farmDay = "2026-12-16";
const firstDay = "2023-12-17";

test("company statement handles three years of daily deliveries within the export cap", async () => {
  const db = await freshFarmDb({ farmDay, demoAccess: true });
  try {
    const customer = (await db.query<{ id: string }>(
      `insert into public.customers(name,kind,opening_date)
       values ('Company three-year statement scale','company','${firstDay}') returning id`,
    )).rows[0].id;
    await db.exec("set role anon");
    await db.query(`select public.save_company_rate_chart($1,180,'${firstDay}','[]'::jsonb)`, [customer]);
    await db.exec(`reset role;
      insert into public.milk_shifts(milk_date,shift,total_litres,mode)
        select d::date,'morning',10,'total'
        from generate_series(date '${firstDay}', date '${farmDay}', interval '1 day') d;`);
    await db.exec("alter table public.milk_deliveries disable trigger delivery_amount");
    await db.exec(`insert into public.milk_deliveries(delivery_date,shift,customer_id,litres,rate,amount,
      company_fat_percent,company_snf_percent,company_lr)
      select d::date,'morning','${customer}',1,180,0,3.5,8.5,29
      from generate_series(date '${firstDay}', date '${farmDay}', interval '1 day') d`);
    await db.exec("alter table public.milk_deliveries enable trigger delivery_amount");
    await db.exec("set role anon");

    const started = performance.now();
    const statement = (await db.query<{ value: { deliveries: unknown[]; totals: { litres: number } } }>(
      `select public.company_statement($1,'${firstDay}','${farmDay}') as value`, [customer],
    )).rows[0].value;
    const elapsedMs = performance.now() - started;
    expect(statement.deliveries).toHaveLength(1096);
    expect(statement.totals.litres).toBe(1096);
    expect(elapsedMs).toBeLessThan(10_000);
    const index = (await db.query<{ exists: boolean }>(
      "select to_regclass('public.deliveries_cust_idx') is not null as exists",
    )).rows[0].exists;
    expect(index).toBe(true);
    const plan = (await db.query<{ plan: string }>(`explain (analyze, buffers)
      select id from public.milk_deliveries
      where customer_id = $1 and delivery_date between '${firstDay}' and '${farmDay}'`, [customer])).rows;
    expect(plan.length).toBeGreaterThan(0);
  } finally {
    await db.close();
  }
}, 90_000);
