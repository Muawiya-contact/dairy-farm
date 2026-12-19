import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

// #112 direct cash sales. Farm day = Friday 2026-12-18. Queries run as the
// demo visitor unless a test switches to the owner or a Super worker.
const today = "2026-12-18";
const owner = "11111111-1111-4111-8111-111111111111";
const worker = "22222222-2222-4222-8222-222222222222";
let db: PGlite;
let galla: string;
let bank: string;
let n = 0;
const rid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: today, demoAccess: true });
  galla = (await db.query<{ id: string }>("select id from public.accounts where is_farm_cash")).rows[0].id;
  await db.exec(`insert into public.accounts(name, kind, opening_date) values ('JazzCash', 'bank', '2026-12-01')`);
  bank = (await db.query<{ id: string }>("select id from public.accounts where name = 'JazzCash'")).rows[0].id;
  await db.exec(`
    insert into auth.users(id) values ('${owner}'), ('${worker}');
    insert into private.app_owner(user_id) values ('${owner}');
    insert into staff(id,name,phone,role,monthly_salary,joined_on) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Ali','03001234567','Gwala',0,'2026-01-01');
    insert into private.team_members (admin_id, auth_user_id, staff_id, name, phone, internal_email, pin_hash)
      values ('${owner}', '${worker}', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Ali', '+923001234567', 'assistant-1@dairyfarm.internal', '${"x".repeat(60)}');
  `);
}, 60_000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => { await db.exec("begin"); });
afterEach(async () => { await db.exec("rollback; reset role"); });

async function fails(run: () => Promise<unknown>, pattern: RegExp) {
  await db.exec("savepoint expect_error");
  try { await expect(run()).rejects.toThrow(pattern); }
  finally { await db.exec("rollback to savepoint expect_error"); }
}
/** Deferred chiller guards only run at commit, so force them inside the test transaction. */
const checkNow = () => db.exec("set constraints all immediate; set constraints all deferred");
async function production(date: string, shift: string, litres: number) {
  const version = (await db.query<{ v: string | null }>("select updated_at::text v from public.milk_shifts where milk_date = $1 and shift = $2", [date, shift])).rows[0]?.v ?? null;
  await db.query(`select public.save_milk_entry_checked($1, $2, $3, 'total', '[]', '[]'::jsonb, $4::timestamptz, '')`, [date, shift, litres, version]);
}
async function sell(litres: number, opts: { rate?: number; amount?: number; account?: string; shift?: string; date?: string; id?: string; note?: string | null } = {}) {
  const rate = opts.rate ?? 200;
  const { rows } = await db.query<{ s: Record<string, unknown> }>(
    "select public.record_milk_cash_sale($1, $2, $3, $4, $5, $6, $7, $8) s",
    [opts.id ?? rid(), opts.date ?? today, opts.shift ?? "morning", litres, rate, opts.amount ?? Math.round(litres * rate * 100) / 100, opts.account ?? galla, opts.note ?? null]);
  return rows[0].s;
}
const day = async () => (await db.query<Record<string, number>>(
  "select cash_litres::float8 cash_litres, cash_sale_amount::float8 cash_sale_amount, cash_received::float8 cash_received, allocated_litres::float8 allocated_litres, remaining_litres::float8 remaining_litres from public.milk_day_distribution_summary($1)", [today])).rows[0];
const balance = async (account: string) => (await db.query<{ b: string }>("select public.account_balance_on($1, $2)::text b", [account, today])).rows[0].b;

test("a sale saves without any customer, gets a CS number and its own row", async () => {
  await production(today, "morning", 50);
  const customersBefore = (await db.query<{ c: number }>("select count(*)::int c from public.customers")).rows[0].c;
  const sale = await sell(5.5, { amount: 1050, note: "hotel wala" });
  expect(sale).toMatchObject({ litres: 5.5, rate: 200, calculated_amount: 1100, final_amount: 1050, amount_adjusted: true, account_name: expect.any(String), source: "direct", note: "hotel wala", version: 1 });
  expect(Number(sale.sale_no)).toBeGreaterThan(0);
  expect((await db.query<{ c: number }>("select count(*)::int c from public.customers")).rows[0].c).toBe(customersBefore);
  expect((await db.query<{ c: number }>("select count(*)::int c from public.payments")).rows[0].c).toBe(0);
});

test("old bug is gone: two sales in one shift to two accounts stay separate and each account gets its own money", async () => {
  await production(today, "morning", 50);
  const gallaBefore = Number(await balance(galla));
  const bankBefore = Number(await balance(bank));
  await sell(5.5, { amount: 1100, account: galla });
  await sell(3, { amount: 600, account: bank });
  expect((await db.query<{ c: number }>("select count(*)::int c from public.milk_cash_sales where sale_date = $1 and shift = 'morning'", [today])).rows[0].c).toBe(2);
  expect(Number(await balance(galla)) - gallaBefore).toBe(1100);
  expect(Number(await balance(bank)) - bankBefore).toBe(600);
  const entry = (await db.query<{ entry_kind: string; description: string; money_in: string }>(
    "select entry_kind, description, money_in::text from public.account_entries($1) where entry_kind = 'milk_cash_sale'", [bank])).rows;
  expect(entry).toEqual([{ entry_kind: "milk_cash_sale", description: expect.stringMatching(/^Naqd doodh farokht CS-\d{4}$/), money_in: "600.00" }]);
});

test("a sale reduces chiller milk once and a void gives the milk and money back", async () => {
  await production(today, "morning", 50);
  const sale = await sell(5.5, { amount: 1050 });
  expect(await day()).toEqual({ cash_litres: 5.5, cash_sale_amount: 1050, cash_received: 1050, allocated_litres: 5.5, remaining_litres: 44.5 });
  const voided = (await db.query<{ v: Record<string, unknown> }>("select public.void_milk_cash_sale($1, 1, 'Ghalat litre') v", [sale.id])).rows[0].v;
  expect(voided).toMatchObject({ void_reason: "Ghalat litre", version: 2 });
  expect(await day()).toEqual({ cash_litres: 0, cash_sale_amount: 0, cash_received: 0, allocated_litres: 0, remaining_litres: 50 });
  expect((await db.query("select count(*)::int c from public.account_entries($1) where entry_kind = 'milk_cash_sale'", [galla])).rows[0]).toEqual({ c: 0 });
});

test("next shift opening = previous shift closing, and the daily report closing includes the sale", async () => {
  await production(today, "morning", 50);
  await production(today, "evening", 20);
  await sell(10, { shift: "morning" });
  const shifts = (await db.query(
    "select milk_shift, opening_litres::float8 opening, cash_litres::float8 cash, remaining_litres::float8 remaining from public.milk_report_distribution_shifts($1, $1) order by milk_shift desc", [today])).rows;
  expect(shifts).toEqual([
    { milk_shift: "morning", opening: 0, cash: 10, remaining: 40 },
    { milk_shift: "evening", opening: 40, cash: 0, remaining: 60 },
  ]);
  expect((await db.query("select closing_litres::float8 closing from public.milk_report_daily($1, $1)", [today])).rows[0]).toEqual({ closing: 60 });
  expect((await db.query("select cash_litres::float8 cash, cash_sale_amount::float8 amount, galla_cash_received::float8 galla from public.milk_report_distribution_daily($1, $1)", [today])).rows[0])
    .toEqual({ cash: 10, amount: 2000, galla: 2000 });
});

test("oversell is rejected with the litres left, and evening milk cannot fund a morning sale", async () => {
  await production(today, "morning", 4);
  await production(today, "evening", 30);
  await fails(() => sell(4.01, { shift: "morning" }), /MILK_CASH_SALE_EXCEEDS_AVAILABLE/);
  await db.exec("savepoint s");
  const err = await sell(6, { shift: "morning" }).catch((e: { detail?: string }) => e);
  await db.exec("rollback to savepoint s");
  expect((err as { detail?: string }).detail).toBe("4.00");
  await sell(4, { shift: "morning" });
  await sell(30, { shift: "evening" });
  await fails(() => sell(0.01, { shift: "evening" }), /MILK_CASH_SALE_EXCEEDS_AVAILABLE/);
});

test("lowering production after a sale, or a back-dated sale that empties a later shift, is blocked by the chiller guards", async () => {
  await production("2026-12-17", "evening", 10);
  await production(today, "morning", 0);
  await sell(8, { shift: "morning" }); // uses yesterday's chiller milk
  await checkNow();
  await fails(async () => { await production("2026-12-17", "evening", 5); await checkNow(); }, /MILK_(DISTRIBUTION_EXCEEDS_AVAILABLE|WITHDRAWAL_ALLOCATION_BLOCKED)/);
});

test("a shift must be saved first (0 is fine), future dates and bad shifts are rejected", async () => {
  await fails(() => sell(1, { shift: "noon" }), /MILK_CASH_SALE_SHIFT_NOT_SAVED/);
  await fails(() => sell(1, { date: "2026-12-19" }), /MILK_CASH_SALE_DATE_INVALID/);
  await fails(() => sell(1, { shift: "night" }), /MILK_CASH_SALE_SHIFT_INVALID/);
});

test("same request id returns the same sale; same id with other values is refused", async () => {
  await production(today, "morning", 50);
  const id = rid();
  const first = await sell(2, { id });
  const again = await sell(2, { id });
  expect(again.id).toBe(first.id);
  expect((await db.query("select count(*)::int c from public.milk_cash_sales")).rows[0]).toEqual({ c: 1 });
  await fails(() => sell(3, { id }), /MILK_CASH_SALE_REQUEST_REUSED/);
});

test("server computes the hisaab amount; 3 decimals and bad amounts are refused", async () => {
  await production(today, "morning", 50);
  const sale = await sell(0.33, { rate: 199.99, amount: 66 });
  expect(sale).toMatchObject({ calculated_amount: 66, final_amount: 66, amount_adjusted: false });
  await fails(() => sell(1.255), /MILK_CASH_SALE_LITRES_INVALID/);
  await fails(() => sell(1, { rate: 200.001 }), /MILK_CASH_SALE_RATE_INVALID/);
  await fails(() => sell(1, { amount: 0 }), /MILK_CASH_SALE_AMOUNT_INVALID/);
  await fails(() => sell(5001), /MILK_CASH_SALE_LITRES_INVALID/);
  await fails(() => sell(1, { note: "x".repeat(201) }), /MILK_CASH_SALE_NOTE_TOO_LONG/);
});

test("account must be active cash/bank and open on the sale date", async () => {
  await production(today, "morning", 50);
  await production("2026-12-05", "morning", 10);
  await db.exec(`insert into public.accounts(name, kind, opening_date) values ('Naya bank', 'bank', '2026-12-10'), ('Band bank', 'bank', '2026-12-01')`);
  await db.exec(`update public.accounts set active = false where name = 'Band bank'`);
  const id = async (name: string) => (await db.query<{ id: string }>("select id from public.accounts where name = $1", [name])).rows[0].id;
  await fails(async () => sell(1, { account: await id("Naya bank"), date: "2026-12-05" }), /MILK_CASH_SALE_ACCOUNT_INVALID/);
  await sell(1, { account: await id("Naya bank") });
  await fails(async () => sell(1, { account: await id("Band bank") }), /MILK_CASH_SALE_ACCOUNT_INVALID/);
});

test("period summary, financial trends and the new report include direct sales; legacy cash rows still show as Purana", async () => {
  await production(today, "morning", 50);
  await db.exec(`insert into public.customers(name, kind, opening_date) values ('Naqd', 'cash', '2026-12-01')`);
  await db.exec(`insert into public.customer_rates(customer_id, rate, effective_from) select id, 180, '2026-12-01' from public.customers where name = 'Naqd'`);
  await db.query(`select public.save_milk_entry_checked($1, 'evening', 20, 'total', '[]', jsonb_build_array(jsonb_build_object('customer_id', (select id from public.customers where name='Naqd'), 'litres', 2)), null, '')`, [today]);
  await sell(5, { amount: 1000 });
  const p = (await db.query<Record<string, string>>("select sold_litres::text, milk_income::text, cash_collected::text from public.report_period_summary($1, $1)", [today])).rows[0];
  expect(p).toEqual({ sold_litres: "7.00", milk_income: "1360.00", cash_collected: "1360.00" });
  const t = (await db.query<Record<string, string>>("select milk_income::text, customer_collections::text as collections from public.financial_report_trends($1, $1)", [today])).rows[0];
  expect(t).toEqual({ milk_income: "1360.00", collections: "1360.00" });
  const page = (await db.query<{ p: { rows: { source: string; final_amount: number; sale_no: number | null }[]; total_count: number } }>(
    "select public.milk_cash_sales_page($1, $1) p", [today])).rows[0].p;
  expect(page.total_count).toBe(2);
  expect(page.rows.map((row) => [row.source, row.final_amount]).sort()).toEqual([["direct", 1000], ["legacy", 360]]);
  const summary = (await db.query<{ s: Record<string, unknown> }>("select public.milk_cash_sale_summary($1, $1) s", [today])).rows[0].s;
  expect(summary).toMatchObject({ litres: 7, amount: 1360, voided_count: 0 });
  expect((await db.query("select first_date::text from public.milk_report_date_bounds()")).rows[0]).toEqual({ first_date: today });
});

test("closed month blocks recording and voiding", async () => {
  await production(today, "morning", 50);
  const sale = await sell(1);
  await db.exec("insert into public.month_locks(month, note) values ('2026-12-01', 'QA lock')");
  await fails(() => sell(1), /MONTH_LOCKED/);
  await fails(() => db.query("select public.void_milk_cash_sale($1, 1, 'Ghalat litre')", [sale.id]), /MONTH_LOCKED/);
});

test("void rules: reason, stale version, twice, and rows can never be edited or deleted", async () => {
  await production(today, "morning", 50);
  const sale = await sell(2);
  await fails(() => db.query("select public.void_milk_cash_sale($1, 1, 'no')", [sale.id]), /MILK_CASH_SALE_REASON_REQUIRED/);
  await fails(() => db.query("select public.void_milk_cash_sale($1, 9, 'Ghalat litre')", [sale.id]), /MILK_CASH_SALE_STALE/);
  await db.query("select public.void_milk_cash_sale($1, 1, 'Ghalat litre')", [sale.id]);
  await fails(() => db.query("select public.void_milk_cash_sale($1, 2, 'Ghalat litre')", [sale.id]), /MILK_CASH_SALE_ALREADY_VOIDED/);
  await fails(() => db.query("select public.void_milk_cash_sale(gen_random_uuid(), 1, 'Ghalat litre')"), /MILK_CASH_SALE_NOT_FOUND/);
  await fails(() => db.query("update public.milk_cash_sales set final_amount = 1 where id = $1", [sale.id]), /MILK_CASH_SALE_IMMUTABLE/);
  await fails(() => db.query("delete from public.milk_cash_sales where id = $1", [sale.id]), /MILK_CASH_SALE_IMMUTABLE/);
});

test("permissions: Super worker records with milk.create but cannot void without milk.delete; no direct table writes", async () => {
  await production(today, "morning", 50);
  await db.exec(`update private.super_worker_access set permissions = permissions || '{"milk.view":true,"milk.create":true,"milk.delete":false}'::jsonb where id = 1`);
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${worker}'`);
  const sale = await sell(1);
  await fails(() => db.query("select public.void_milk_cash_sale($1, 1, 'Ghalat litre')", [sale.id]), /MILK_CASH_SALE_NOT_ALLOWED/);
  await fails(() => db.query(`insert into public.milk_cash_sales(sale_date, shift, litres, rate, calculated_amount, final_amount, account_id, request_id)
    values ($1, 'morning', 1, 1, 1, 1, $2, gen_random_uuid())`, [today, galla]), /permission denied/);
  expect((await db.query("select count(*)::int c from public.milk_cash_sales")).rows[0]).toEqual({ c: 1 });
  await db.exec(`reset role; update private.super_worker_access set permissions = permissions || '{"milk.view":false,"milk.create":false}'::jsonb where id = 1; set role authenticated; set request.jwt.claim.sub = '${worker}'`);
  await fails(() => sell(1), /MILK_CASH_SALE_NOT_ALLOWED/);
  expect((await db.query("select count(*)::int c from public.milk_cash_sales")).rows[0]).toEqual({ c: 0 }); // RLS hides rows without milk.view
  await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${owner}'`);
  await db.query("select public.void_milk_cash_sale($1, 1, 'Ghalat litre')", [sale.id]);
});
