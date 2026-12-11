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

async function save(date: string, total: number, mode: "total" | "per_animal", animalRows: { animal_id: string; litres: number }[], deliveries: { customer_id: string; litres: number }[] = [], shift = "morning") {
  return db.query(`select public.save_milk_entry_with_dispositions(
    $1::date,$6::text,$2::numeric,$3::text,$4::jsonb,$5::jsonb,'[]'::jsonb,null,'')`,
  [date,total,mode,JSON.stringify(animalRows),JSON.stringify(deliveries),shift]);
}

test("per-animal withdrawal withholds only affected milk and never creates a sale or payment", async () => {
  await treatment(heldAnimal,"2026-12-10","2026-12-10","2026-12-12","Withdrawal period A");
  await save("2026-12-10",28,"per_animal",[
    {animal_id:heldAnimal,litres:8},{animal_id:healthyAnimal,litres:20},
  ],[{customer_id:buyer,litres:20}]);
  await db.exec("set constraints all immediate");

  expect((await db.query(`select disposition_type,category,litres::text from milk_dispositions
    where milk_date='2026-12-10' and disposition_type='withheld'`)).rows).toEqual([
    {disposition_type:"withheld",category:"treatment_withdrawal",litres:"8.00"},
  ]);
  expect((await db.query(`select allocated_litres::text,remaining_litres::text,khata_amount::text
    from milk_day_distribution_summary('2026-12-10')`)).rows[0]).toEqual({
      allocated_litres:"28.00",remaining_litres:"0.00",khata_amount:"4000.00",
    });
  expect((await db.query(`select available_litres::text,closing_litres::text
    from milk_report_daily('2026-12-10','2026-12-10')`)).rows[0]).toEqual({
      available_litres:"28.00",closing_litres:"0.00",
    });
  expect((await db.query(`select allocated_litres::text,remaining_litres::text
    from milk_report_distribution_daily('2026-12-10','2026-12-10')`)).rows[0]).toEqual({
      allocated_litres:"28.00",remaining_litres:"0.00",
    });
  expect((await db.query(`select closing_litres::text from milk_report_distribution_summary('2026-12-10','2026-12-10')`)).rows[0])
    .toEqual({closing_litres:"0.00"});
  expect((await db.query<{ count: number }>("select count(*)::int count from payments")).rows[0].count).toBe(0);
  expect((await db.query<{ count: number }>("select count(*)::int count from expenses where note='Withdrawal period A'")).rows[0].count).toBe(0);
  await expect(save("2026-12-10",28,"per_animal",[
    {animal_id:heldAnimal,litres:8},{animal_id:healthyAnimal,litres:20},
  ],[{customer_id:buyer,litres:21}],"evening")).rejects.toThrow(/MILK_WITHDRAWAL_ALLOCATION_BLOCKED|MILK_DISTRIBUTION_EXCEEDS_AVAILABLE/);
});

test("total-only production is held conservatively, overlapping periods use the later expiry, then sales resume", async () => {
  // Re-use the active first period, then add a later overlapping period.
  await treatment(heldAnimal,"2026-12-11","2026-12-12","2026-12-14","Withdrawal period B");
  await save("2026-12-11",50,"total",[],[]);
  await db.exec("set constraints all immediate");
  expect((await db.query(`select litres::text from milk_dispositions where milk_date='2026-12-11' and disposition_type='withheld'`)).rows)
    .toEqual([{litres:"50.00"}]);

  expect((await db.query(`select withdrawal_until::text,period_count::int from milk_withdrawal_animals('2026-12-12')`)).rows[0])
    .toEqual({withdrawal_until:"2026-12-14",period_count:2});
  expect((await db.query(`select withdrawal_until::text,period_count::int from milk_withdrawal_animals('2026-12-13')`)).rows[0])
    .toEqual({withdrawal_until:"2026-12-14",period_count:1});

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
  const priorHealthCount = (await db.query<{count:number}>("select count(*)::int count from health_events")).rows[0].count;
  const priorAuditCount = (await db.query<{count:number}>("select count(*)::int count from milk_withdrawal_audit")).rows[0].count;

  await expect(treatment(heldAnimal,"2026-12-09","2026-12-09","2026-12-11","Backdated conflict"))
    .rejects.toThrow("MILK_WITHDRAWAL_ALLOCATION_CONFLICT");
  expect((await db.query<{count:number}>("select count(*)::int count from health_events")).rows[0].count).toBe(priorHealthCount);
  expect((await db.query<{count:number}>("select count(*)::int count from milk_withdrawal_audit")).rows[0].count).toBe(priorAuditCount);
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
  await db.query(`select public.correct_milk_withdrawal($1,$2,'2026-12-10','2026-12-13',false,'Vet label rechecked')`,[withdrawal.id,withdrawal.version]);
  await expect(db.query(`select public.correct_milk_withdrawal($1,2,'2026-12-09','2026-12-13',false,'Start predates treatment')`,[withdrawal.id]))
    .rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await expect(db.query(`select public.correct_milk_withdrawal($1,1,'2026-12-10','2026-12-13',false,'Stale update')`,[withdrawal.id]))
    .rejects.toThrow("MILK_WITHDRAWAL_STALE");
  expect((await db.query(`select reason,before_row->>'until_date' before_until,after_row->>'until_date' after_until,
    actor_id is not null actor_recorded from milk_withdrawal_audit where withdrawal_id=$1 order by changed_at`,[withdrawal.id])).rows)
    .toMatchObject([{reason:"Treatment withdrawal period recorded",before_until:null,after_until:"2026-12-12",actor_recorded:true},
      {reason:"Vet label rechecked",before_until:"2026-12-12",after_until:"2026-12-13",actor_recorded:true}]);
  await db.exec("reset role; reset request.jwt.claim.sub");
});

test("database rejects future withdrawal start dates and missing per-animal attribution", async () => {
  await expect(treatment(healthyAnimal,"2026-12-15","2026-12-16","2026-12-20","Future hold"))
    .rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await expect(treatment(healthyAnimal,"2026-12-15","2026-12-14","2026-12-20","Hold predates treatment"))
    .rejects.toThrow("MILK_WITHDRAWAL_DATES_INVALID");
  await treatment(attributionAnimal,"2026-12-15","2026-12-15","2026-12-15","Missing animal attribution");
  await expect(save("2026-12-15",10,"per_animal",[{animal_id:healthyAnimal,litres:10}],[]))
    .rejects.toThrow(/MILK_WITHDRAWAL_ANIMAL_ENTRY_REQUIRED/);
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

test("month-locked withdrawal records cannot be edited or cancelled", async () => {
  const eventId = await treatment(attributionAnimal,"2026-12-15","2026-12-15","2026-12-15","Locked withdrawal");
  const withdrawal = (await db.query<{id:string;version:number}>(
    "select id,version from milk_withdrawal_periods where health_event_id=$1",[eventId])).rows[0];
  await db.query("insert into month_locks(month,note) values ('2026-12-01','closed for test')");
  await expect(db.query(`select public.correct_milk_withdrawal($1,$2,null,null,true,'Reviewed cancellation')`,[withdrawal.id,withdrawal.version]))
    .rejects.toThrow("MONTH_LOCKED");
});
