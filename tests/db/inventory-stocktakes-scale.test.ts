import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { freshFarmDb } from "./db-fixture";

let db: PGlite | undefined;
afterAll(async () => { await db?.close(); });

test("stock-take snapshots and paginates 1,000 active inventory items without omissions", async () => {
  db = await freshFarmDb({ farmDay: "2026-12-17" });
  const owner = "11111111-1111-4111-8111-111111111111";
  await db.exec(`insert into auth.users(id) values ('${owner}');
    insert into private.app_owner(user_id) values ('${owner}');
    reset role;
    insert into public.inventory_items(name,category_id,base_unit,item_type,minimum_stock)
    select 'Stocktake scale item ' || lpad(n::text,4,'0'), c.id, 'kg', 'consumable', 0
    from generate_series(1,1000) n
    cross join lateral (select id from public.inventory_categories order by sort_order limit 1) c;
    set role authenticated; set request.jwt.claim.sub='${owner}';`);

  const stocktakeId = (await db.query<{ id: string }>(
    "select create_inventory_stocktake($1,'2026-12-17') id", [randomUUID()],
  )).rows[0].id;
  const session = (await db.query<{ item_count: number; matched_count: number }>(
    "select * from inventory_stocktakes_page(20,0)",
  )).rows[0];
  expect(session).toMatchObject({ item_count: 1000, matched_count: 1 });

  const seen = new Set<string>();
  for (let offset = 0; offset < 1000; offset += 500) {
    const page = await db.query<{ line_id: string; total_count: number }>(
      "select line_id,total_count from inventory_stocktake_lines($1,null,500,$2)", [stocktakeId, offset],
    );
    expect(page.rows.length).toBe(500);
    expect(Number(page.rows[0].total_count)).toBe(1000);
    for (const row of page.rows) seen.add(row.line_id);
  }
  expect(seen.size).toBe(1000);
});
