import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

const owner = "11111111-1111-4111-8111-111111111111";
const ali = "22222222-2222-4222-8222-222222222222"; // Super worker login linked to staff Ali
const aliStaff = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ismailStaff = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const today = "2026-12-18"; // Friday

let db: PGlite;

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: today });
  await db.exec(`
    create or replace function public.farm_local_now() returns timestamp language sql stable
      as $$ select timestamp '${today} 09:40' $$;
    insert into auth.users(id) values ('${owner}'), ('${ali}');
    insert into private.app_owner(user_id) values ('${owner}');
    insert into staff(id,name,phone,role,monthly_salary,joined_on) values
      ('${aliStaff}','Ali Raza','03001234567','Safai',0,'2026-01-01'),
      ('${ismailStaff}','Muhammad Ismail','03007654321','Gwala',0,'2026-01-01');
    insert into private.team_members (admin_id, auth_user_id, staff_id, name, phone, internal_email, pin_hash)
      values ('${owner}', '${ali}', '${aliStaff}', 'Ali', '+923001234567', 'assistant-1@dairyfarm.internal', '${"x".repeat(60)}');
  `);
}, 60_000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => { await db.exec("begin"); });
afterEach(async () => { await db.exec("rollback; reset role"); });

const asOwner = () => db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}'`);
const asAli = () => db.exec(`set role authenticated; set request.jwt.claim.sub = '${ali}'`);
async function fails(run: () => Promise<unknown>, pattern: RegExp) {
  await db.exec("savepoint expect_error");
  try { await expect(run()).rejects.toThrow(pattern); }
  finally { await db.exec("rollback to savepoint expect_error"); }
}
async function setWorkerPerms(perms: Record<string, boolean>) {
  await db.exec("reset role");
  await db.query("update private.super_worker_access set permissions = permissions || $1::jsonb where id = 1", [JSON.stringify(perms)]);
}

async function template(title: string, staff: string, time: string, opts: { days?: number; start?: string } = {}): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "select public.save_staff_task_template(null,null,$1,'safai',$2,$3::time,$4::smallint,$5::date) id",
    [title, staff, time, opts.days ?? 127, opts.start ?? today]);
  return rows[0].id;
}
async function tasks() {
  return (await db.query<{ id: string; title: string; status: string; is_late: boolean; carried_over: boolean; version: number; assigned_staff_name: string }>(
    "select id,title,status,is_late,carried_over,version,assigned_staff_name from public.staff_checklist()")).rows;
}

test("generation is idempotent and creates one row per template per day", async () => {
  await asOwner();
  await template("Paani ki tankiyan", aliStaff, "08:30");
  expect((await db.query<{ n: number }>("select public.ensure_staff_tasks() n")).rows[0].n).toBe(1);
  expect((await db.query<{ n: number }>("select public.ensure_staff_tasks() n")).rows[0].n).toBe(0);
  const rows = await tasks();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ title: "Paani ki tankiyan", status: "pending", is_late: true, assigned_staff_name: "Ali Raza" });
});

test("weekday mask: a Sunday-only template does not run on Friday", async () => {
  await asOwner();
  await template("Bari safai", aliStaff, "09:00", { days: 64 }); // bit 6 = Sunday
  await db.query("select public.ensure_staff_tasks()");
  expect(await tasks()).toHaveLength(0);
});

test("late is computed from the farm clock, not stored", async () => {
  await asOwner();
  await template("Dopehr ka doodh", ismailStaff, "12:00");
  await db.query("select public.ensure_staff_tasks()");
  expect((await tasks())[0]).toMatchObject({ status: "pending", is_late: false });
  const summary = (await db.query<{ total: number; pending: number; late: number; upcoming_hour: number }>(
    "select total,pending,late,upcoming_hour from public.staff_checklist_summary()")).rows[0];
  expect(summary).toEqual({ total: 1, pending: 1, late: 0, upcoming_hour: 0 });
});

test("yesterday's open task is carried over as late; back-fill is capped at 7 days", async () => {
  await db.exec("reset role");
  await db.query(`insert into public.staff_task_templates(title,category,assigned_staff_id,due_time,start_date)
    values ('Medicine store','sehat',$1,'10:00','2026-12-01')`, [ismailStaff]);
  await asOwner();
  await db.query("select public.ensure_staff_tasks()");
  const rows = (await db.query<{ task_date: string }>("select to_char(task_date,'YYYY-MM-DD') task_date from public.staff_daily_tasks order by 1")).rows;
  expect(rows[0].task_date).toBe("2026-12-11"); // today - 7
  expect(rows).toHaveLength(8);
  const list = await tasks();
  expect(list.filter((r) => r.carried_over)).toHaveLength(7);
  expect(list.filter((r) => r.carried_over).every((r) => r.is_late)).toBe(true);
  expect(list.find((r) => !r.carried_over)?.is_late).toBe(false); // 10:00 task at 09:40
});

test("complete, double-complete, skip, reopen same day, all with history", async () => {
  await asOwner();
  await template("Chara", ismailStaff, "07:00");
  await db.query("select public.ensure_staff_tasks()");
  const [t] = await tasks();
  await db.query("select public.complete_staff_task($1,$2,null,null,'theek')", [t.id, t.version]);
  await fails(() => db.query("select public.complete_staff_task($1,$2)", [t.id, t.version]), /STAFF_TASK_ALREADY_DONE/);
  const done = (await tasks())[0];
  expect(done.status).toBe("done");
  await fails(() => db.query("select public.reopen_staff_task($1,$2,'ab')", [t.id, done.version]), /STAFF_TASK_REASON_REQUIRED/);
  await db.query("select public.reopen_staff_task($1,$2,'ghalat tick')", [t.id, done.version]);
  const reopened = (await tasks())[0];
  await fails(() => db.query("select public.skip_staff_task($1,$2,'')", [t.id, reopened.version]), /STAFF_TASK_REASON_REQUIRED/);
  await db.query("select public.skip_staff_task($1,$2,'Barish')", [t.id, reopened.version]);
  const actions = (await db.query<{ action: string }>("select action from public.staff_task_history where daily_task_id=$1 order by id", [t.id])).rows.map((r) => r.action);
  expect(actions).toEqual(["created", "completed", "reopened", "skipped"]);
  await db.exec("reset role");
  await fails(() => db.query("delete from public.staff_task_history"), /STAFF_TASK_HISTORY_IMMUTABLE/);
});

test("stale version is rejected", async () => {
  await asOwner();
  await template("Chara", ismailStaff, "07:00");
  await db.query("select public.ensure_staff_tasks()");
  const [t] = await tasks();
  await db.query("select public.skip_staff_task($1,$2,'Barish')", [t.id, t.version]);
  await db.query("select public.reopen_staff_task($1,$2,'wapas khola')", [t.id, t.version + 1]);
  await fails(() => db.query("select public.complete_staff_task($1,$2)", [t.id, t.version]), /STAFF_TASK_STALE/);
});

test("editing a template changes the future only; today follows only on request", async () => {
  await asOwner();
  const id = await template("Chara", ismailStaff, "07:00");
  await db.query("select public.ensure_staff_tasks()");
  await db.query("select public.save_staff_task_template($1,1,'Chara (naya)','chara',$2,'07:30',127::smallint,$3::date)", [id, ismailStaff, today]);
  expect((await tasks())[0].title).toBe("Chara");
  await db.query("select public.save_staff_task_template($1,2,'Chara (aaj bhi)','chara',$2,'07:30',127::smallint,$3::date,null,null,true)", [id, ismailStaff, today]);
  expect((await tasks())[0].title).toBe("Chara (aaj bhi)");
});

test("template validation", async () => {
  await asOwner();
  await fails(() => template("", aliStaff, "08:00"), /STAFF_TASK_TITLE_INVALID/);
  await fails(() => template("x".repeat(121), aliStaff, "08:00"), /STAFF_TASK_TITLE_INVALID/);
  await fails(() => template("Kal ka", aliStaff, "08:00", { start: "2026-12-17" }), /STAFF_TASK_START_INVALID/);
  await fails(() => template("Koi din nahi", aliStaff, "08:00", { days: 0 }), /STAFF_TASK_DAYS_INVALID/);
  await db.exec("reset role");
  await db.query("update staff set active=false, retired_on=$2 where id=$1", [aliStaff, today]);
  await asOwner();
  await fails(() => template("Retired ko", aliStaff, "08:00"), /STAFF_TASK_WORKER_INACTIVE/);
});

test("paused template stops new rows and keeps history; retire flow moves templates", async () => {
  await asOwner();
  const id = await template("Chara", ismailStaff, "07:00");
  await db.query("select public.ensure_staff_tasks()");
  await db.query("select public.set_staff_task_template_active($1,1,false)", [id]);
  await db.exec("reset role");
  await db.query("delete from public.staff_daily_tasks");
  await asOwner();
  await db.query("select public.ensure_staff_tasks()");
  expect(await tasks()).toHaveLength(0);
  await db.query("select public.set_staff_task_template_active($1,2,true)", [id]);
  expect((await db.query<{ n: number }>("select public.reassign_staff_task_templates($1,$2) n", [ismailStaff, aliStaff])).rows[0].n).toBe(1);
});

test("Super worker sees tasks with tasks.view and can only act on his own", async () => {
  await asOwner();
  await template("Ali ka kaam", aliStaff, "08:30");
  await template("Ismail ka kaam", ismailStaff, "07:00");
  await db.query("select public.ensure_staff_tasks()");

  await setWorkerPerms({ "tasks.view": false, "tasks.create": false, "tasks.edit": false, "tasks.delete": false });
  await asAli();
  expect((await db.query("select * from public.staff_daily_tasks")).rows).toHaveLength(0);
  expect((await db.query("select * from public.staff_checklist()")).rows).toHaveLength(0);

  await setWorkerPerms({ "tasks.view": true, "tasks.edit": true });
  await asAli();
  const mine = (await db.query<{ id: string; title: string; version: number }>("select id,title,version from public.staff_checklist(null,null,true)")).rows;
  expect(mine.map((r) => r.title)).toEqual(["Ali ka kaam"]);
  await db.query("select public.complete_staff_task($1,$2)", [mine[0].id, mine[0].version]);
  const other = (await db.query<{ id: string; version: number }>("select id,version from public.staff_checklist() where title='Ismail ka kaam'")).rows[0];
  await fails(() => db.query("select public.complete_staff_task($1,$2)", [other.id, other.version]), /STAFF_TASK_NOT_ALLOWED/);
  await fails(() => db.query("select public.save_staff_task_template(null,null,'x','safai',$1,'08:00',127::smallint,$2::date)", [aliStaff, today]), /STAFF_TASK_NOT_ALLOWED/);
  await fails(() => db.query("insert into public.staff_task_templates(title,category,assigned_staff_id,due_time,start_date) values ('x','safai',$1,'08:00',$2)", [aliStaff, today]), /./);
});

test("worker delete keeps history snapshots but is blocked while an active template points at him", async () => {
  await asOwner();
  const id = await template("Chara", ismailStaff, "07:00");
  await db.query("select public.ensure_staff_tasks()");
  await db.exec("reset role");
  await fails(() => db.query("delete from staff where id=$1", [ismailStaff]), /STAFF_TASK_WORKER_HAS_TEMPLATES/);
  await db.query("update public.staff_task_templates set active=false where id=$1", [id]);
  await db.query("delete from staff where id=$1", [ismailStaff]);
  const row = (await db.query<{ assigned_staff_id: string | null; assigned_staff_name: string }>("select assigned_staff_id, assigned_staff_name from public.staff_daily_tasks")).rows[0];
  expect(row).toEqual({ assigned_staff_id: null, assigned_staff_name: "Muhammad Ismail" });
});

test("anonymous users without demo access cannot read or call anything", async () => {
  await db.exec("set role anon");
  await fails(() => db.query("select * from public.staff_daily_tasks"), /./);
  await fails(() => db.query("select public.ensure_staff_tasks()"), /./);
});

test("a retired worker gets no new daily tasks even if a template was left active", async () => {
  await asOwner();
  await template("Chara daalna", ismailStaff, "11:00");
  await db.exec("reset role");
  await db.query("alter table public.staff disable trigger user"); // simulate an old retire path that skipped the pause
  await db.query("update public.staff set active = false, retired_on = $1 where id = $2", [today, ismailStaff]);
  await db.query("alter table public.staff enable trigger user");
  await asOwner();
  expect((await db.query<{ n: number }>("select public.ensure_staff_tasks() n")).rows[0].n).toBe(0);
});
