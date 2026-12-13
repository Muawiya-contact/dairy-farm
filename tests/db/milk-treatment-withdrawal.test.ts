import { afterAll, beforeAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite;
let heldAnimal: string;
let healthyAnimal: string;
let auditAnimal: string;
let attributionAnimal: string;
let dryAnimal: string;
let buyer: string;

beforeAll(async () => {
  db = await freshFarmDb({ farmDay: "2026-12-15", demoAccess: true });
  heldAnimal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values ('WITHDRAW-101','2025-01-01','milking') returning id`)).rows[0].id;
  healthyAnimal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values ('CLEAR-102','2025-01-01','milking') returning id`)).rows[0].id;
  auditAnimal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values ('AUDIT-103','2025-01-01','milking') returning id`)).rows[0].id;
  attributionAnimal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values ('ATTRIBUTION-104','2025-01-01','milking') returning id`)).rows[0].id;
  dryAnimal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values ('DRY-105','2025-01-01','dry') returning id`)).rows[0].id;
  buyer = (await db.query<{ id: string }>(`insert into customers(name,kind,opening_date)
    values ('Withdrawal test buyer','regular','2026-01-01') returning id`)).rows[0].id;
  await db.query("insert into customer_rates(customer_id,rate,effective_from) values ($1,200,'2026-01-01')", [buyer]);
}, 30_000);

afterAll(async () => { await db?.close(); });

async function treatment(animalId: string, eventDate: string, startsOn: string, untilDate: string, title: string) {
  const result = await db.query<{ id: string }>(`select public.record_treatment_withdrawal_event(
    $1::uuid,$2::date,'treatment',$3,0,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,
    $4::date,$5::date) as id`, [animalId,eventDate,title,startsOn,untilDate]);
  return result.rows[0].id;
}

async function save(date: string, total: number, mode: "total" | "per_animal", animalRows: { animal_id: string; litres: number }[], deliveries: { customer_id: string; litres: number }[] = [], shift = "morning", quality: [number | null, number | null, number | null, number | null] = [null,null,null,null]) {
  return db.query(`select public.save_milk_entry_with_dispositions(
    $1::date,$6::text,$2::numeric,$3::text,$4::jsonb,$5::jsonb,'[]'::jsonb,null,'',$7::numeric,$8::numeric,$9::numeric,$10::numeric,'{}')`,
  [date,total,mode,JSON.stringify(animalRows),JSON.stringify(deliveries),shift,...quality]);
}

test("per-animal withdrawal withholds only affected milk and never creates a sale or payment", async () => {
  await treatment(heldAnimal,"2026-12-10","2026-12-10","2026-12-12","Withdrawal period A");
  await save("2026-12-10",28,"per_animal",[
    {animal_id:heldAnimal,litres:8},{animal_id:healthyAnimal,litres:20},
  ],[{customer_id:buyer,litres:20}],"morning",[4.2,8.5,28,4]);
  await db.exec("set constraints all immediate");

  expect((await db.query(`select disposition_type,category,litres::text from milk_dispositions
    where milk_date='2026-12-10' and disposition_type='withheld'`)).rows).toEqual([
    {disposition_type:"withheld",category:"treatment_withdrawal",litres:"8.00"},
  ]);
  expect((await db.query(`select fat_percent::text,snf_percent::text,lr::text,temperature_c::text
    from milk_shifts where milk_date='2026-12-10' and shift='morning'`)).rows).toEqual([
      {fat_percent:"4.20",snf_percent:"8.50",lr:"28.00",temperature_c:"4.0"},
    ]);
  expect((await db.query(`select allocated_litres::text,remaining_litres::text,khata_litres::text,
      cash_litres::text,khata_amount::text
    from milk_day_distribution_summary('2026-12-10')`)).rows[0]).toEqual({
      allocated_litres:"28.00",remaining_litres:"0.00",khata_litres:"20.00",
      cash_litres:"0",khata_amount:"4000.00",
    });
  expect((await db.query(`select available_litres::text,sold_litres::text,charity_litres::text,
      farm_use_litres::text,wasted_litres::text,closing_litres::text
    from milk_report_daily('2026-12-10','2026-12-10')`)).rows[0]).toEqual({
      available_litres:"28.00",sold_litres:"20.00",charity_litres:"0",
      farm_use_litres:"0",wasted_litres:"0",closing_litres:"0.00",
    });
  expect((await db.query(`select allocated_litres::text,remaining_litres::text
    from milk_report_distribution_daily('2026-12-10','2026-12-10')`)).rows[0]).toEqual({
      allocated_litres:"28.00",remaining_litres:"0.00",
    });
  expect((await db.query(`select cash_litres::text,cash_sale_amount::text,galla_cash_received::text,
      khata_delivery_amount::text from milk_report_distribution_shifts('2026-12-10','2026-12-10')`)).rows[0]).toEqual({
      cash_litres:"0",cash_sale_amount:"0",galla_cash_received:"0",khata_delivery_amount:"4000.00",
    });
  expect((await db.query(`select closing_litres::text from milk_report_distribution_summary('2026-12-10','2026-12-10')`)).rows[0])
    .toEqual({closing_litres:"0.00"});
  expect((await db.query<{ count: number }>("select count(*)::int count from payments")).rows[0].count).toBe(0);
  expect((await db.query<{ count: number }>("select count(*)::int count from expenses")).rows[0].count).toBe(0);
  expect((await db.query<{ count: number }>("select count(*)::int count from expenses where note='Withdrawal period A'")).rows[0].count).toBe(0);
  await expect(save("2026-12-10",28,"per_animal",[
    {animal_id:heldAnimal,litres:8},{animal_id:healthyAnimal,litres:20},
  ],[{customer_id:buyer,litres:21}],"evening")).rejects.toThrow(/MILK_WITHDRAWAL_ALLOCATION_BLOCKED|MILK_DISTRIBUTION_EXCEEDS_AVAILABLE/);
});

test("total-only production is held conservatively, overlapping periods use the later expiry, then sales resume", async () => {
  // Re-use the active first period, then add a later overlapping period.
  await treatment(heldAnimal,"2026-12-11","2026-12-12","2026-12-14","Withdrawal period B");
  await save("2026-12-11",50,"total",[],[],"morning",[4.3,8.6,29,5]);
  await db.exec("set constraints all immediate");
  expect((await db.query(`select litres::text from milk_dispositions where milk_date='2026-12-11' and disposition_type='withheld'`)).rows)
    .toEqual([{litres:"50.00"}]);
  expect((await db.query<{ count: number }>(`select count(*)::int count from milk_dispositions where milk_date='2026-12-11' and disposition_type='withheld'`)).rows[0].count).toBe(1);
  expect((await db.query(`select fat_percent::text,snf_percent::text,lr::text,temperature_c::text
    from milk_shifts where milk_date='2026-12-11' and shift='morning'`)).rows).toEqual([
      {fat_percent:"4.30",snf_percent:"8.60",lr:"29.00",temperature_c:"5.0"},
    ]);
  expect((await db.query<{ held: string }>(`select sum(withheld_litres)::text held from milk_withdrawal_report_distribution('2026-12-11','2026-12-11')`)).rows[0].held).toBe("50.00");

  expect((await db.query(`select withdrawal_until::text,period_count::int from milk_withdrawal_animals('2026-12-12')`)).rows[0])
    .toEqual({withdrawal_until:"2026-12-14",period_count:2});
  expect((await db.query(`select withdrawal_until::text,period_count::int from milk_withdrawal_animals('2026-12-13')`)).rows[0])
    .toEqual({withdrawal_until:"2026-12-14",period_count:1});

  await save("2026-12-12",12,"per_animal",[
    {animal_id:heldAnimal,litres:4},{animal_id:healthyAnimal,litres:8},
  ]);
  await db.exec("set constraints all immediate");
  expect((await db.query(`select litres::text from milk_dispositions d join milk_shifts s on s.id=d.shift_id
    where s.milk_date='2026-12-12' and d.disposition_type='withheld'`)).rows).toEqual([{litres:"4.00"}]);

  await save("2026-12-14",12,"per_animal",[
    {animal_id:heldAnimal,litres:4},{animal_id:healthyAnimal,litres:8},
  ]);
  await db.exec("set constraints all immediate");
  expect((await db.query(`select withdrawal_until::text from milk_withdrawal_animals('2026-12-14') where animal_id=$1`,[heldAnimal])).rows)
    .toEqual([{withdrawal_until:"2026-12-14"}]);
  expect((await db.query(`select litres::text from milk_dispositions where milk_date='2026-12-14' and disposition_type='withheld'`)).rows)
    .toEqual([{litres:"4.00"}]);

  await save("2026-12-13",20,"per_animal",[
    {animal_id:heldAnimal,litres:5},{animal_id:healthyAnimal,litres:15},
  ],[{customer_id:buyer,litres:15}]);
  await db.exec("set constraints all immediate");
  expect((await db.query(`select litres::text from milk_dispositions where milk_date='2026-12-13' and disposition_type='withheld'`)).rows)
    .toEqual([{litres:"5.00"}]);

  await save("2026-12-15",12,"per_animal",[
    {animal_id:heldAnimal,litres:4},{animal_id:healthyAnimal,litres:8},
  ],[{customer_id:buyer,litres:12}]);
  await db.exec("set constraints all immediate");
  expect((await db.query<{ count: number }>(`select count(*)::int count from milk_dispositions where milk_date='2026-12-15' and disposition_type='withheld'`)).rows[0].count).toBe(0);
});

test("a backdated hold that conflicts with existing sales rolls back the treatment and audit", async () => {
  await save("2026-12-09",20,"per_animal",[
    {animal_id:heldAnimal,litres:5},{animal_id:healthyAnimal,litres:15},
  ],[{customer_id:buyer,litres:17}]);
  await db.exec("set constraints all immediate");
  const before = (await db.query<{ health: number; audit: number; periods: number; dispositions: number }>(`select
      (select count(*)::int from health_events) health,
      (select count(*)::int from milk_withdrawal_audit) audit,
      (select count(*)::int from milk_withdrawal_periods) periods,
      (select count(*)::int from milk_dispositions where milk_date='2026-12-09') dispositions`)).rows[0];

  await expect(treatment(heldAnimal,"2026-12-09","2026-12-09","2026-12-11","Backdated conflict"))
    .rejects.toThrow("MILK_WITHDRAWAL_ALLOCATION_CONFLICT");
  expect((await db.query<{ health: number; audit: number; periods: number; dispositions: number }>(`select
      (select count(*)::int from health_events) health,
      (select count(*)::int from milk_withdrawal_audit) audit,
      (select count(*)::int from milk_withdrawal_periods) periods,
      (select count(*)::int from milk_dispositions where milk_date='2026-12-09') dispositions`)).rows[0]).toEqual(before);
});

test("withdrawal correction requires a reason, checks version and month lock, and records an audit trail", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  await db.exec(`insert into auth.users(id) values('${owner}') on conflict do nothing;
    insert into private.app_owner(singleton,user_id) values(true,'${owner}')
      on conflict(singleton) do update set user_id=excluded.user_id;
    set role authenticated; set request.jwt.claim.sub='${owner}';`);
  const eventId = await treatment(auditAnimal,"2026-12-10","2026-12-10","2026-12-12","Audited withdrawal");
  const withdrawal = (await db.query<{id:string;version:number}>(
    "select id,version from milk_withdrawal_periods where health_event_id=$1",[eventId])).rows[0];
  await expect(db.query(`select public.correct_milk_withdrawal($1,1,'2026-12-10','2026-12-13',false,'  ')`,[withdrawal.id]))
    .rejects.toThrow("MILK_WITHDRAWAL_CORRECTION_REASON");
  await expect(db.query(`select public.correct_milk_withdrawal($1,1,'2026-12-10','2026-12-13',false,'ok')`,[withdrawal.id]))
    .rejects.toThrow("MILK_WITHDRAWAL_CORRECTION_REASON");
  await db.query(`select public.correct_milk_withdrawal($1,$2,'2026-12-10','2026-12-13',false,'Vet label rechecked')`,[withdrawal.id,withdrawal.version]);
  await expect(db.query(`select public.correct_milk_withdrawal($1,2,'2026-12-09','2026-12-13',false,'Start predates treatment')`,[withdrawal.id]))
    .rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await expect(db.query(`select public.correct_milk_withdrawal($1,1,'2026-12-10','2026-12-13',false,'Stale update')`,[withdrawal.id]))
    .rejects.toThrow("MILK_WITHDRAWAL_STALE");
  const shortened = await db.query<{ version: number }>(`select public.correct_milk_withdrawal($1,2,'2026-12-10','2026-12-11',false,'Label end date corrected') version`,[withdrawal.id]);
  expect(shortened.rows[0].version).toBe(3);
  const cancelled = await db.query<{ version: number }>(`select public.correct_milk_withdrawal($1,3,null,null,true,'Vet confirmed no milk hold needed') version`,[withdrawal.id]);
  expect(cancelled.rows[0].version).toBe(4);
  expect((await db.query<{ count: number }>(`select count(*)::int count from milk_withdrawal_animals('2026-12-11') where animal_id=$1`,[auditAnimal])).rows[0].count).toBe(0);
  const reopened = await db.query<{ version: number }>(`select public.correct_milk_withdrawal($1,4,'2026-12-10','2026-12-12',false,'Owner confirmed label dates') version`,[withdrawal.id]);
  expect(reopened.rows[0].version).toBe(5);
  expect((await db.query(`select reason,before_row->>'until_date' before_until,after_row->>'until_date' after_until,
    actor_id is not null actor_recorded from milk_withdrawal_audit where withdrawal_id=$1 order by changed_at`,[withdrawal.id])).rows)
    .toMatchObject([{reason:"Treatment withdrawal period recorded",before_until:null,after_until:"2026-12-12",actor_recorded:true},
      {reason:"Vet label rechecked",before_until:"2026-12-12",after_until:"2026-12-13",actor_recorded:true},
      {reason:"Label end date corrected",before_until:"2026-12-13",after_until:"2026-12-11",actor_recorded:true},
      {reason:"Vet confirmed no milk hold needed",before_until:"2026-12-11",after_until:"2026-12-11",actor_recorded:true},
      {reason:"Owner confirmed label dates",before_until:"2026-12-11",after_until:"2026-12-12",actor_recorded:true}]);
  expect((await db.query<{count:number}>("select count(*)::int count from milk_withdrawal_audit where withdrawal_id=$1",[withdrawal.id])).rows[0].count).toBe(5);
  expect((await db.query<{count:number}>("select count(*)::int count from milk_withdrawal_animals('2026-12-11') where animal_id=$1",[auditAnimal])).rows[0].count).toBe(1);
  await db.exec("reset role; reset request.jwt.claim.sub");
});

test("database rejects future withdrawal start dates and missing per-animal attribution", async () => {
  await expect(treatment(healthyAnimal,"2026-12-15","2026-12-16","2026-12-20","Future hold"))
    .rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await expect(treatment(healthyAnimal,"2026-12-15","2026-12-14","2026-12-20","Hold predates treatment"))
    .rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await expect(treatment(healthyAnimal,"2026-12-15","2026-12-15","2026-12-14","End predates start"))
    .rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await expect(treatment(healthyAnimal,"2026-12-15","2026-12-15","2036-12-14","Maximum hold exceeded"))
    .rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await expect(db.query(`select public.record_treatment_withdrawal_event(
    $1,'2026-12-15','checkup','Checkup cannot have a milk hold',0,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,
    '2026-12-15','2026-12-15')`,[healthyAnimal])).rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await treatment(attributionAnimal,"2026-12-15","2026-12-15","2026-12-15","Missing animal attribution");
  await expect(save("2026-12-15",10,"per_animal",[{animal_id:healthyAnimal,litres:10}],[]))
    .rejects.toThrow(/MILK_WITHDRAWAL_ANIMAL_ENTRY_REQUIRED/);
});

test("backdated shifts also require an explicit zero-or-more milk value for every held milking animal", async () => {
  const retroAnimal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values ('RETRO-HOLD-106','2025-01-01','milking') returning id`)).rows[0].id;
  await treatment(retroAnimal,"2026-12-10","2026-12-10","2026-12-12","Backdated attribution hold");

  await expect(save("2026-12-11",5,"per_animal",[
    {animal_id:healthyAnimal,litres:5},
  ], [], "evening")).rejects.toThrow("MILK_WITHDRAWAL_ANIMAL_ENTRY_REQUIRED");
  expect((await db.query<{ count: number }>(`select count(*)::int count from milk_shifts
    where milk_date='2026-12-11' and shift='evening'`)).rows[0].count).toBe(0);

  // Earlier tests may have created additional holds that overlap this date.
  // The valid payload must explicitly attribute every actively milking animal.
  const heldRows = (await db.query<{ animal_id: string }>(`select w.animal_id
    from public.milk_withdrawal_animals('2026-12-11') w
    join public.animals a on a.id=w.animal_id
    where a.life_status='active' and a.milking_status='milking'`)).rows;
  const animalRows = [
    ...heldRows.map(({animal_id}) => ({animal_id,litres:0})),
    {animal_id:healthyAnimal,litres:5},
  ];
  expect(animalRows.some(({animal_id}) => animal_id === retroAnimal)).toBe(true);
  await save("2026-12-11",5,"per_animal",animalRows, [], "evening");
  await db.exec("set constraints all immediate");
  expect((await db.query<{ total_litres: string }>(`select total_litres::text from milk_shifts
    where milk_date='2026-12-11' and shift='evening'`)).rows[0].total_litres).toBe("5.00");
  expect((await db.query<{ count: number }>(`select count(*)::int count from milk_dispositions d
    join milk_shifts s on s.id=d.shift_id where s.milk_date='2026-12-11'
      and s.shift='evening' and d.disposition_type='withheld'`)).rows[0].count).toBe(0);
});

test("dry animals under treatment do not require a milk row or create a withheld quantity", async () => {
  await treatment(dryAnimal,"2026-12-15","2026-12-15","2026-12-15","Dry animal treatment");
  await save("2026-12-15",5,"per_animal",[
    {animal_id:healthyAnimal,litres:5},{animal_id:attributionAnimal,litres:0},
  ],[],"evening");
  await db.exec("set constraints all immediate");
  expect((await db.query<{ count: number }>(`select count(*)::int count from milk_dispositions d join milk_shifts s on s.id=d.shift_id
    where s.milk_date='2026-12-15' and s.shift='evening' and d.disposition_type='withheld'`)).rows[0].count).toBe(0);
});

test("correcting an old shift inside an active hold replaces its withheld amount and audit snapshot", async () => {
  const correctionAnimal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values('CORRECT-HOLD-108','2025-01-01','milking') returning id`)).rows[0].id;
  const clearAnimal = (await db.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
    values('CORRECT-CLEAR-109','2025-01-01','milking') returning id`)).rows[0].id;
  await treatment(correctionAnimal,"2026-12-08","2026-12-08","2026-12-09","Historical correction hold");
  await save("2026-12-08",10,"per_animal",[
    {animal_id:correctionAnimal,litres:4},{animal_id:clearAnimal,litres:6},
  ]);
  await db.exec("set constraints all immediate");
  const timestamp = (await db.query<{updated_at:string}>("select updated_at::text from milk_shifts where milk_date='2026-12-08' and shift='morning'")).rows[0].updated_at;
  await db.query(`select public.correct_milk_entry_with_dispositions(
    '2026-12-08','morning',10,'per_animal',
    $1::jsonb,'[]'::jsonb,'[]'::jsonb,$2::timestamptz,'Historical hold correction','Animal litres rechecked')`,
    [JSON.stringify([{animal_id:correctionAnimal,litres:3},{animal_id:clearAnimal,litres:7}]),timestamp]);
  await db.exec("set constraints all immediate");
  expect((await db.query(`select disposition_type,litres::text from milk_dispositions d join milk_shifts s on s.id=d.shift_id
    where s.milk_date='2026-12-08' and d.disposition_type='withheld'`)).rows)
    .toEqual([{disposition_type:"withheld",litres:"3.00"}]);
  expect((await db.query(`select reason,before_row->'dispositions'->0->>'litres' prior_withheld,
      after_row->'dispositions'->0->>'litres' corrected_withheld
    from private.milk_entry_audit where milk_date='2026-12-08' and shift='morning'`)).rows)
    .toEqual([{reason:"Animal litres rechecked",prior_withheld:"4.00",corrected_withheld:"3.00"}]);
});

test("Dopehr holds only the attributed animal and appears once in shift stock", async () => {
  const clearAnimal = (await db.query<{id:string}>(`insert into animals(tag,arrival_date,milking_status)
    values('NOON-CLEAR-107','2025-01-01','milking') returning id`)).rows[0].id;
  await treatment(healthyAnimal,"2026-12-15","2026-12-15","2026-12-15","Noon shift treatment");
  const heldRows = (await db.query<{animal_id:string}>(`select w.animal_id from public.milk_withdrawal_animals('2026-12-15') w
    join public.animals a on a.id=w.animal_id where a.life_status='active' and a.milking_status='milking'`)).rows;
  const animalRows = [...heldRows.filter(({animal_id})=>animal_id!==healthyAnimal).map(({animal_id})=>({animal_id,litres:0})),
    {animal_id:healthyAnimal,litres:3},{animal_id:clearAnimal,litres:2}];
  await save("2026-12-15",5,"per_animal",[
    ...animalRows,
  ],[],"noon");
  await db.exec("set constraints all immediate");
  expect((await db.query(`select shift,total_litres::text from milk_shifts where milk_date='2026-12-15' and shift='noon'`)).rows)
    .toEqual([{shift:"noon",total_litres:"5.00"}]);
  expect((await db.query(`select disposition_type,litres::text from milk_dispositions d join milk_shifts s on s.id=d.shift_id
    where s.milk_date='2026-12-15' and s.shift='noon'`)).rows)
    .toEqual([{disposition_type:"withheld",litres:"3.00"}]);
  const noonStock = (await db.query<{ opening_litres: string; produced_litres: string; allocated_litres: string; remaining_litres: string }>(`select opening_litres::text,produced_litres::text,allocated_litres::text,remaining_litres::text
    from milk_report_distribution_shifts('2026-12-15','2026-12-15') where milk_shift='noon'`)).rows[0];
  expect(noonStock).toMatchObject({produced_litres:"5.00",allocated_litres:"3.00"});
  expect(Number(noonStock.remaining_litres)).toBe(Number(noonStock.opening_litres) + 2);
});

test("report range beginning on the second hold day carries the prior closing balance", async () => {
  const reportDb = await freshFarmDb({ farmDay: "2026-12-15", demoAccess: true });
  try {
    const ids = (await reportDb.query<{ id: string; tag: string }>(`insert into animals(tag,arrival_date,milking_status)
      values('RANGE-HOLD','2025-01-01','milking'),('RANGE-CLEAR','2025-01-01','milking') returning id,tag`)).rows;
    const held = ids.find((animal) => animal.tag === "RANGE-HOLD")!.id;
    const clear = ids.find((animal) => animal.tag === "RANGE-CLEAR")!.id;
    const customer = (await reportDb.query<{ id: string }>(`insert into customers(name,kind,opening_date)
      values('Range QA customer','regular','2026-01-01') returning id`)).rows[0].id;
    await reportDb.query("insert into customer_rates(customer_id,rate,effective_from) values($1,200,'2026-01-01')",[customer]);
    const saveDay = async (date: string,total: number,animals: {animal_id:string;litres:number}[],deliveries: {customer_id:string;litres:number}[]=[],dispositions: object[]=[]) => {
      await reportDb.query(`select public.save_milk_entry_with_dispositions($1,'morning',$2,'per_animal',$3::jsonb,$4::jsonb,$5::jsonb,null,'range-balance QA')`,
        [date,total,JSON.stringify(animals),JSON.stringify(deliveries),JSON.stringify(dispositions)]);
      await reportDb.exec("set constraints all immediate");
    };
    await saveDay("2026-12-06",10,[{animal_id:held,litres:0},{animal_id:clear,litres:10}]);
    await saveDay("2026-12-07",20,[{animal_id:held,litres:4},{animal_id:clear,litres:16}],
      [{customer_id:customer,litres:10}],[
        {disposition_type:"free",category:"charity",litres:1,recipient:"Charity",note:null},
        {disposition_type:"internal",category:"farm_use",litres:1,recipient:null,note:"Farm use"},
        {disposition_type:"wastage",category:"spillage",litres:1,recipient:null,note:"One litre spilled"},
      ]);
    await reportDb.query(`select public.record_treatment_withdrawal_event($1,'2026-12-07','treatment','Range hold',0,
      null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,'2026-12-07','2026-12-08')`,[held]);
    await saveDay("2026-12-08",8,[{animal_id:held,litres:3},{animal_id:clear,litres:5}],[{customer_id:customer,litres:5}]);

    const previous = (await reportDb.query(`select opening_litres::text,produced_litres::text,available_litres::text,
      sold_litres::text,charity_litres::text,farm_use_litres::text,wasted_litres::text,closing_litres::text
      from milk_report_daily('2026-12-07','2026-12-07')`)).rows[0];
    expect(previous).toEqual({opening_litres:"10.00",produced_litres:"20.00",available_litres:"30.00",
      sold_litres:"10.00",charity_litres:"1.00",farm_use_litres:"1.00",wasted_litres:"1.00",closing_litres:"13.00"});

    const middleDay = (await reportDb.query(`select opening_litres::text,produced_litres::text,available_litres::text,
      sold_litres::text,closing_litres::text from milk_report_daily('2026-12-08','2026-12-08')`)).rows[0];
    expect(middleDay).toEqual({opening_litres:"13.00",produced_litres:"8.00",available_litres:"21.00",sold_litres:"5.00",closing_litres:"13.00"});
    const shift = (await reportDb.query(`select opening_litres::text,produced_litres::text,allocated_litres::text,remaining_litres::text
      from milk_report_distribution_shifts('2026-12-08','2026-12-08')`)).rows[0];
    expect(shift).toEqual({opening_litres:"13.00",produced_litres:"8.00",allocated_litres:"8.00",remaining_litres:"13.00"});
    expect((await reportDb.query(`select withheld_litres::text from milk_withdrawal_report_distribution('2026-12-08','2026-12-08')`)).rows)
      .toEqual([{withheld_litres:"3.00"}]);
    expect((await reportDb.query<{ remaining_litres: string }>(`select remaining_litres::text from milk_day_distribution_summary('2026-12-08')`)).rows[0].remaining_litres).toBe("13.00");
    expect((await reportDb.query(`select withheld_litres::text from milk_withdrawal_report_distribution('2026-12-06','2026-12-06')`)).rows).toEqual([]);
    expect((await reportDb.query<{ closing_litres: string }>(`select closing_litres::text from milk_report_daily('2026-12-06','2026-12-06')`)).rows[0].closing_litres).toBe("10.00");
  } finally { await reportDb.close(); }
}, 60_000);

test("month-locked withdrawal records cannot be edited or cancelled", async () => {
  const eventId = await treatment(attributionAnimal,"2026-12-15","2026-12-15","2026-12-15","Locked withdrawal");
  const withdrawal = (await db.query<{id:string;version:number}>(
    "select id,version from milk_withdrawal_periods where health_event_id=$1",[eventId])).rows[0];
  await db.query("insert into month_locks(month,note) values ('2026-12-01','closed for test')");
  await expect(treatment(healthyAnimal,"2026-12-15","2026-12-15","2026-12-15","Creation in locked month"))
    .rejects.toThrow("MONTH_LOCKED");
  await expect(db.query(`select public.correct_milk_withdrawal($1,$2,null,null,true,'Reviewed cancellation')`,[withdrawal.id,withdrawal.version]))
    .rejects.toThrow("MONTH_LOCKED");
});

test("cancelling a hold removes it from reports and restores only unsold held milk to closing stock", async () => {
  const reportDb = await freshFarmDb({ farmDay: "2026-12-15", demoAccess: true });
  try {
    const animal = (await reportDb.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
      values('CANCEL-REPORT-HOLD','2025-01-01','milking') returning id`)).rows[0].id;
    const event = (await reportDb.query<{ id: string }>(`select public.record_treatment_withdrawal_event(
      $1,'2026-12-12','treatment','Cancellation report QA',0,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,
      '2026-12-12','2026-12-14') id`,[animal])).rows[0].id;
    const hold = (await reportDb.query<{ id: string; version: number }>(
      "select id,version from milk_withdrawal_periods where health_event_id=$1",[event])).rows[0];
    await reportDb.query(`select public.save_milk_entry_with_dispositions(
      '2026-12-13','morning',6,'per_animal',$1::jsonb,'[]'::jsonb,'[]'::jsonb,null,'cancel report QA')`,
      [JSON.stringify([{animal_id:animal,litres:6}])]);
    await reportDb.exec("set constraints all immediate");
    expect((await reportDb.query(`select withheld_litres::text from milk_withdrawal_report_distribution('2026-12-13','2026-12-13')`)).rows)
      .toEqual([{withheld_litres:"6.00"}]);

    await reportDb.query(`select public.correct_milk_withdrawal($1,$2,null,null,true,'Vet confirmed no hold')`,[hold.id,hold.version]);
    await reportDb.exec("set constraints all immediate");
    expect((await reportDb.query(`select * from public.milk_withdrawal_overview('2026-12-13')`)).rows).toEqual([]);
    expect((await reportDb.query(`select * from milk_withdrawal_report_distribution('2026-12-13','2026-12-13')`)).rows).toEqual([]);
    expect((await reportDb.query<{ count: number }>(`select count(*)::int count from milk_dispositions
      where disposition_type='withheld' and milk_date='2026-12-13'`)).rows[0].count).toBe(0);
    expect((await reportDb.query(`select remaining_litres::text from milk_day_distribution_summary('2026-12-13')`)).rows[0])
      .toEqual({remaining_litres:"6.00"});
  } finally { await reportDb.close(); }
}, 30_000);

test("non-owner, direct table edits/deletes, health-event deletion, and expired subscription are blocked", async () => {
  const guardDb = await freshFarmDb({ farmDay: "2026-12-15" });
  try {
    const animal = (await guardDb.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
      values('GUARD-ANIMAL','2025-01-01','milking') returning id`)).rows[0].id;
    const owner = "11111111-1111-4111-8111-111111111111";
    const editor = "22222222-2222-4222-8222-222222222222";
    await guardDb.exec(`insert into auth.users(id) values('${owner}'),('${editor}');
      insert into private.app_owner(singleton,user_id) values(true,'${owner}');`);

    await guardDb.exec(`set role authenticated; set request.jwt.claim.sub='${editor}';`);
    await expect(guardDb.query(`select public.record_treatment_withdrawal_event(
      $1,'2026-12-15','treatment','Denied hold',0,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,
      '2026-12-15','2026-12-15')`,[animal])).rejects.toThrow("NOT_ALLOWED");
    await guardDb.exec("reset role; reset request.jwt.claim.sub;");

    await guardDb.exec(`set role authenticated; set request.jwt.claim.sub='${owner}';`);
    const eventId = (await guardDb.query<{ id: string }>(`select public.record_treatment_withdrawal_event(
      $1,'2026-12-15','treatment','Protected hold',0,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,
      '2026-12-15','2026-12-15') id`,[animal])).rows[0].id;
    const holdId = (await guardDb.query<{ id: string }>("select id from milk_withdrawal_periods where health_event_id=$1",[eventId])).rows[0].id;
    await expect(guardDb.query("update public.milk_withdrawal_periods set until_date='2026-12-16' where id=$1",[holdId]))
      .rejects.toThrow(/permission denied/i);
    await expect(guardDb.query("delete from public.milk_withdrawal_periods where id=$1",[holdId]))
      .rejects.toThrow(/permission denied/i);
    await expect(guardDb.query("delete from public.health_events where id=$1",[eventId]))
      .rejects.toThrow(/foreign key|violates.*constraint/i);
    await guardDb.exec("reset role; reset request.jwt.claim.sub;");

    await guardDb.query("update private.farm_subscription set expires_on='2026-12-14' where singleton=true");
    await guardDb.exec(`set role authenticated; set request.jwt.claim.sub='${owner}';`);
    await expect(guardDb.query(`select public.correct_milk_withdrawal($1,1,'2026-12-15','2026-12-15',false,'Subscription expired test')`,[holdId]))
      .rejects.toThrow("SUBSCRIPTION_EXPIRED");
    await guardDb.exec("reset role; reset request.jwt.claim.sub;");
    expect((await guardDb.query("select version,until_date::text from milk_withdrawal_periods where id=$1",[holdId])).rows[0])
      .toEqual({version:1,until_date:"2026-12-15"});
  } finally { await guardDb.close(); }
}, 30_000);

test("demo mode allows the preview owner flow without enabling production anonymous writes", async () => {
  const demoDb = await freshFarmDb({ farmDay: "2026-12-15", demoAccess: true });
  try {
    const animal = (await demoDb.query<{ id: string }>(`insert into animals(tag,arrival_date,milking_status)
      values('DEMO-HOLD','2025-01-01','milking') returning id`)).rows[0].id;
    await demoDb.exec("set role anon;");
    await demoDb.query(`select public.record_treatment_withdrawal_event(
      $1,'2026-12-15','treatment','Demo hold',0,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,
      '2026-12-15','2026-12-15')`,[animal]);
    expect((await demoDb.query<{ count: number }>("select count(*)::int count from public.milk_withdrawal_periods")).rows[0].count).toBe(1);
    await demoDb.exec("reset role;");
  } finally { await demoDb.close(); }
}, 30_000);

test("vaccine and deworming holds reconcile milk, appear on the herd overview, and retain event types in reports", async () => {
  const reportDb = await freshFarmDb({ farmDay: "2026-12-15", demoAccess: true });
  try {
    const animals = (await reportDb.query<{ id: string; tag: string }>(`insert into animals(tag,arrival_date,milking_status)
      values ('VAX-HOLD','2025-01-01','milking'),('DEWORM-HOLD','2025-01-01','milking'),('CLEAR-HOLD','2025-01-01','milking') returning id,tag`)).rows;
    const vax = animals.find((animal) => animal.tag === "VAX-HOLD")!;
    const deworm = animals.find((animal) => animal.tag === "DEWORM-HOLD")!;
    const clear = animals.find((animal) => animal.tag === "CLEAR-HOLD")!;
    const addHold = async (animalId: string, kind: "vaccine" | "deworming", title: string) => reportDb.query(`select public.record_treatment_withdrawal_event(
      $1,'2026-12-15',$2,$3,0,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,
      '2026-12-15','2026-12-15')`, [animalId, kind, title]);
    await addHold(vax.id, "vaccine", "Vaccine hold");
    await addHold(deworm.id, "deworming", "Deworming hold");
    await reportDb.query(`select public.save_milk_entry_with_dispositions(
      '2026-12-15','morning',10,'per_animal',$1::jsonb,'[]'::jsonb,'[]'::jsonb,null,'event type report QA')`,
      [JSON.stringify([{animal_id:vax.id,litres:2},{animal_id:deworm.id,litres:3},{animal_id:clear.id,litres:5}])]);
    await reportDb.exec("set constraints all immediate");

    expect((await reportDb.query(`select tag,withdrawal_until::text from public.milk_withdrawal_overview('2026-12-15')`)).rows)
      .toEqual([{tag:"DEWORM-HOLD",withdrawal_until:"2026-12-15"},{tag:"VAX-HOLD",withdrawal_until:"2026-12-15"}]);
    expect((await reportDb.query(`select * from public.milk_withdrawal_overview('2026-12-16')`)).rows).toEqual([]);
    const report = (await reportDb.query<{ withheld_litres: string; held_animals: { tag: string; event_types: string[] }[] }>(
      `select withheld_litres::text,held_animals from public.milk_withdrawal_report_distribution('2026-12-15','2026-12-15')`)).rows[0];
    expect(report.withheld_litres).toBe("5.00");
    expect(report.held_animals).toEqual([
      expect.objectContaining({tag:"DEWORM-HOLD",event_types:["deworming"]}),
      expect.objectContaining({tag:"VAX-HOLD",event_types:["vaccine"]}),
    ]);
    expect((await reportDb.query<{ count: number }>(`select count(*)::int count from public.milk_dispositions
      where disposition_type='withheld' and milk_date='2026-12-15'`)).rows[0].count).toBe(1);
    expect((await reportDb.query<{ count: number }>(`select count(*)::int count from public.milk_deliveries
      where delivery_date='2026-12-15'`)).rows[0].count).toBe(0);
  } finally { await reportDb.close(); }
}, 30_000);
