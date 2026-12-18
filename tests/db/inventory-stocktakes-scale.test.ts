import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

test("physical count snapshots and paginates 1,000 inventory items without omissions", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-17" });
  const owner = "11111111-1111-4111-8111-111111111111";
  await db.exec(`insert into auth.users(id) values ('${owner}');
    insert into private.app_owner(user_id) values ('${owner}');
    reset role;
    insert into public.inventory_items(name,category_id,base_unit,item_type,minimum_stock)
    select 'Count scale item ' || lpad(n::text,4,'0'), c.id, 'kg', 'consumable', 0
    from generate_series(1,1000) n
    cross join lateral (select id from public.inventory_categories order by sort_order limit 1) c;
    set role authenticated; set request.jwt.claim.sub='${owner}';`);
  const itemIds = (await db.query<{ ids: string[] }>("select array_agg(id order by name) ids from inventory_items where name like 'Count scale item %'" )).rows[0].ids;
  const countId = (await db.query<{ id: string }>(
    "select start_inventory_count($1,'2026-12-17','items',null,$2,false,'{}',null) id", [randomUUID(), itemIds],
  )).rows[0].id;
  const session = (await db.query<{ line_count: number; matched_count: number }>(
    "select * from inventory_counts_list(20,0) where id=$1", [countId],
  )).rows[0];
  expect(session).toMatchObject({ line_count: 1000, matched_count: 1 });

  const seen = new Set<string>();
  for (let offset = 0; offset < 1000; offset += 500) {
    const page = await db.query<{ line_id: string; total_count: number }>(
      "select line_id,total_count from inventory_count_sheet($1,'all',null,500,$2)", [countId, offset],
    );
    expect(page.rows).toHaveLength(500);
    expect(Number(page.rows[0].total_count)).toBe(1000);
    for (const row of page.rows) seen.add(row.line_id);
  }
  expect(seen.size).toBe(1000);
});
