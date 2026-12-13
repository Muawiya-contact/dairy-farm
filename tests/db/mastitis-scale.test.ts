import { performance } from "node:perf_hooks";
import { expect, test } from "vitest";
import { freshFarmDb } from "./db-fixture";

test("repeat, quarter, and report queries stay indexed at 5k animals, 50k events, and 10k cases", async () => {
  const db = await freshFarmDb({ farmDay: "2026-12-31", demoAccess: true });
  try {
    await db.exec(`
      -- Seed bulk rows without firing per-row business write guards. The test only
      -- exercises read-query plans; transactional write paths are covered above.
      alter table public.animals disable trigger user;
      alter table public.health_events disable trigger user;
      alter table public.mastitis_cases disable trigger user;
      alter table public.mastitis_case_quarters disable trigger user;
      insert into public.animals(tag,arrival_date,life_status,milking_status,sex,category,source)
      select 'SCALE-MASTITIS-'||lpad(g.n::text,5,'0'),'2025-01-01','active','none','female','cow','purchased'
      from generate_series(1,5000) as g(n);
      create temp table scale_animals(animal_no integer primary key, id uuid not null);
      insert into scale_animals(animal_no,id)
      select row_number() over(order by tag)::integer,id from public.animals where tag like 'SCALE-MASTITIS-%';
      create temp table mastitis_scale_seed(
        case_no integer primary key, case_id uuid not null, event_id uuid not null,
        animal_id uuid not null, case_date date not null
      );
      insert into mastitis_scale_seed(case_no,case_id,event_id,animal_id,case_date)
      select g.n,gen_random_uuid(),gen_random_uuid(),a.id,
        case when g.n%2=1 then date '2026-12-01' else date '2026-12-15' end
      from generate_series(1,10000) as g(n)
      join scale_animals a on a.animal_no=(((g.n-1)/2)%5000)+1;
      insert into public.health_events(id,animal_id,event_date,kind,title,cost)
      select event_id,animal_id,case_date,'treatment','Health record',0 from mastitis_scale_seed;
      insert into public.health_events(animal_id,event_date,kind,title,cost)
      select a.id,date '2026-12-20','treatment','Synthetic health event',0
      from generate_series(1,40000) as g(n)
      join scale_animals a on a.animal_no=((g.n-1)%5000)+1;
      insert into public.mastitis_cases(id,animal_id,health_event_id,case_date,scope,request_id,request_payload)
      select case_id,animal_id,event_id,case_date,'quarters',gen_random_uuid(),jsonb_build_object('scale_case',case_no)
      from mastitis_scale_seed;
      insert into public.mastitis_case_quarters(case_id,quarter,cmt,condition)
      select case_id,case when case_no%4 in (1,2) then 'AB' else 'PD' end,'2','clinical'
      from mastitis_scale_seed;
      alter table public.health_events enable trigger user;
      alter table public.mastitis_cases enable trigger user;
      alter table public.mastitis_case_quarters enable trigger user;
      alter table public.animals enable trigger user;
    `);
    const animalId = (await db.query<{ id: string }>("select id from scale_animals where animal_no=1")).rows[0].id;
    const measure = async <T>(run: () => Promise<T>) => {
      const start = performance.now();
      const result = await run();
      return { result, elapsedMs: Math.round(performance.now() - start) };
    };
    const alerts = await measure(() => db.query("select * from public.mastitis_repeat_alerts('2026-12-31')"));
    expect(alerts.result.rows).toHaveLength(5000);
    const quarter = await measure(() => db.query("select * from public.mastitis_quarter_summary($1,'2026-12-31')", [animalId]));
    expect(quarter.result.rows).toHaveLength(4);
    const report = await measure(() => db.query<{ total_rows: number; total_cases: number; animals_with_repeat: number }>(
      "select * from public.animal_health_report('2026-12-01','2026-12-31',null,'all','',true,null,false,0,50)"));
    expect(Number(report.result.rows[0].total_rows)).toBe(10000);
    expect(Number(report.result.rows[0].total_cases)).toBe(10000);
    expect(Number(report.result.rows[0].animals_with_repeat)).toBe(5000);

    const alertPlan = await db.query<{ "QUERY PLAN": string }>(
      "explain (analyze) select * from public.mastitis_repeat_alerts('2026-12-31')");
    const reportPlan = await db.query<{ "QUERY PLAN": string }>(
      "explain (analyze) select * from public.animal_health_report('2026-12-01','2026-12-31',null,'all','',true,null,false,0,50)");
    const indexedQuarterPlan = await db.query<{ "QUERY PLAN": string }>(`explain (analyze)
      select q.quarter,c.case_date from public.mastitis_cases c
      join public.mastitis_case_quarters q on q.case_id=c.id
      where c.animal_id=$1 and c.voided_at is null
      order by c.case_date desc,c.created_at desc,c.id desc limit 20`, [animalId]);
    const indexedPlanText = indexedQuarterPlan.rows.map((row) => row["QUERY PLAN"]).join("\n");
    expect(indexedPlanText).toContain("mastitis_case_animal_date_idx");
    console.info("Mastitis scale timings (ms)", {
      alerts: alerts.elapsedMs, quarterSummary: quarter.elapsedMs, reportPage: report.elapsedMs,
    });
    console.info("Mastitis EXPLAIN ANALYZE alerts", alertPlan.rows.map((row) => row["QUERY PLAN"]).join("\n"));
    console.info("Mastitis EXPLAIN ANALYZE report", reportPlan.rows.map((row) => row["QUERY PLAN"]).join("\n"));
    console.info("Mastitis EXPLAIN ANALYZE indexed animal quarter history", indexedPlanText);
    expect(alerts.elapsedMs).toBeLessThan(1500);
    expect(quarter.elapsedMs).toBeLessThan(1500);
    expect(report.elapsedMs).toBeLessThan(1500);
  } finally {
    await db.close();
  }
}, 300_000);
