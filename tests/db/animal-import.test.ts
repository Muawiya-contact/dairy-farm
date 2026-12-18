import { expect, it } from "vitest";
import { freshFarmDb } from "./db-fixture";

const owner = "11111111-1111-4111-8111-111111111111";
const worker = "22222222-2222-4222-8222-222222222222";
const hash = (digit: string) => digit.repeat(64);

function animal(tag: string, overrides: Record<string, unknown> = {}) {
  return {
    tag, name: null, species: "cow", breed: null, sex: "female", category: "cow", milking_status: "none",
    source: "gift", arrival_date: "2026-12-01", birth_date: null, estimated_age_months_at_arrival: null,
    purchase_date: null, purchase_price: null, seller_name: null, purchase_location: null,
    mother_tag: null, sire: null, notes: null, ...overrides,
  };
}

async function importRows(db: Awaited<ReturnType<typeof freshFarmDb>>, requestId: string, rows: object[], skipped = 0, payloadHash = hash("a")) {
  return db.query<{ import_animals: Record<string, unknown> }>(
    "select public.import_animals($1::uuid,$2::text,$3::text,$4::jsonb,$5::integer)",
    [requestId, payloadHash, "synthetic-qa.csv", JSON.stringify(rows), skipped],
  );
}

it("atomically imports, validates, authorizes, retries, and safely undoes animal batches", async () => {
  const db = await freshFarmDb({ farmDay: "2026-12-17" });
  try {
    await db.exec(`insert into auth.users(id) values ('${owner}'), ('${worker}');
      insert into private.app_owner(user_id) values ('${owner}');
      set role authenticated; set request.jwt.claim.sub = '${owner}';`);

    const sideEffects = async () => {
      const names = ["animal_milk", "health_events", "inseminations", "calvings", "expenses", "payments", "other_income"];
      const counts: Record<string, number> = {};
      for (const name of names) counts[name] = Number((await db.query<{ count: number }>(`select count(*)::int as count from public.${name}`)).rows[0].count);
      return counts;
    };
    const beforeSideEffects = await sideEffects();
    const mother = animal("M-100", { source: "purchased", birth_date: "2020-01-01", arrival_date: "2022-01-01", purchase_date: "2022-01-01", purchase_price: 120000.5 });
    const calf = animal("C-100", { category: "calf", source: "born", birth_date: "2025-01-01", arrival_date: "2025-01-01", mother_tag: "M-100" });
    const first = await importRows(db, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", [mother, calf], 0, hash("a"));
    const summary = first.rows[0].import_animals;
    expect(summary).toMatchObject({ imported_count: 2, row_count: 2, skipped_count: 0, already_imported: false });
    expect((await db.query<{ mother_id: string; purchase_price: number; import_run_id: string }>(
      "select c.mother_id,m.id as mother_id_check,m.purchase_price,c.import_run_id from animals c join animals m on m.id=c.mother_id where c.tag='C-100' and m.tag='M-100'",
    )).rows).toHaveLength(1);
    const linked = (await db.query<{ mother_id: string; import_run_id: string }>("select mother_id,import_run_id from animals where tag='C-100'"))
      .rows[0];
    expect(linked.mother_id).toBeTruthy();
    expect(linked.import_run_id).toBe(summary.run_id);
    expect(await sideEffects()).toEqual(beforeSideEffects);
    await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${worker}';`);
    expect(Number((await db.query<{ count: number }>("select count(*)::int as count from public.animal_import_runs")).rows[0].count)).toBe(0);
    await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${owner}';`);

    const retry = await importRows(db, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", [mother, calf], 0, hash("a"));
    expect(retry.rows[0].import_animals).toMatchObject({ import_no: summary.import_no, run_id: summary.run_id, already_imported: true });
    await expect(importRows(db, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", [mother, calf], 0, hash("b")))
      .rejects.toThrow(/ANIMAL_IMPORT_REQUEST_CHANGED/);
    await expect(importRows(db, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", [animal("M-100")]))
      .rejects.toThrow(/ANIMAL_IMPORT_TAG_EXISTS/);
    await expect(importRows(db, "cccccccc-cccc-4ccc-8ccc-cccccccccccc", [animal("D  1"), animal(" d 1 ")]))
      .rejects.toThrow(/ANIMAL_IMPORT_TAG_DUPLICATE/);
    const simultaneous = await Promise.allSettled([
      importRows(db, "29292929-2929-4929-8929-292929292929", [animal("CONCURRENT-TAG")]),
      importRows(db, "30303030-3030-4030-8030-303030303030", [animal("concurrent-tag")]),
    ]);
    expect(simultaneous.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const raceFailure = simultaneous.find((result): result is PromiseRejectedResult => result.status === "rejected");
    expect((raceFailure?.reason as Error).message).toMatch(/ANIMAL_IMPORT_TAG_EXISTS/);
    await expect(importRows(db, "31313131-3131-4131-8131-313131313131",
      Array.from({ length: 5_001 }, (_, index) => animal("LIMIT-" + index))))
      .rejects.toThrow(/ANIMAL_IMPORT_ROW_LIMIT/);

    const countBeforeFailure = Number((await db.query<{ count: number }>("select count(*)::int as count from animals")).rows[0].count);
    const row37 = Array.from({ length: 37 }, (_, index) => animal(`ROLLBACK-${index + 1}`, index === 36 ? { category: "bull", sex: "female" } : {}));
    await expect(importRows(db, "dddddddd-dddd-4ddd-8ddd-dddddddddddd", row37))
      .rejects.toThrow(/ANIMAL_IMPORT_ROW_INVALID/);
    await expect(importRows(db, "28282828-2828-4828-8828-282828282828", [
      animal("SERVER-CYCLE-A", { mother_tag: "SERVER-CYCLE-B" }),
      animal("SERVER-CYCLE-B", { mother_tag: "SERVER-CYCLE-A" }),
    ])).rejects.toThrow(/ANIMAL_IMPORT_ROW_INVALID/);
    await expect(importRows(db, "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", [animal("FUTURE-1", { arrival_date: "2027-01-01" })]))
      .rejects.toThrow(/ANIMAL_IMPORT_ROW_INVALID/);
    expect(Number((await db.query<{ count: number }>("select count(*)::int as count from animals")).rows[0].count)).toBe(countBeforeFailure);

    const reusable = animal("SOLD-REUSE");
    await db.exec("reset role; insert into public.animals(tag,source,arrival_date) values ('SOLD-REUSE','purchased','2026-01-01');");
    const legacy = (await db.query<{ id: string }>("select id from public.animals where tag='SOLD-REUSE'")).rows[0];
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}';
      select public.close_animal('${legacy.id}','dead',public.farm_today(),'Synthetic QA close',null,null);`);
    const reused = await importRows(db, "ffffffff-ffff-4fff-8fff-ffffffffffff", [reusable]);
    expect(reused.rows[0].import_animals).toMatchObject({ imported_count: 1 });

    const undoOkay = await importRows(db, "12121212-1212-4212-8212-121212121212", [animal("UNDO-OK")]);
    const undoRun = undoOkay.rows[0].import_animals.run_id as string;
    const undone = await db.query<{ undo_animal_import: Record<string, unknown> }>(
      "select public.undo_animal_import($1::uuid,$2::text)", [undoRun, "QA cleanup"],
    );
    expect(undone.rows[0].undo_animal_import).toMatchObject({ deleted_count: 1 });
    expect(Number((await db.query<{ count: number }>("select count(*)::int as count from animals where tag='UNDO-OK'")).rows[0].count)).toBe(0);

    const family = await importRows(db, "25252525-2525-4525-8525-252525252525", [
      animal("UNDO-FAMILY-MOM", { birth_date: "2020-01-01", arrival_date: "2020-01-01" }),
      animal("UNDO-FAMILY-CALF", { category: "calf", source: "born", birth_date: "2025-01-01", arrival_date: "2025-01-01", mother_tag: "UNDO-FAMILY-MOM" }),
    ]);
    const familyRun = family.rows[0].import_animals.run_id as string;
    await db.query("select public.undo_animal_import($1::uuid,$2::text)", [familyRun, "QA family undo"]);
    expect(Number((await db.query<{ count: number }>("select count(*)::int as count from animals where import_run_id=$1", [familyRun])).rows[0].count)).toBe(0);

    await db.exec("reset role; update private.farm_subscription set expires_on='2026-12-16' where singleton=true; set role authenticated; set request.jwt.claim.sub = '" + owner + "';");
    await expect(importRows(db, "19191919-1919-4919-8919-191919191919", [animal("LOCKED-IMPORT")]))
      .rejects.toThrow(/SUBSCRIPTION_EXPIRED/);
    await db.exec("reset role; update private.farm_subscription set expires_on=null where singleton=true; set role authenticated; set request.jwt.claim.sub = '" + owner + "';");

    const blockedByMilk = await importRows(db, "13131313-1313-4313-8313-131313131313", [animal("UNDO-MILK")]);
    const milkRun = blockedByMilk.rows[0].import_animals.run_id as string;
    const milkId = (await db.query<{ id: string }>("select id from animals where tag='UNDO-MILK'")).rows[0].id;
    await db.exec(`reset role;
      insert into public.milk_shifts(milk_date,shift,total_litres,mode) values (public.farm_today(),'morning',5,'per_animal')
      on conflict (milk_date,shift) do update set total_litres=greatest(public.milk_shifts.total_litres,5),mode='per_animal';
      insert into public.animal_milk(shift_id,animal_id,litres) select id,'${milkId}',5 from public.milk_shifts where milk_date=public.farm_today() and shift='morning';
      set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    await expect(db.query("select public.undo_animal_import($1::uuid,$2::text)", [milkRun, "QA cleanup"]))
      .rejects.toThrow(/ANIMAL_IMPORT_UNDO_BLOCKED/);

    const blockedByHealth = await importRows(db, "14141414-1414-4414-8414-141414141414", [animal("UNDO-HEALTH")]);
    const healthRun = blockedByHealth.rows[0].import_animals.run_id as string;
    const healthId = (await db.query<{ id: string }>("select id from animals where tag='UNDO-HEALTH'" )).rows[0].id;
    await db.exec(`reset role; insert into public.health_events(animal_id,event_date,kind,title) values ('${healthId}',public.farm_today(),'checkup','Synthetic QA'); set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    await expect(db.query("select public.undo_animal_import($1::uuid,$2::text)", [healthRun, "QA cleanup"]))
      .rejects.toThrow(/ANIMAL_IMPORT_UNDO_BLOCKED/);

    const mastitisImport = await importRows(db, "20202020-2020-4020-8020-202020202020", [animal("UNDO-MASTITIS")]);
    const mastitisRun = mastitisImport.rows[0].import_animals.run_id as string;
    const mastitisAnimalId = (await db.query<{ id: string }>("select id from public.animals where tag='UNDO-MASTITIS'")).rows[0].id;
    await db.exec("reset role;");
    const mastitisHealth = await db.query<{ id: string }>(
      "insert into public.health_events(animal_id,event_date,kind,title) values ($1,public.farm_today(),'checkup','Synthetic Mastitis QA') returning id",
      [mastitisAnimalId],
    );
    await db.query(`insert into public.mastitis_cases(animal_id,health_event_id,case_date,scope,request_id,request_payload)
      values ($1,$2,public.farm_today(),'unknown','21212121-2121-4121-8121-212121212121','{}'::jsonb)`,
      [mastitisAnimalId, mastitisHealth.rows[0].id]);
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    await expect(db.query("select public.undo_animal_import($1::uuid,$2::text)", [mastitisRun, "QA cleanup"]))
      .rejects.toThrow(/ANIMAL_IMPORT_UNDO_BLOCKED/);

    const childImport = await importRows(db, "22222222-2222-4222-8222-222222222222", [animal("UNDO-CHILD-PARENT")]);
    const childRun = childImport.rows[0].import_animals.run_id as string;
    const parentId = (await db.query<{ id: string }>("select id from public.animals where tag='UNDO-CHILD-PARENT'")).rows[0].id;
    await db.exec("reset role;");
    await db.query(`insert into public.animals(tag,sex,category,source,arrival_date,mother_id)
      values ('UNDO-CHILD-RECORD','female','calf','purchased',public.farm_today(),$1)`, [parentId]);
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    await expect(db.query("select public.undo_animal_import($1::uuid,$2::text)", [childRun, "QA cleanup"]))
      .rejects.toThrow(/ANIMAL_IMPORT_UNDO_BLOCKED/);

    const linkedCalf = await importRows(db, "26262626-2626-4626-8626-262626262626", [animal("UNDO-CALVING-CALF", { category: "calf" })]);
    const linkedCalfRun = linkedCalf.rows[0].import_animals.run_id as string;
    const linkedCalfId = (await db.query<{ id: string }>("select id from public.animals where tag='UNDO-CALVING-CALF'")).rows[0].id;
    await db.exec("reset role; set app.record_calving='on'; insert into public.animals(tag,source,arrival_date) values ('QA-CALVING-MOTHER','purchased',public.farm_today());");
    await db.query("insert into public.calvings(animal_id,calving_date,outcome,calf_id) values ((select id from public.animals where tag='QA-CALVING-MOTHER'),public.farm_today(),'alive',$1)", [linkedCalfId]);
    await db.query("insert into public.calving_offspring(calving_id,birth_order,outcome,animal_id,sex,tag_at_birth) values ((select id from public.calvings where calf_id=$1),1,'alive',$1,'female','UNDO-CALVING-CALF')", [linkedCalfId]);
    await db.exec("reset app.record_calving; set role authenticated; set request.jwt.claim.sub = '" + owner + "';");
    await expect(db.query("select public.undo_animal_import($1::uuid,$2::text)", [linkedCalfRun, "QA cleanup"]))
      .rejects.toThrow(/ANIMAL_IMPORT_UNDO_BLOCKED/);

    const historicalAnimal = await importRows(db, "27272727-2727-4727-8727-272727272727", [animal("UNDO-HISTORY")]);
    const historyRun = historicalAnimal.rows[0].import_animals.run_id as string;
    const historyAnimalId = (await db.query<{ id: string }>("select id from public.animals where tag='UNDO-HISTORY'")).rows[0].id;
    await db.exec("reset role;");
    await db.query("insert into public.historical_records(source_key,kind,source_workbook,source_sheet,source_cell,source_file_sha256,row_sha256,animal_id) values ($1,'animal_event','synthetic-qa.xlsx','Janwar','A2',$2,$3,$4)",
      ["d".repeat(64), "e".repeat(64), "f".repeat(64), historyAnimalId]);
    await db.exec("set role authenticated; set request.jwt.claim.sub = '" + owner + "';");
    await expect(db.query("select public.undo_animal_import($1::uuid,$2::text)", [historyRun, "QA cleanup"]))
      .rejects.toThrow(/ANIMAL_IMPORT_UNDO_BLOCKED/);

    const expired = await importRows(db, "15151515-1515-4515-8515-151515151515", [animal("UNDO-OLD")]);
    const expiredRun = expired.rows[0].import_animals.run_id as string;
    await db.exec(`reset role; update public.animal_import_runs set created_at=now()-interval '25 hours' where id='${expiredRun}'; set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    await expect(db.query("select public.undo_animal_import($1::uuid,$2::text)", [expiredRun, "QA cleanup"]))
      .rejects.toThrow(/ANIMAL_IMPORT_UNDO_EXPIRED/);

    const staffId = "33333333-3333-4333-8333-333333333333";
    await db.exec(`reset role;
      insert into public.staff(id,name,phone,active) values ('${staffId}','QA worker','03001234567',true);`);
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${worker}';`);
    await expect(importRows(db, "23232323-2323-4323-8323-232323232323", [animal("WORKER-DENIED")]))
      .rejects.toThrow(/ANIMAL_IMPORT_NOT_ALLOWED/);
    await db.exec(`reset role;`);
    await db.query("select public.create_super_worker($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::text,private.standard_assistant_permissions())",
      ["44444444-4444-4444-8444-444444444444", owner, worker, staffId, "qa-worker@example.invalid", "12345678901234567890"]);
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${worker}';`);
    const workerImport = await importRows(db, "16161616-1616-4616-8616-161616161616", [animal("WORKER-OK")]);
    expect(workerImport.rows[0].import_animals).toMatchObject({ imported_count: 1 });
    const workerRunId = workerImport.rows[0].import_animals.run_id as string;
    await db.exec("reset role; set role authenticated; set request.jwt.claim.sub = '" + owner + "';");
    expect((await db.query<{ actor_name: string }>("select actor_name from public.animal_import_runs where id=$1", [workerRunId])).rows[0].actor_name)
      .toBe("QA worker");
    await db.exec("reset role; update private.super_worker_access set permissions=jsonb_set(permissions,'{animals.create}','false'); set role authenticated; set request.jwt.claim.sub = '" + worker + "';");
    await expect(importRows(db, "17171717-1717-4717-8717-171717171717", [animal("WORKER-DENIED")]))
      .rejects.toThrow(/ANIMAL_IMPORT_NOT_ALLOWED/);
    await db.exec("reset role; set role anon;");
    await expect(importRows(db, "18181818-1818-4818-8818-181818181818", [animal("ANON-DENIED")]))
      .rejects.toThrow();
  } finally { await db.close(); }
}, 60_000);

it("allows the explicitly enabled demo RPC grant and keeps import history private", async () => {
  const db = await freshFarmDb({ farmDay: "2026-12-17", demoAccess: true });
  try {
    await db.exec("set role anon;");
    const imported = await importRows(db, "31313131-3131-4131-8131-313131313131", [animal("DEMO-ONLY")]);
    expect(imported.rows[0].import_animals).toMatchObject({ imported_count: 1, already_imported: false });
    await expect(db.query("select count(*) from public.animal_import_runs")).rejects.toThrow(/permission denied/);
  } finally { await db.close(); }
}, 60_000);
