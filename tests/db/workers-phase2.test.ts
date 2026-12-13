import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createStorageFixture } from "./db-fixture";

let db: PGlite;
let staffId: string;
let accountId: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users (id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`);
  await createStorageFixture(db);
  const dir = resolve("supabase/migrations");
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql")).sort()) await db.exec(readFileSync(resolve(dir, file), "utf8"));
  await db.exec(readFileSync(resolve("supabase/seed/dev-demo.sql"), "utf8"));
  accountId = (await db.query<{ id: string }>("select id from accounts where is_farm_cash")).rows[0].id;
  staffId = (await db.query<{ id: string }>("insert into staff(name, monthly_salary) values ('Phase two worker', 1000) returning id")).rows[0].id;
  await db.query("insert into salary_periods(staff_id, salary_month, agreed_amount) values ($1, date_trunc('month', farm_today())::date, 1000)", [staffId]);
}, 30_000);

afterAll(async () => { await db?.close(); });

describe("worker profile financial ledger", () => {
  it("accepts a valid private worker photo path", async () => {
    const path = `${staffId}/11111111-1111-4111-8111-111111111111.png`;
    await db.query("update staff set photo_path = $1 where id = $2", [path, staffId]);
    expect((await db.query<{ photo_path: string }>("select photo_path from staff where id = $1", [staffId])).rows[0].photo_path).toBe(path);
  });

  it("accepts valid front and back CNIC JPG/PNG paths", async () => {
    const front = `${staffId}/front-11111111-1111-4111-8111-111111111111.jpg`;
    const back = `${staffId}/back-22222222-2222-4222-8222-222222222222.png`;
    await db.query(
      "insert into staff_private(staff_id, cnic_front_path, cnic_back_path) values ($1, $2, $3)",
      [staffId, front, back],
    );
    expect(
      (await db.query<{ cnic_front_path: string; cnic_back_path: string }>(
        "select cnic_front_path, cnic_back_path from staff_private where staff_id = $1",
        [staffId],
      )).rows[0],
    ).toEqual({ cnic_front_path: front, cnic_back_path: back });
  });

  it("rejects a CNIC image path outside the uploader format", async () => {
    await expect(
      db.query(
        "insert into staff_private(staff_id, cnic_front_path) values ($1, $2)",
        [staffId, `${staffId}/front-not-a-uuid.jpg`],
      ),
    ).rejects.toThrow(/staff_private_front_path_check/);
  });

  it("keeps loans out of profit/loss and records bonuses once as farm expense", async () => {
    const balanceBefore = Number((await db.query<{ balance: string }>("select account_balance_on($1, farm_today()) balance", [accountId])).rows[0].balance);
    const pnlBefore = Number((await db.query<{ farm_expenses: string }>("select farm_expenses from pnl_month(farm_today())")).rows[0].farm_expenses);
    await db.query("select record_staff_transaction($1,$2,'loan',250,farm_today(),$3,null,'Emergency')", ["11111111-1111-4111-8111-111111111111", staffId, accountId]);
    await db.query("select record_staff_transaction($1,$2,'loan_cash_repayment',100,farm_today(),$3,null,null)", ["22222222-2222-4222-8222-222222222222", staffId, accountId]);
    await db.query("select record_staff_transaction($1,$2,'bonus',50,farm_today(),$3,null,'Good work')", ["33333333-3333-4333-8333-333333333333", staffId, accountId]);
    const balanceAfter = Number((await db.query<{ balance: string }>("select account_balance_on($1, farm_today()) balance", [accountId])).rows[0].balance);
    const pnlAfter = Number((await db.query<{ farm_expenses: string }>("select farm_expenses from pnl_month(farm_today())")).rows[0].farm_expenses);
    expect(balanceAfter - balanceBefore).toBe(-200);
    expect(pnlAfter - pnlBefore).toBe(50);
    expect((await db.query("select kind from staff_transactions where staff_id = $1 order by kind", [staffId])).rows).toEqual([{ kind: "bonus" }, { kind: "loan" }, { kind: "loan_cash_repayment" }]);
  });

  it("prevents repayments and salary cuts beyond their valid limits", async () => {
    await expect(db.query("select record_staff_transaction($1,$2,'loan_cash_repayment',151,farm_today(),$3,null,null)", ["44444444-4444-4444-8444-444444444444", staffId, accountId])).rejects.toThrow(/STAFF_LOAN_OVER_REPAID/);
    await expect(db.query("select record_staff_transaction($1,$2,'deduction',1001,farm_today(),null,date_trunc('month', farm_today())::date,'Absent')", ["55555555-5555-4555-8555-555555555555", staffId])).rejects.toThrow(/STAFF_SALARY_DUE_EXCEEDED/);
  });
});
