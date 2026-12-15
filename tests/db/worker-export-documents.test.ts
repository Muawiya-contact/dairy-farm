import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { freshFarmDb } from "./db-fixture";

const migration = "20261213000006_worker_export_records.sql";
const beforeMigration = "20261213000005_restore_super_worker_owner_helper.sql";

it("backfills permanent worker IDs in join order and preserves service and access rules", async () => {
  const db = await freshFarmDb({ farmDay: "2026-12-13", stopAfterMigration: beforeMigration });
  try {
    await db.exec(`insert into staff(id,name,joined_on) values
      ('11111111-1111-4111-8111-111111111111','Newer worker','2024-02-01'),
      ('22222222-2222-4222-8222-222222222222','Oldest worker','2022-01-01'),
      ('33333333-3333-4333-8333-333333333333','Middle worker','2023-01-01');`);
    await db.exec(readFileSync(resolve("supabase/migrations", migration), "utf8"));
    expect((await db.query<{ name: string; staff_no: number }>("select name,staff_no from staff order by staff_no")).rows)
      .toEqual([{ name: "Oldest worker", staff_no: 1 }, { name: "Middle worker", staff_no: 2 }, { name: "Newer worker", staff_no: 3 }]);
    const owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await db.exec(`insert into auth.users(id) values ('${owner}'); insert into private.app_owner(user_id) values ('${owner}');
      set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    const created = await db.query<{ staff_no: number }>("insert into staff(name,joined_on) values ('Concurrent worker',farm_today()) returning staff_no");
    expect(created.rows[0].staff_no).toBe(4);
    const concurrent = await Promise.all(["Parallel worker A", "Parallel worker B"].map((name) =>
      db.query<{ staff_no: number }>("insert into staff(name,joined_on) values ($1,farm_today()) returning staff_no", [name]),
    ));
    expect(concurrent.map((result) => result.rows[0].staff_no).sort()).toEqual([5, 6]);
    const staffId = (await db.query<{ id: string }>("select id from staff where staff_no=4")).rows[0].id;
    const requestId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const issued = await db.query<{ ref_no: string }>("select ref_no from issue_worker_document($1,'profile',null,$2)", [staffId, requestId]);
    const retried = await db.query<{ ref_no: string }>("select ref_no from issue_worker_document($1,'profile',null,$2)", [staffId, requestId]);
    expect(retried.rows[0].ref_no).toBe(issued.rows[0].ref_no);
    const issuedAgain = await db.query<{ ref_no: string }>("select ref_no from issue_worker_document($1,'profile',null,$2)", [staffId, "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"]);
    expect(issuedAgain.rows[0].ref_no).toMatch(/-02$/);
    const concurrentRequest = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const duplicateRequests = await Promise.all([1, 2].map(() =>
      db.query<{ ref_no: string; note: string | null }>("select ref_no,note from issue_worker_document($1,'letter','note',$2)", [staffId, concurrentRequest]),
    ));
    expect(duplicateRequests[0].rows[0].ref_no).toBe(duplicateRequests[1].rows[0].ref_no);
    expect(duplicateRequests.map((result) => result.rows[0].note)).toEqual(["note", "note"]);
    await db.exec("reset role; insert into auth.users(id) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc'); set role authenticated; set request.jwt.claim.sub = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'");
    await expect(db.query("select * from issue_worker_document($1,'profile',null,$2)", [staffId, "dddddddd-dddd-4ddd-8ddd-dddddddddddd"]))
      .rejects.toThrow(/WORKER_DOCUMENT_NOT_ALLOWED/);
    await db.exec("reset role");
    await db.exec("delete from staff where staff_no=6");
    expect((await db.query<{ staff_no: number }>("insert into staff(name,joined_on) values ('After deletion',farm_today()) returning staff_no")).rows[0].staff_no).toBe(7);
    await expect(db.exec(`insert into staff(name,joined_on,duties) values ('Long duties',farm_today(),repeat('x',301))`)).rejects.toThrow();
    await expect(db.exec(`insert into staff(name,joined_on,emergency_contact) values ('Long contact',farm_today(),repeat('x',121))`)).rejects.toThrow();
    const beforeRetire = (await db.query<{ started_on: string; ended_on: string | null }>("select started_on,ended_on from staff_employment_periods where staff_id='22222222-2222-4222-8222-222222222222'")).rows[0];
    expect(beforeRetire.ended_on).toBeNull();
    await db.exec("update staff set active=false, retired_on=farm_today() where id='22222222-2222-4222-8222-222222222222'");
    expect((await db.query<{ ended_on: string | null }>("select to_char(ended_on,'YYYY-MM-DD') as ended_on from staff_employment_periods where staff_id='22222222-2222-4222-8222-222222222222'")).rows[0].ended_on).toBe("2026-12-13");
    await db.exec("update staff set active=true, retired_on=null where id='22222222-2222-4222-8222-222222222222'");
    expect((await db.query("select started_on,ended_on from staff_employment_periods where staff_id='22222222-2222-4222-8222-222222222222' order by started_on")).rows).toHaveLength(2);
  } finally { await db.close(); }
}, 30_000);
