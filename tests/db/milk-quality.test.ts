import { afterAll, beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
const date = "2026-10-19";

beforeAll(async () => { db = await freshFarmDb({ farmDay: "2026-10-20", demoAccess: true }); }, 30_000);
afterAll(async () => { await db?.close(); });

test("saves optional quality, preserves it for old clients, and clears only explicit fields", async () => {
  const version = (await db.query<{ version: string }>(`
    select public.save_milk_entry_with_dispositions($1::date,'morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',4.25,8.5,28.5,4.0,'{}')::text version
  `, [date])).rows[0].version;
  expect((await db.query(`select fat_percent::text, snf_percent::text, lr::text, temperature_c::text from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows)
    .toEqual([{ fat_percent: "4.25", snf_percent: "8.50", lr: "28.50", temperature_c: "4.0" }]);

  // These simulate older clients that omit the newly optional trailing quality args.
  await db.query(`select public.save_milk_entry_with_dispositions($1::date,'morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$2::timestamptz,''::text)`, [date, version]);
  const afterOldSave = (await db.query<{ version: string }>(`select updated_at::text version from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows[0].version;
  await db.query(`select public.correct_milk_entry_with_dispositions($1::date,'morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$2::timestamptz,''::text,'old client correction'::text)`, [date, afterOldSave]);
  expect((await db.query(`select fat_percent::text, snf_percent::text, lr::text, temperature_c::text from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows)
    .toEqual([{ fat_percent: "4.25", snf_percent: "8.50", lr: "28.50", temperature_c: "4.0" }]);

  const current = (await db.query<{ version: string }>(`select updated_at::text version from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows[0].version;
  await db.query(`select public.correct_milk_entry_with_dispositions($1::date,'morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$2::timestamptz,''::text,'quality clear'::text,null::numeric,null::numeric,null::numeric,null::numeric,array['lr']::text[])`, [date, current]);
  expect((await db.query(`select fat_percent::text, snf_percent::text, lr, temperature_c from milk_shifts where milk_date=$1 and shift='morning'`, [date])).rows)
    .toEqual([{ fat_percent: "4.25", snf_percent: "8.50", lr: null, temperature_c: "4.0" }]);
  const audit = (await db.query<{ after_fat: string }>(`select after_row->'shift'->>'fat_percent' after_fat from private.milk_entry_audit where milk_date=$1 order by changed_at desc limit 1`, [date])).rows[0];
  expect(audit.after_fat).toBe("4.25");
});

test("rejects bad bounds and precision without creating a shift", async () => {
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',0,null,null,null,'{}')`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',4.123,null,null,null,'{}')`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',null,20.01,null,null,'{}')`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',null,null,50.01,null,'{}')`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',null,null,null,-5.1,'{}')`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',null,null,null,60.1,'{}')`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  await expect(db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',1,'total','[]','[]','[]',null,'',4,null,null,null,array['unexpected']::text[])`))
    .rejects.toThrow(/MILK_QUALITY_INVALID/);
  expect((await db.query(`select count(*)::int count from milk_shifts where milk_date='2026-10-18'`)).rows).toEqual([{ count: 0 }]);
});

test("keeps one write-function overload and grants quality reports only to the intended roles", async () => {
  const overloads = await db.query<{ proname: string; overloads: number }>(`
    select p.proname, count(*)::int overloads from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('save_milk_entry_with_dispositions','correct_milk_entry_with_dispositions')
    group by p.proname order by p.proname
  `);
  expect(overloads.rows).toEqual([
    { proname: "correct_milk_entry_with_dispositions", overloads: 1 },
    { proname: "save_milk_entry_with_dispositions", overloads: 1 },
  ]);
  const demoGrants = (await db.query<{ authenticated_can_read: boolean; anon_can_read: boolean }>(`
    select has_function_privilege('authenticated','public.milk_quality_daily(date,date)','EXECUTE') authenticated_can_read,
      has_function_privilege('anon','public.milk_quality_daily(date,date)','EXECUTE') anon_can_read
  `)).rows[0];
  expect(demoGrants).toEqual({ authenticated_can_read: true, anon_can_read: true });

  const privateDb = await freshFarmDb({ farmDay: "2026-10-20" });
  try {
    const privateGrants = (await privateDb.query<{ authenticated_can_read: boolean; anon_can_read: boolean }>(`
      select has_function_privilege('authenticated','public.milk_quality_shifts(date,date)','EXECUTE') authenticated_can_read,
        has_function_privilege('anon','public.milk_quality_shifts(date,date)','EXECUTE') anon_can_read
    `)).rows[0];
    expect(privateGrants).toEqual({ authenticated_can_read: true, anon_can_read: false });
  } finally { await privateDb.close(); }
});

test("reports litre-weighted quality averages with measured-shift coverage", async () => {
  await db.query(`select public.save_milk_entry_with_dispositions($1::date,'evening',50,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',5,9,30,5,'{}')`, [date]);
  const row = (await db.query<{ shift_count: number; fat_coverage: number; fat_percent: string; snf_percent: string; lr: string; temperature_avg_c: string; temperature_min_c: string; temperature_max_c: string }>(`select * from public.milk_quality_summary($1::date,$1::date)`, [date])).rows[0];
  expect(row).toMatchObject({ shift_count: 2, fat_coverage: 2, fat_percent: "4.50", snf_percent: "8.67", lr: "30.00", temperature_avg_c: "4.5", temperature_min_c: "4.0", temperature_max_c: "5.0" });
});

test("excludes zero-litre readings from weighted coverage but keeps temperature coverage", async () => {
  await db.query(`select public.save_milk_entry_with_dispositions('2026-10-18','morning',0,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',4,8.5,28,4,'{}')`);
  const summary = (await db.query<{ shift_count: number; fat_coverage: number; fat_percent: string | null; snf_coverage: number; lr_coverage: number; temperature_coverage: number; temperature_avg_c: string }>(`select * from public.milk_quality_summary('2026-10-18','2026-10-18')`)).rows[0];
  expect(summary).toMatchObject({ shift_count: 1, fat_coverage: 0, fat_percent: null, snf_coverage: 0, lr_coverage: 0, temperature_coverage: 1, temperature_avg_c: "4.0" });
  const detail = (await db.query<{ total_litres: string; fat_percent: string; snf_percent: string; lr: string; temperature_c: string }>(`select total_litres::text, fat_percent::text, snf_percent::text, lr::text, temperature_c::text from public.milk_quality_shifts('2026-10-18','2026-10-18')`)).rows[0];
  expect(detail).toEqual({ total_litres: "0.00", fat_percent: "4.00", snf_percent: "8.50", lr: "28.00", temperature_c: "4.0" });
});

test("quality corrections respect month, subscription, and stale-version guards", async () => {
  const guardDb = await freshFarmDb({ farmDay: "2026-10-20" });
  try {
    const owner = "11111111-1111-4111-8111-111111111111";
    await guardDb.exec(`insert into auth.users(id) values ('${owner}');
      insert into private.app_owner(singleton,user_id) values (true,'${owner}');
      set role authenticated; set request.jwt.claim.sub='${owner}';`);
    const original = (await guardDb.query<{ version: string }>(`select public.save_milk_entry_with_dispositions(
      '2026-10-16','morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',4,8.5,28,4,'{}')::text version`)).rows[0].version;
    await guardDb.exec("reset role; insert into public.month_locks(month,note) values ('2026-10-01','closed for quality test')");
    await guardDb.exec(`set role authenticated; set request.jwt.claim.sub='${owner}';`);
    await expect(guardDb.query(`select public.correct_milk_entry_with_dispositions(
      '2026-10-16','morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$1::timestamptz,'','change quality',4.5,8.5,28,4,'{}')`, [original]))
      .rejects.toThrow(/MONTH_LOCKED/);
    expect((await guardDb.query(`select fat_percent::text from milk_shifts where milk_date='2026-10-16' and shift='morning'`)).rows)
      .toEqual([{ fat_percent: "4.00" }]);

    await guardDb.exec("reset role; delete from public.month_locks where month='2026-10-01'; update private.farm_subscription set expires_on='2026-10-19' where singleton=true");
    await guardDb.exec(`set role authenticated; set request.jwt.claim.sub='${owner}';`);
    await expect(guardDb.query(`select public.correct_milk_entry_with_dispositions(
      '2026-10-16','morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$1::timestamptz,'','change quality',4.5,8.5,28,4,'{}')`, [original]))
      .rejects.toThrow(/SUBSCRIPTION_EXPIRED/);

    await guardDb.exec("reset role; update private.farm_subscription set expires_on='2027-10-20' where singleton=true");
    await guardDb.exec(`set role authenticated; set request.jwt.claim.sub='${owner}';`);
    const updated = (await guardDb.query<{ version: string }>(`select public.correct_milk_entry_with_dispositions(
      '2026-10-16','morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$1::timestamptz,'','change quality',4.5,8.5,28,4,'{}')::text version`, [original])).rows[0].version;
    await expect(guardDb.query(`select public.correct_milk_entry_with_dispositions(
      '2026-10-16','morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,$1::timestamptz,'','stale quality',4.75,8.5,28,4,'{}')`, [original]))
      .rejects.toThrow(/MILK_STALE/);
    expect((await guardDb.query(`select fat_percent::text, updated_at::text from milk_shifts where milk_date='2026-10-16' and shift='morning'`)).rows)
      .toEqual([{ fat_percent: "4.50", updated_at: updated }]);
  } finally { await guardDb.close(); }
}, 30_000);

test("a worker without milk-create permission cannot save a quality reading", async () => {
  const permissionDb = await freshFarmDb({ farmDay: "2026-10-20" });
  try {
    const owner = "11111111-1111-4111-8111-111111111111";
    const worker = "22222222-2222-4222-8222-222222222222";
    await permissionDb.exec(`
      insert into auth.users(id) values ('${owner}'), ('${worker}');
      insert into private.app_owner(singleton,user_id) values (true,'${owner}');
      insert into staff(id,name,phone,role,monthly_salary,joined_on) values
        ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','QA Worker','03001234567','Mulazim',0,'2026-10-20');
      insert into private.team_members (admin_id,auth_user_id,staff_id,name,phone,internal_email,pin_hash,permissions)
        values ('${owner}','${worker}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','QA Worker','+923001234567','qa-worker@dairyfarm.internal','${"x".repeat(60)}',private.standard_assistant_permissions());
      set role authenticated; set request.jwt.claim.sub='${owner}';
      select public.set_super_worker_access(jsonb_set((select permissions from public.super_worker_access_for_admin()),array['milk.create'],'false'::jsonb),1);
      set request.jwt.claim.sub='${worker}';
    `);
    expect((await permissionDb.query<{ allowed: boolean }>(`select private.has_farm_permission('milk.create') allowed`)).rows)
      .toEqual([{ allowed: false }]);
    await expect(permissionDb.query(`select public.save_milk_entry_with_dispositions(
      '2026-10-16','morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',4,8.5,28,4,'{}')`))
      .rejects.toThrow(/row-level security|permission denied/i);
    await permissionDb.exec("reset role; reset request.jwt.claim.sub;");
    expect((await permissionDb.query(`select count(*)::int count from milk_shifts where milk_date='2026-10-16'`)).rows)
      .toEqual([{ count: 0 }]);
  } finally { await permissionDb.close(); }
}, 30_000);

test("uses a litre-weighted average across unequal shift volumes", async () => {
  await db.query(`select public.save_milk_entry_with_dispositions('2026-10-17','morning',100,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',4,null,null,null,'{}')`);
  await db.query(`select public.save_milk_entry_with_dispositions('2026-10-17','evening',50,'total','[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null,'',5,null,null,null,'{}')`);
  const summary = (await db.query<{ fat_coverage: number; fat_percent: string }>(`select fat_coverage, fat_percent::text from public.milk_quality_summary('2026-10-17','2026-10-17')`)).rows[0];
  expect(summary).toEqual({ fat_coverage: 2, fat_percent: "4.33" });
});

test("returns paginated report-ready rows for two years of shifts", async () => {
  // This isolated, read-only scale fixture has no allocations or holds to
  // validate. Disable only the deferred cross-table allocation check while
  // loading rows so it does not scan the growing table once per inserted row.
  await db.exec("alter table public.milk_shifts disable trigger milk_shift_distribution_check");
  try {
    await db.query(`
      with dates as (
        select d::date as milk_date from generate_series(date '2024-01-01', date '2025-12-31', interval '1 day') d
      ), shifts as (select * from (values ('morning'),('noon'),('evening')) as s(shift)), rows as (
        select milk_date, shift, row_number() over (order by milk_date, shift) as n from dates cross join shifts
      )
      insert into public.milk_shifts (milk_date, shift, total_litres, mode, fat_percent, snf_percent, lr, temperature_c)
      select milk_date, shift, 100, 'total', case when n % 2 = 0 then 4 else null end,
        case when n % 2 = 0 then 8.5 else null end, case when n % 2 = 0 then 28 else null end,
        case when n % 2 = 0 then 4 else null end from rows
    `);
  } finally {
    await db.exec("alter table public.milk_shifts enable trigger milk_shift_distribution_check");
  }
  const started = performance.now();
  const yearSummary = (await db.query<{ shift_count: number; fat_coverage: number; fat_percent: string }>(`select shift_count, fat_coverage, fat_percent::text from public.milk_quality_summary('2025-01-01','2025-12-31')`)).rows[0];
  const daily = await db.query(`select * from public.milk_quality_daily('2025-01-01','2025-12-31')`);
  const shifts = await db.query(`select * from public.milk_quality_shifts('2025-01-01','2025-12-31')`);
  const elapsed = performance.now() - started;
  console.info(`PR #155 one-year quality report: ${elapsed.toFixed(1)}ms (summary, 365 daily rows, 1,095 shift rows; local PGlite)`);
  expect(elapsed).toBeLessThan(1000);
  expect(yearSummary).toEqual({ shift_count: 1095, fat_coverage: 547, fat_percent: "4.00" });
  expect(daily.rows).toHaveLength(365);
  expect(shifts.rows).toHaveLength(1095);
}, 120_000);
