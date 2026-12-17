import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

const owner = "11111111-1111-4111-8111-111111111111";
const worker = "22222222-2222-4222-8222-222222222222";
const superWorker = "33333333-3333-4333-8333-333333333333";
let db: PGlite;
let animal: string;
let account: string;
let category: string;

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-12-31", demoAccess: true });
  animal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values('MASTITIS-104','2025-01-01','milking') returning id`)).rows[0].id;
  account = (await db.query<{ id: string }>("select id from accounts where is_farm_cash")).rows[0].id;
  category = (await db.query<{ id: string }>("select id from expense_categories where name='Dawai / vet'")).rows[0].id;
  await db.query("update accounts set opening_date='2025-01-01' where id=$1", [account]);
}, 120_000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec(`reset role; reset request.jwt.claim.sub;
    delete from month_locks;
    truncate public.health_events, public.expenses, public.milk_withdrawal_periods,
      public.milk_withdrawal_audit, public.mastitis_cases, public.mastitis_case_quarters,
      private.mastitis_case_revisions, private.mastitis_repeat_alert_seen cascade;
    delete from public.animals where tag like 'MASTITIS-%' and id <> '${animal}';
    update settings set mastitis_repeat_window_days=30 where id=1;
  `);
});

async function setOwner() {
  await db.exec(`insert into auth.users(id) values('${owner}') on conflict do nothing;
    insert into private.app_owner(singleton,user_id) values(true,'${owner}')
      on conflict(singleton) do update set user_id=excluded.user_id;
    set role authenticated; set request.jwt.claim.sub='${owner}';`);
}

async function newAnimal(tag: string) {
  return (await db.query<{ id: string }>("insert into animals(tag,arrival_date,milking_status) values($1,'2025-01-01','milking') returning id", [tag])).rows[0].id;
}

type CaseInput = {
  requestId?: string; animalId?: string; date?: string; scope?: string; quarters?: unknown[];
  details?: Record<string, unknown>; cost?: number; categoryId?: string | null; accountId?: string | null;
  holdStart?: string | null; holdUntil?: string | null;
};

async function record(input: CaseInput = {}) {
  const { rows } = await db.query<{ id: string }>(`select public.record_mastitis_case(
    $1::uuid,$2::uuid,$3::date,$4::text,$5::jsonb,$6::jsonb,$7::numeric,$8::uuid,$9::uuid,$10::date,$11::date
  ) id`, [
    input.requestId ?? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", input.animalId ?? animal,
    input.date ?? "2026-12-01", input.scope ?? "quarters",
    JSON.stringify(input.quarters ?? [{ quarter: "AB", cmt: "3", condition: "clinical" }]),
    JSON.stringify(input.details ?? { diagnosis: "private diagnosis", severity: "moderate" }),
    input.cost ?? 0, input.categoryId === undefined ? null : input.categoryId,
    input.accountId === undefined ? null : input.accountId, input.holdStart ?? null, input.holdUntil ?? null,
  ]);
  return rows[0].id;
}

test("case save is atomic, idempotent, generic in the shared event, and keeps money and hold together", async () => {
  await setOwner();
  const caseAnimal = await newAnimal("MASTITIS-ATOMIC");
  const requestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const input: CaseInput = {
    requestId, animalId: caseAnimal, date: "2026-12-15", cost: 2400, categoryId: category, accountId: account,
    holdStart: "2026-12-15", holdUntil: "2026-12-16",
    quarters: [{ quarter: "AB", cmt: "3", condition: "clinical" }, { quarter: "PB", cmt: null, condition: "subclinical" }],
    details: { diagnosis: "private mastitis diagnosis", severity: "severe", symptoms: "private symptoms", notes: "owner note" },
  };
  const caseId = await record(input);
  expect(await record(input)).toBe(caseId);
  expect((await db.query<{ count: number }>("select count(*)::int count from mastitis_cases where animal_id=$1", [caseAnimal])).rows[0].count).toBe(1);
  expect((await db.query<{ count: number }>("select count(*)::int count from expenses where note='Health record'")).rows[0].count).toBe(1);
  expect((await db.query<{ count: number }>("select count(*)::int count from milk_withdrawal_periods where until_date='2026-12-16'")).rows[0].count).toBe(1);
  const event = (await db.query<{ title: string; diagnosis: string | null; is_mastitis_case: boolean; notes: string | null }>(
    `select h.title,d.diagnosis,h.is_mastitis_case,h.notes from health_events h
      left join health_event_details d on d.health_event_id=h.id where h.id=(select health_event_id from mastitis_cases where id=$1)`, [caseId])).rows[0];
  expect(event).toEqual({ title: "Health record", diagnosis: null, is_mastitis_case: true, notes: "Private details are in the owner-only Mastitis tab." });
  expect((await db.query("select quarter,cmt,condition from mastitis_case_quarters where case_id=$1 order by quarter", [caseId])).rows)
    .toEqual([{ quarter: "AB", cmt: "3", condition: "clinical" }, { quarter: "PB", cmt: null, condition: "subclinical" }]);

  await expect(record({ ...input, details: { diagnosis: "changed payload" } })).rejects.toThrow(/MASTITIS_REQUEST_CHANGED/);
  const before = Number((await db.query<{ cost: string }>("select cost from health_events where is_mastitis_case")).rows[0].cost);
  await expect(record({ requestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", date: "2026-12-20", cost: 500,
    categoryId: category, accountId: account, holdStart: "2026-12-21", holdUntil: "2026-12-20" }))
    .rejects.toThrow(/MILK_WITHDRAWAL_DATES_INVALID/);
  await expect(record({ requestId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", animalId: caseAnimal, date: "2026-12-20",
    cost: 500, categoryId: category, accountId: "99999999-9999-4999-8999-999999999999", holdStart: "2026-12-20", holdUntil: "2026-12-22" }))
    .rejects.toThrow();
  expect((await db.query<{ count: number }>("select count(*)::int count from mastitis_cases")).rows[0].count).toBe(1);
  expect((await db.query<{ count: number }>("select count(*)::int count from milk_withdrawal_periods")).rows[0].count).toBe(1);
  expect(Number((await db.query<{ cost: string }>("select cost from health_events where is_mastitis_case")).rows[0].cost)).toBe(before);
});

test("scope, duplicate quarter, CMT, condition, date, and month-lock validation reject bad writes", async () => {
  await setOwner();
  const invalidAnimal = await newAnimal("MASTITIS-INVALID");
  const badCases: CaseInput[] = [
    { requestId: "10000000-0000-4000-8000-000000000001", animalId: invalidAnimal, quarters: [] },
    { requestId: "10000000-0000-4000-8000-000000000002", animalId: invalidAnimal, scope: "whole_udder", quarters: [{ quarter: "AB", cmt: "1", condition: "clinical" }] },
    { requestId: "10000000-0000-4000-8000-000000000003", animalId: invalidAnimal, quarters: [{ quarter: "AB", cmt: "4", condition: "clinical" }] },
    { requestId: "10000000-0000-4000-8000-000000000004", animalId: invalidAnimal, quarters: [{ quarter: "AB", cmt: "N", condition: "unknown" }] },
    { requestId: "10000000-0000-4000-8000-000000000005", animalId: invalidAnimal, quarters: [
      { quarter: "AB", cmt: "N", condition: "clinical" }, { quarter: "AB", cmt: "T", condition: "subclinical" },
    ] },
    { requestId: "10000000-0000-4000-8000-000000000006", animalId: invalidAnimal, date: "2027-01-01" },
    { requestId: "10000000-0000-4000-8000-000000000007", animalId: invalidAnimal, date: "2024-12-31" },
  ];
  for (const invalid of badCases) await expect(record(invalid)).rejects.toThrow();
  const exitedAnimal = await newAnimal("MASTITIS-EXITED");
  await db.query("select public.close_animal($1,'dead','2026-11-30','QA lifecycle case',null,null)", [exitedAnimal]);
  await expect(record({ requestId: "10000000-0000-4000-8000-000000000010", animalId: exitedAnimal, date: "2026-12-01" }))
    .rejects.toThrow(/MASTITIS_DATE_INVALID/);
  await expect(db.query(`select public.record_mastitis_case(
    '10000000-0000-4000-8000-000000000009','${invalidAnimal}','2026-12-15','quarters',
    '[{"quarter":"AB","cmt":"1","condition":"clinical"}]'::jsonb,'{}'::jsonb,
    'NaN'::numeric,null,null,null,null)`)).rejects.toThrow(/MASTITIS_INVALID/);
  await db.exec(`reset role; insert into month_locks(month,note) values('2026-12-01','Closed for test'); set role authenticated; set request.jwt.claim.sub='${owner}';`);
  await expect(record({ requestId: "10000000-0000-4000-8000-000000000008", animalId: invalidAnimal, date: "2026-12-15" })).rejects.toThrow(/MONTH_LOCKED/);
  expect((await db.query<{ count: number }>("select count(*)::int count from mastitis_cases where animal_id=$1", [invalidAnimal])).rows[0].count).toBe(0);
});

test("every quarter and all-quarter cases are recorded exactly once, while whole and unknown scopes have no quarters", async () => {
  await setOwner();
  const quarterAnimal = await newAnimal("MASTITIS-QUARTERS");
  const all = [
    { quarter: "AB", cmt: "N", condition: "clinical" },
    { quarter: "AD", cmt: "T", condition: "subclinical" },
    { quarter: "PB", cmt: "1", condition: "clinical" },
    { quarter: "PD", cmt: "3", condition: "subclinical" },
  ];
  const allCaseId = await record({ requestId: "11000000-0000-4000-8000-000000000001", animalId: quarterAnimal, quarters: all });
  expect((await db.query("select quarter,cmt,condition from mastitis_case_quarters where case_id=$1 order by quarter", [allCaseId])).rows).toEqual([
    { quarter: "AB", cmt: "N", condition: "clinical" }, { quarter: "AD", cmt: "T", condition: "subclinical" },
    { quarter: "PB", cmt: "1", condition: "clinical" }, { quarter: "PD", cmt: "3", condition: "subclinical" },
  ]);
  for (const [index, quarter] of all.entries()) {
    const caseId = await record({ requestId: `11100000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      animalId: quarterAnimal, date: "2026-12-02", quarters: [quarter] });
    expect((await db.query("select quarter,cmt,condition from mastitis_case_quarters where case_id=$1", [caseId])).rows)
      .toEqual([quarter]);
  }
  await record({ requestId: "11000000-0000-4000-8000-000000000002", animalId: quarterAnimal, scope: "whole_udder", quarters: [] });
  await record({ requestId: "11000000-0000-4000-8000-000000000003", animalId: quarterAnimal, scope: "unknown", quarters: [] });
  expect((await db.query("select scope,count(*)::int count from mastitis_cases where animal_id=$1 group by scope order by scope", [quarterAnimal])).rows)
    .toEqual([{ scope: "quarters", count: 5 }, { scope: "unknown", count: 1 }, { scope: "whole_udder", count: 1 }]);
  await expect(db.query(`select public.record_mastitis_case(
    '11000000-0000-4000-8000-000000000004','${quarterAnimal}','2026-12-02',null,'[]'::jsonb,'{}'::jsonb,0,null,null,null,null)`))
    .rejects.toThrow(/MASTITIS_INVALID/);

  const buffaloAnimal = (await db.query<{ id: string }>(
    "insert into animals(tag,arrival_date,species) values('MASTITIS-BUFFALO','2025-01-01','buffalo') returning id",
  )).rows[0].id;
  const buffaloCase = await record({ requestId: "11000000-0000-4000-8000-000000000005", animalId: buffaloAnimal,
    quarters: [{ quarter: "PD", cmt: "T", condition: "subclinical" }] });
  expect((await db.query("select quarter,cmt,condition from mastitis_case_quarters where case_id=$1", [buffaloCase])).rows)
    .toEqual([{ quarter: "PD", cmt: "T", condition: "subclinical" }]);
});

test("concurrent duplicate requests create one case, expense, and hold", async () => {
  await setOwner();
  const concurrentAnimal = await newAnimal("MASTITIS-CONCURRENT");
  const input: CaseInput = {
    requestId: "12000000-0000-4000-8000-000000000001", animalId: concurrentAnimal, date: "2026-12-15",
    cost: 750, categoryId: category, accountId: account, holdStart: "2026-12-15", holdUntil: "2026-12-20",
  };
  const ids = await Promise.all([record(input), record(input), record(input)]);
  expect(new Set(ids).size).toBe(1);
  expect((await db.query<{ count: number }>("select count(*)::int count from mastitis_cases where animal_id=$1", [concurrentAnimal])).rows[0].count).toBe(1);
  expect((await db.query<{ count: number }>("select count(*)::int count from expenses where note='Health record'")).rows[0].count).toBe(1);
  expect((await db.query<{ count: number }>("select count(*)::int count from milk_withdrawal_periods where animal_id=$1", [concurrentAnimal])).rows[0].count).toBe(1);
});

test("repeat alerts use the inclusive window, stay one per animal, and ignore voided or inactive history", async () => {
  await setOwner();
  const repeatAnimal = await newAnimal("MASTITIS-REPEAT");
  const other = (await db.query<{ id: string }>("insert into animals(tag,arrival_date) values('MASTITIS-OTHER','2025-01-01') returning id")).rows[0].id;
  await record({ requestId: "20000000-0000-4000-8000-000000000001", animalId: repeatAnimal, date: "2026-11-30", quarters: [{ quarter: "AB", cmt: "1", condition: "clinical" }] });
  const latest = await record({ requestId: "20000000-0000-4000-8000-000000000002", animalId: repeatAnimal, date: "2026-12-30", quarters: [{ quarter: "PD", cmt: "2", condition: "clinical" }] });
  await record({ requestId: "20000000-0000-4000-8000-000000000003", animalId: other, date: "2026-12-29" });
  const alerts = (await db.query<{ alert_id: string; latest_case_id: string; same_quarter: boolean; repeated_quarters: string[] }>(
    "select alert_id,latest_case_id,same_quarter,repeated_quarters from mastitis_repeat_alerts('2026-12-31')")).rows;
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toMatchObject({ latest_case_id: expect.any(String), same_quarter: false, repeated_quarters: [] });
  expect(alerts[0].alert_id).toContain(`mastitis:repeat:${repeatAnimal}:`);

  await db.exec(`select public.void_mastitis_case('${latest}',1,'duplicate entry',false)`);
  const afterVoid = (await db.query("select animal_id from mastitis_repeat_alerts('2026-12-31') where animal_id=$1", [repeatAnimal])).rows;
  expect(afterVoid).toEqual([]);

  const thirtyOne = (await db.query<{ id: string }>("insert into animals(tag,arrival_date) values('MASTITIS-31','2025-01-01') returning id")).rows[0].id;
  await record({ requestId: "30000000-0000-4000-8000-000000000001", animalId: thirtyOne, date: "2026-11-30" });
  await record({ requestId: "30000000-0000-4000-8000-000000000002", animalId: thirtyOne, date: "2026-12-31" });
  expect((await db.query("select animal_id from mastitis_repeat_alerts('2026-12-31') where animal_id=$1", [thirtyOne])).rows).toEqual([]);

  const inactiveAnimal = await newAnimal("MASTITIS-INACTIVE");
  await record({ requestId: "30000000-0000-4000-8000-000000000003", animalId: inactiveAnimal, date: "2026-12-01" });
  await record({ requestId: "30000000-0000-4000-8000-000000000004", animalId: inactiveAnimal, date: "2026-12-15" });
  await db.query("select public.close_animal($1,'dead','2026-12-31','QA inactive repeat case',null,null)", [inactiveAnimal]);
  expect((await db.query("select animal_id from mastitis_repeat_alerts('2026-12-31') where animal_id=$1", [inactiveAnimal])).rows).toEqual([]);
  expect((await db.query("select id from mastitis_cases where animal_id=$1", [inactiveAnimal])).rows).toHaveLength(2);

  const sameQuarterAnimal = await newAnimal("MASTITIS-SAME-QUARTER");
  for (const [requestId, date, quarter] of [
    ["31000000-0000-4000-8000-000000000001", "2026-12-01", "AB"],
    ["31000000-0000-4000-8000-000000000002", "2026-12-10", "PD"],
    ["31000000-0000-4000-8000-000000000003", "2026-12-20", "AB"],
  ]) await record({ requestId, animalId: sameQuarterAnimal, date, quarters: [{ quarter, cmt: null, condition: "clinical" }] });
  const sameQuarter = (await db.query<{ same_quarter: boolean; repeated_quarters: string[] }>(
    "select same_quarter,repeated_quarters from mastitis_repeat_alerts('2026-12-31') where animal_id=$1", [sameQuarterAnimal])).rows;
  expect(sameQuarter).toEqual([{ same_quarter: true, repeated_quarters: ["AB"] }]);

  const settingAnimal = await newAnimal("MASTITIS-SETTING");
  await record({ requestId: "32000000-0000-4000-8000-000000000001", animalId: settingAnimal, date: "2026-12-01" });
  await record({ requestId: "32000000-0000-4000-8000-000000000002", animalId: settingAnimal, date: "2026-12-18" });
  await db.exec("update settings set mastitis_repeat_window_days=15 where id=1");
  expect((await db.query("select animal_id from mastitis_repeat_alerts('2026-12-31') where animal_id=$1", [settingAnimal])).rows).toEqual([]);
  await db.exec("update settings set mastitis_repeat_window_days=30 where id=1");
  expect((await db.query("select animal_id from mastitis_repeat_alerts('2026-12-31') where animal_id=$1", [settingAnimal])).rows).toHaveLength(1);
  await db.exec("update settings set mastitis_repeat_window_days=7 where id=1");
  await db.exec("update settings set mastitis_repeat_window_days=120 where id=1");
  await expect(db.exec("update settings set mastitis_repeat_window_days=6 where id=1")).rejects.toThrow();
  await expect(db.exec("update settings set mastitis_repeat_window_days=121 where id=1")).rejects.toThrow();
});

test("correction is versioned without touching money; void preserves expense and optionally cancels the hold", async () => {
  await setOwner();
  const correctionAnimal = await newAnimal("MASTITIS-CORRECTION");
  const caseId = await record({ requestId: "40000000-0000-4000-8000-000000000001", animalId: correctionAnimal, date: "2026-12-15", cost: 450,
    categoryId: category, accountId: account, holdStart: "2026-12-15", holdUntil: "2026-12-16" });
  const eventId = (await db.query<{ health_event_id: string }>("select health_event_id from mastitis_cases where id=$1", [caseId])).rows[0].health_event_id;
  const expenseBefore = await db.query("select id,amount,expense_date from expenses where id=(select expense_id from health_events where id=$1)", [eventId]);
  const version = await db.query<{ correct_mastitis_case: number }>(`select public.correct_mastitis_case(
    $1,1,'CMT label rechecked','quarters',$2::jsonb,$3::jsonb)`, [caseId,
    JSON.stringify([{ quarter: "AB", cmt: "2", condition: "clinical" }]), JSON.stringify({ diagnosis: "corrected private diagnosis", severity: "moderate" })]);
  expect(version.rows[0].correct_mastitis_case).toBe(2);
  await expect(db.query(`select public.correct_mastitis_case($1,1,'stale edit','quarters',$2::jsonb,'{}'::jsonb)`, [caseId, JSON.stringify([{ quarter: "AB", cmt: "1", condition: "clinical" }])])).rejects.toThrow(/MASTITIS_STALE/);
  const correctedHistory = await db.query<{ page_rows: Array<{ revisions: Array<Record<string, unknown>> }> }>(
    "select page_rows from public.mastitis_case_history($1,0,1,true,true)", [correctionAnimal]);
  expect(correctedHistory.rows[0].page_rows[0].revisions).toHaveLength(1);
  expect((await db.query("select id,amount,expense_date from expenses where id=(select expense_id from health_events where id=$1)", [eventId])).rows).toEqual(expenseBefore.rows);
  expect((await db.query<{ diagnosis: string | null }>("select diagnosis from health_events h left join health_event_details d on d.health_event_id=h.id where h.id=$1", [eventId])).rows[0].diagnosis).toBeNull();

  await db.query("select public.void_mastitis_case($1,2,'case entered in error',false)", [caseId]);
  expect((await db.query<{ voided: boolean }>("select voided_at is not null voided from mastitis_cases where id=$1", [caseId])).rows[0].voided).toBe(true);
  expect((await db.query<{ voided_at: string | null }>("select voided_at from milk_withdrawal_periods where health_event_id=$1", [eventId])).rows[0].voided_at).toBeNull();
  expect((await db.query("select id from expenses where id=(select expense_id from health_events where id=$1)", [eventId])).rows).toHaveLength(1);

  const cancelHoldAnimal = await newAnimal("MASTITIS-VOID-HOLD");
  const cancelHoldCase = await record({ requestId: "41000000-0000-4000-8000-000000000001", animalId: cancelHoldAnimal,
    date: "2026-12-15", cost: 100, categoryId: category, accountId: account, holdStart: "2026-12-15", holdUntil: "2026-12-18" });
  const cancelHoldEvent = (await db.query<{ health_event_id: string }>("select health_event_id from mastitis_cases where id=$1", [cancelHoldCase])).rows[0].health_event_id;
  await db.query("select public.void_mastitis_case($1,1,'entered on wrong animal',true)", [cancelHoldCase]);
  expect((await db.query<{ voided: boolean }>("select voided_at is not null voided from milk_withdrawal_periods where health_event_id=$1", [cancelHoldEvent])).rows[0].voided).toBe(true);
  expect((await db.query("select id from expenses where id=(select expense_id from health_events where id=$1)", [cancelHoldEvent])).rows).toHaveLength(1);
});

test("locked months reject case corrections and voids without changing the case", async () => {
  await setOwner();
  const lockedAnimal = await newAnimal("MASTITIS-LOCKED-ACTIONS");
  const caseId = await record({ requestId: "42000000-0000-4000-8000-000000000001", animalId: lockedAnimal, date: "2026-12-15" });
  await db.exec(`reset role; insert into month_locks(month,note) values('2026-12-01','Closed for correction test'); set role authenticated; set request.jwt.claim.sub='${owner}';`);
  await expect(db.query(`select public.correct_mastitis_case($1,1,'wrong CMT','quarters',$2::jsonb,'{}'::jsonb)`, [caseId,
    JSON.stringify([{ quarter: "AB", cmt: "2", condition: "clinical" }])])).rejects.toThrow(/MONTH_LOCKED/);
  await expect(db.query("select public.void_mastitis_case($1,1,'wrong animal',false)", [caseId])).rejects.toThrow(/MONTH_LOCKED/);
  expect((await db.query("select version,voided_at from mastitis_cases where id=$1", [caseId])).rows)
    .toEqual([{ version: 1, voided_at: null }]);
  const lockedHistory = await db.query<{ page_rows: Array<{ revisions: Array<Record<string, unknown>> }> }>(
    "select page_rows from public.mastitis_case_history($1,0,1,true,true)", [lockedAnimal]);
  expect(lockedHistory.rows[0].page_rows[0].revisions).toHaveLength(0);
});

test("private access gates the RPC and RLS while enabled anonymous staging demo remains usable", async () => {
  await db.exec(`insert into auth.users(id) values('${worker}'),('${superWorker}') on conflict do nothing;
    insert into private.app_owner(singleton,user_id) values(true,'${owner}') on conflict(singleton) do update set user_id=excluded.user_id;
    insert into private.app_editors(user_id) values('${worker}') on conflict do nothing;
    insert into staff(id,name,phone,role,monthly_salary,joined_on) values
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Super worker','03001234568','Mulazim',0,farm_today()) on conflict do nothing;
    insert into private.team_members(admin_id,auth_user_id,staff_id,name,phone,internal_email,pin_hash,permissions) values
      ('${owner}','${superWorker}','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Super worker','+923001234568','super-test@dairyfarm.internal','${"y".repeat(60)}',private.standard_assistant_permissions()) on conflict do nothing;
    set role authenticated; set request.jwt.claim.sub='${worker}';`);
  const denied = await db.query<{ value: boolean }>("select public.can_manage_veterinary_details() value");
  expect(denied.rows[0].value).toBe(false);
  expect((await db.query("select id from mastitis_cases")).rows).toEqual([]);
  await expect(record({ requestId: "50000000-0000-4000-8000-000000000001", animalId: animal })).rejects.toThrow(/MASTITIS_NOT_ALLOWED/);
  await expect(db.query("select * from public.animal_health_report('2026-12-01','2026-12-31',null,'all','',true,null,false,0,20)"))
    .rejects.toThrow(/REPORT_NOT_ALLOWED/);

  await db.exec(`set request.jwt.claim.sub='${superWorker}'`);
  expect((await db.query<{ role: string }>("select my_farm_access()->>'role' role")).rows[0].role).toBe("assistant");
  expect((await db.query("select id from mastitis_cases")).rows).toEqual([]);
  await expect(record({ requestId: "50000000-0000-4000-8000-000000000003", animalId: animal })).rejects.toThrow(/MASTITIS_NOT_ALLOWED/);

  await db.exec("reset role;");
  await db.exec("update private.demo_access set enabled=false where id=1; set role anon;");
  await expect(record({ requestId: "50000000-0000-4000-8000-000000000004", animalId: animal })).rejects.toThrow(/MASTITIS_NOT_ALLOWED/);
  await db.exec("reset role; reset request.jwt.claim.sub; update private.demo_access set enabled=true where id=1;");
  const demoAnimal = (await db.query<{ id: string }>("insert into animals(tag,arrival_date) values('MASTITIS-DEMO','2025-01-01') returning id")).rows[0].id;
  await db.exec("set role anon;");
  const demoCase = await record({ requestId: "50000000-0000-4000-8000-000000000002", animalId: demoAnimal, date: "2026-12-20" });
  expect((await db.query("select id from mastitis_cases where id=$1", [demoCase])).rows).toEqual([{ id: demoCase }]);
});

test("server health report returns quarter rows and totals using the selected page", async () => {
  await setOwner();
  const reportAnimal = await newAnimal("MASTITIS-REPORT");
  await record({ requestId: "60000000-0000-4000-8000-000000000001", animalId: reportAnimal, date: "2026-12-10",
    quarters: [{ quarter: "AB", cmt: "T", condition: "clinical" }, { quarter: "PD", cmt: null, condition: "subclinical" }] });
  await record({ requestId: "60000000-0000-4000-8000-000000000002", animalId: reportAnimal, date: "2026-12-11", scope: "whole_udder", quarters: [] });
  const result = await db.query<{ page_rows: Array<Record<string, unknown>>; total_rows: number; total_cases: number; total_quarter_rows: number }>(
    `select * from public.animal_health_report('2026-12-01','2026-12-31','${reportAnimal}','all','',true,null,false,0,2)`);
  expect(result.rows[0].page_rows).toHaveLength(2);
  expect(Number(result.rows[0].total_rows)).toBe(3);
  expect(Number(result.rows[0].total_cases)).toBe(2);
  expect(Number(result.rows[0].total_quarter_rows)).toBe(2);
  const quarter = await db.query<{ page_rows: Array<Record<string, unknown>>; total_rows: number }>(
    `select * from public.animal_health_report('2026-12-01','2026-12-31','${reportAnimal}','all','',true,'AB',false,0,50)`);
  expect(quarter.rows[0].page_rows).toHaveLength(1);
  expect(Number(quarter.rows[0].total_rows)).toBe(1);
  await expect(db.query("select * from public.animal_health_report('2026-12-01','2026-12-31',null,'all',repeat('x',201),true,null,false,0,50)"))
    .rejects.toThrow(/REPORT_PERIOD_INVALID/);

  const historyFirst = await db.query<{ page_rows: Array<Record<string, unknown>>; total_rows: number; window_case_count: number }>(
    "select * from public.mastitis_case_history($1,0,1,true,false)", [reportAnimal]);
  const historySecond = await db.query<{ page_rows: Array<Record<string, unknown>>; total_rows: number }>(
    "select * from public.mastitis_case_history($1,1,1,true,false)", [reportAnimal]);
  expect(Number(historyFirst.rows[0].total_rows)).toBe(2);
  expect(Number(historyFirst.rows[0].window_case_count)).toBe(2);
  expect(historyFirst.rows[0].page_rows).toHaveLength(1);
  expect(historySecond.rows[0].page_rows).toHaveLength(1);
  expect(historyFirst.rows[0].page_rows[0].case_date).toBe("2026-12-11");
  expect(historySecond.rows[0].page_rows[0].case_date).toBe("2026-12-10");
});

test("sold animals keep mastitis history but leave the current repeat-alert list", async () => {
  await setOwner();
  const soldAnimal = await newAnimal("MASTITIS-SOLD");
  await record({ requestId: "30500000-0000-4000-8000-000000000001", animalId: soldAnimal, date: "2026-12-01" });
  await record({ requestId: "30500000-0000-4000-8000-000000000002", animalId: soldAnimal, date: "2026-12-15" });

  await db.query("select public.close_animal($1,'sold','2026-12-31','QA sale',100,$2)", [soldAnimal, account]);

  expect((await db.query("select animal_id from mastitis_repeat_alerts('2026-12-31') where animal_id=$1", [soldAnimal])).rows).toEqual([]);
  expect((await db.query("select id from mastitis_cases where animal_id=$1", [soldAnimal])).rows).toHaveLength(2);
});
