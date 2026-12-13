import { afterAll, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

test("inventory balances, alerts, and batch report stay responsive at 5k items / 300k movements / 60k batches", async () => {
  db = await freshFarmDb({ farmDay: "2026-11-25", demo: true });
  try {
    const owner = "11111111-1111-4111-8111-111111111111";
    await db.exec(`
      insert into auth.users(id) values ('${owner}');
      insert into private.app_owner(user_id) values ('${owner}');
      reset role;
      create temporary table pr140_scale_items(item_number integer primary key,item_id uuid not null unique) on commit preserve rows;
      insert into public.inventory_items(name,category_id,base_unit,item_type,minimum_stock,created_by,updated_by)
      select 'Scale QA item ' || lpad(n::text,5,'0'), c.id, 'kg', 'consumable', 50, '${owner}'::uuid, '${owner}'::uuid
      from generate_series(1,5000) n
      cross join lateral (select id from public.inventory_categories order by sort_order limit 1) c;
      insert into pr140_scale_items(item_number,item_id)
      select row_number() over(order by name)::integer,id from public.inventory_items where name like 'Scale QA item %';
      create temporary table pr140_scale_receipts(
        movement_number integer primary key,item_number integer not null,item_id uuid not null,
        movement_id uuid not null unique,lot_id uuid not null unique
      ) on commit preserve rows;
      insert into pr140_scale_receipts
      select g.n,si.item_number,si.item_id,md5('scale-opening-' || g.n)::uuid,md5('scale-lot-' || g.n)::uuid
      from generate_series(1,60000) g(n)
      join pr140_scale_items si on si.item_number=((g.n - 1) / 12) + 1;
      create temporary table pr140_scale_usage(
        movement_number integer primary key,item_number integer not null,item_id uuid not null,
        movement_id uuid not null unique
      ) on commit preserve rows;
      insert into pr140_scale_usage
      select g.n,si.item_number,si.item_id,md5('scale-usage-' || g.n)::uuid
      from generate_series(1,235000) g(n)
      join pr140_scale_items si on si.item_number=((g.n - 1) / 47) + 1;

      -- This is a read-performance fixture, not a test of the write RPCs. Avoid
      -- running one stock rescan / alert sync for every synthetic ledger row.
      alter table public.inventory_movements disable trigger inventory_movements_month_lock;
      alter table public.inventory_movements disable trigger inventory_movements_allocate_lots;
      alter table public.inventory_movements disable trigger inventory_movements_update_current_stock_projection;
      alter table public.inventory_movements disable trigger zz_inventory_alerts_after_movement;
      alter table public.inventory_lots disable trigger subscription_write_guard;
      alter table public.inventory_lot_allocations disable trigger inventory_lot_allocations_month_lock;
      alter table public.inventory_lot_allocations disable trigger subscription_write_guard;
      alter table public.inventory_lot_allocations disable trigger inventory_lot_allocations_update_current_projection;

      insert into public.inventory_movements(
        id,item_id,movement_date,movement_type,quantity_delta,entered_quantity,entered_unit,stock_unit,
        recorded_stock_before,recorded_stock_after,actor_id,request_id,request_payload
      )
      select r.movement_id,r.item_id,date '2026-11-19','opening',100,100,'kg','kg',
        ((r.movement_number - 1) % 12) * 100,(((r.movement_number - 1) % 12) + 1) * 100,'${owner}'::uuid,
        md5('scale-opening-request-' || r.movement_number)::uuid,
        jsonb_build_object('fixture','inventory_scale','sequence',r.movement_number)
      from pr140_scale_receipts r;

      insert into public.inventory_lots(id,item_id,source_movement_id,batch_code,received_date,expiry_date,actor_id)
      select r.lot_id,r.item_id,r.movement_id,
        'SCALE-' || lpad(r.movement_number::text,5,'0'),date '2026-11-19',date '2026-11-20',
        '${owner}'::uuid
      from pr140_scale_receipts r;

      insert into public.inventory_lot_allocations(movement_id,lot_id,allocation_date,quantity_delta,kind,actor_id)
      select r.movement_id,r.lot_id,date '2026-11-19',100,'movement','${owner}'::uuid
      from pr140_scale_receipts r;

      insert into public.inventory_movements(
        id,item_id,movement_date,movement_type,quantity_delta,entered_quantity,entered_unit,stock_unit,
        recorded_stock_before,recorded_stock_after,actor_id,reason,request_id,request_payload
      )
      select md5('scale-adjustment-' || si.item_number)::uuid,si.item_id,date '2026-11-21','adjustment',48,48,'kg','kg',
        1200,1248,'${owner}'::uuid,'Scale fixture adjustment',md5('scale-adjustment-request-' || si.item_number)::uuid,
        jsonb_build_object('fixture','inventory_scale')
      from pr140_scale_items si;

      insert into public.inventory_movements(
        id,item_id,movement_date,movement_type,quantity_delta,entered_quantity,entered_unit,stock_unit,
        recorded_stock_before,recorded_stock_after,actor_id,reason,request_id,request_payload
      )
      select u.movement_id,u.item_id,date '2026-11-22','usage',-1,1,'kg','kg',
        1248 - ((u.movement_number - 1) % 47),1247 - ((u.movement_number - 1) % 47),'${owner}'::uuid,
        'Scale fixture usage',md5('scale-usage-request-' || u.movement_number)::uuid,'{}'::jsonb
      from pr140_scale_usage u;
    `);
  } finally {
    // Re-enable triggers before exercising the public read paths.
    await db.exec(`
      alter table public.inventory_movements enable trigger inventory_movements_month_lock;
      alter table public.inventory_movements enable trigger inventory_movements_allocate_lots;
      alter table public.inventory_movements enable trigger inventory_movements_update_current_stock_projection;
      alter table public.inventory_movements enable trigger zz_inventory_alerts_after_movement;
      alter table public.inventory_lots enable trigger subscription_write_guard;
      alter table public.inventory_lot_allocations enable trigger inventory_lot_allocations_month_lock;
      alter table public.inventory_lot_allocations enable trigger subscription_write_guard;
      alter table public.inventory_lot_allocations enable trigger inventory_lot_allocations_update_current_projection;
      truncate private.inventory_current_stock_projection,private.inventory_current_lot_projection;
      with movement_allocations as (
        select a.movement_id,
          coalesce(sum(a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta>0),0)::numeric allocated_in,
          coalesce(sum(-a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta<0),0)::numeric allocated_out
        from public.inventory_lot_allocations a where a.movement_id is not null group by a.movement_id
      ), movement_splits as (
        select m.item_id,m.quantity_delta,m.movement_date,m.movement_type,
          coalesce(a.allocated_in,0)::numeric allocated_in,coalesce(a.allocated_out,0)::numeric allocated_out
        from public.inventory_movements m left join movement_allocations a on a.movement_id=m.id
      ), movement_totals as (
        select i.id item_id,coalesce(sum(m.quantity_delta),0)::numeric total_stock,max(m.movement_date) last_movement_date,
          coalesce(bool_or(m.quantity_delta>0),false) has_positive_movement,
          coalesce(sum(greatest(m.quantity_delta-m.allocated_in,0)) filter(where m.quantity_delta>0),0)::numeric purana_received,
          coalesce(sum(greatest(-m.quantity_delta-m.allocated_out,0)) filter(where m.quantity_delta<0 and m.movement_type='usage'),0)::numeric purana_used,
          coalesce(sum(greatest(-m.quantity_delta-m.allocated_out,0)) filter(where m.quantity_delta<0 and m.movement_type='wastage'),0)::numeric purana_wasted
        from public.inventory_items i left join movement_splits m on m.item_id=i.id group by i.id
      )
      insert into private.inventory_current_stock_projection(item_id,total_stock,last_movement_date,has_positive_movement,purana_received,purana_used,purana_wasted)
      select item_id,total_stock,last_movement_date,has_positive_movement,purana_received,purana_used,purana_wasted from movement_totals;
      insert into private.inventory_current_lot_projection(lot_id,item_id,remaining_quantity,last_allocation_date,received_quantity,used_quantity,wasted_quantity)
      select l.id,l.item_id,coalesce(sum(a.quantity_delta),0)::numeric,max(a.allocation_date),
        coalesce(sum(a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta>0 and m.movement_type in('opening','purchase','adjustment')),0)::numeric,
        coalesce(sum(-a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta<0 and m.movement_type='usage'),0)::numeric,
        coalesce(sum(-a.quantity_delta) filter(where a.kind='movement' and a.quantity_delta<0 and m.movement_type='wastage'),0)::numeric
      from public.inventory_lots l left join public.inventory_lot_allocations a on a.lot_id=l.id
      left join public.inventory_movements m on m.id=a.movement_id group by l.id,l.item_id;
    `);
  }

  await db.exec(`set role authenticated; set request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';`);
  const counts = (await db.query<{ items: number; movements: number; lots: number }>(`
    select (select count(*)::int from public.inventory_items where name like 'Scale QA item %') items,
      (select count(*)::int from public.inventory_movements m join public.inventory_items i on i.id=m.item_id where i.name like 'Scale QA item %') movements,
      (select count(*)::int from public.inventory_lots l join public.inventory_items i on i.id=l.item_id where i.name like 'Scale QA item %') lots
  `)).rows[0];
  expect(counts).toEqual({ items: 5000, movements: 300000, lots: 60000 });

  const measure = async (label: string, query: () => Promise<{ rows: unknown[] }>) => {
    const start = performance.now();
    const result = await query();
    return { label, elapsedMs: Math.round(performance.now() - start), result };
  };
  const stock = await measure("stock", () => db!.query(
    "select * from public.inventory_stock_on('2026-11-25',null) where item_name like 'Scale QA item %'",
  ));
  expect(stock.result.rows).toHaveLength(5000);

  const lots = await measure("lots", () => db!.query(
    "select * from public.inventory_lot_balances('2026-11-25',(select id from public.inventory_items where name='Scale QA item 00001'))",
  ));
  expect(lots.result.rows).toHaveLength(13);
  const rawScaleStock = stock.result.rows.find((row) => (row as { item_name: string }).item_name === "Scale QA item 00001") as {
    current_stock: number | string; usable_stock: number | string; expired_stock: number | string;
    low_stock: boolean; usable_out_of_stock: boolean;
  };
  expect({
    current_stock: Number(rawScaleStock.current_stock), usable_stock: Number(rawScaleStock.usable_stock),
    expired_stock: Number(rawScaleStock.expired_stock), low_stock: rawScaleStock.low_stock,
    usable_out_of_stock: rawScaleStock.usable_out_of_stock,
  }).toEqual({ current_stock: 1201, usable_stock: 1, expired_stock: 1200, low_stock: true, usable_out_of_stock: false });

  const alerts = await measure("alerts", () => db!.query("select * from public.inventory_alerts('2026-11-25')"));
  expect(alerts.result.rows.length).toBeGreaterThan(0);
  expect(alerts.result.rows.length).toBeLessThanOrEqual(50);

  const reportSql = `select * from public.inventory_report_lots(
    date '2026-11-01',date '2026-11-25',null::uuid,null::uuid,'Scale QA item',null::text,null::text[],50,0
  )`;
  const report = await measure("report", () => db!.query(reportSql));
  expect(report.result.rows).toHaveLength(50);
  expect((report.result.rows[0] as { matched_count: number }).matched_count).toBe(65000);
  const legacyReport = await db.query<{ received_quantity: number | string; used_quantity: number | string; remaining_quantity: number | string }>(`
    select received_quantity,used_quantity,remaining_quantity from public.inventory_report_lots(
      date '2026-11-01',date '2026-11-25',(select id from public.inventory_items where name='Scale QA item 00001'),
      null::uuid,null::text,null::text,null::text[],50,0
    ) where is_legacy
  `);
  expect(legacyReport.rows.map((row) => ({
    received: Number(row.received_quantity), used: Number(row.used_quantity), remaining: Number(row.remaining_quantity),
  }))).toEqual([{ received: 48, used: 47, remaining: 1 }]);

  const explain = await db.query<{ "QUERY PLAN": string }>(`explain analyze ${reportSql}`);
  console.info(`PR140_SCALE timings_ms=${JSON.stringify({stock:stock.elapsedMs,lots:lots.elapsedMs,alerts:alerts.elapsedMs,report:report.elapsedMs})}`);
  console.info(`PR140_SCALE rows=${JSON.stringify(counts)} explain_analyze=${JSON.stringify(explain.rows)}`);
  // PGlite runs PostgreSQL through WASM, so this is a runaway-query guard,
  // not evidence for the production ~1s target. Capture exact timings above;
  // production latency still needs a real PostgreSQL staging measurement.
  expect([stock.elapsedMs,lots.elapsedMs,alerts.elapsedMs,report.elapsedMs].every((elapsed) => elapsed < 15_000)).toBe(true);
}, 300_000);
