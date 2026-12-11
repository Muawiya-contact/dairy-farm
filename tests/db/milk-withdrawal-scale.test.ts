import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

test("two years of milk shifts, 300 animals, and 50 holds remain reportable", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-15" });
  try {
    await db.exec(`
      insert into public.animals(tag,arrival_date,milking_status)
      select 'SCALE-' || lpad(n::text,3,'0'),'2024-12-15','milking'
      from generate_series(1,300) n;

      with numbered as (
        select id,row_number() over(order by tag) n from public.animals where tag like 'SCALE-%'
      ), events as (
        insert into public.health_events(animal_id,event_date,kind,title,cost)
        select id,case when n=50 then date '2026-12-12' else date '2024-12-15' + ((n-1)*14)::int end,
          'treatment','Local scale QA ' || n,0
        from numbered where n<=50
        returning id,animal_id,event_date
      )
      insert into public.milk_withdrawal_periods(health_event_id,animal_id,starts_on,until_date)
      select id,animal_id,event_date,event_date + case when event_date=date '2026-12-12' then 2 else 3 end
      from events;

      begin;
      set constraints all deferred;
      insert into public.milk_shifts(milk_date,shift,total_litres,mode)
      select day::date,shift,100,'total'
      from generate_series(date '2024-12-15',date '2026-12-14',interval '1 day') day
      cross join (values ('morning'),('evening')) shifts(shift);
      insert into public.milk_dispositions(milk_date,shift_id,disposition_type,category,litres,note)
      select s.milk_date,s.id,'withheld','treatment_withdrawal',100,'Local scale fixture'
      from public.milk_shifts s where exists (
        select 1 from public.milk_withdrawal_periods w
        where w.voided_at is null and w.starts_on<=s.milk_date and w.until_date>=s.milk_date
      );
      set constraints all immediate;
      commit;
    `);

    const shiftCount = (await db.query<{ count: number }>("select count(*)::int count from public.milk_shifts")).rows[0].count;
    const animalCount = (await db.query<{ count: number }>("select count(*)::int count from public.animals where tag like 'SCALE-%'")).rows[0].count;
    const holdCount = (await db.query<{ count: number }>("select count(*)::int count from public.milk_withdrawal_periods where voided_at is null")).rows[0].count;
    expect({animalCount,shiftCount,holdCount}).toEqual({animalCount:300,shiftCount:1460,holdCount:50});

    const reportStarted = performance.now();
    const [daily, shifts, heldRows] = await Promise.all([
      db.query("select * from public.milk_report_daily('2024-12-15','2026-12-14')"),
      db.query("select * from public.milk_report_distribution_shifts('2024-12-15','2026-12-14')"),
      db.query("select * from public.milk_withdrawal_report_distribution('2024-12-15','2026-12-14')"),
    ]);
    const reportMs = Math.round(performance.now()-reportStarted);
    expect(daily.rows).toHaveLength(730);
    expect(shifts.rows).toHaveLength(1460);
    expect(heldRows.rows.length).toBeGreaterThan(300);

    const entryStarted = performance.now();
    const [daySummary, shiftSummary, heldAnimals] = await Promise.all([
      db.query("select * from public.milk_day_distribution_summary('2026-12-14')"),
      db.query("select * from public.milk_shift_distribution_summary('2026-12-14')"),
      db.query("select * from public.milk_withdrawal_animals('2026-12-14')"),
    ]);
    const entryMs = Math.round(performance.now()-entryStarted);
    expect(daySummary.rows).toHaveLength(1);
    expect(shiftSummary.rows).toHaveLength(2);
    expect(heldAnimals.rows).toHaveLength(1);

    console.info(`PR152_SCALE_TIMING animals=${animalCount} shifts=${shiftCount} holds=${holdCount} report_ms=${reportMs} milk_entry_ms=${entryMs}`);
  } finally { await db.close(); db = undefined; }
}, 120_000);
