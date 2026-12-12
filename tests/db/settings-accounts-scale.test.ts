import { expect, it } from "vitest";
import { freshFarmDb } from "./db-fixture";

it("keeps account search pages bounded and distinct across 10,000 generated rows", async () => {
  const db = await freshFarmDb({ farmDay: "2026-10-20" });
  try {
    await db.exec(`
      insert into accounts (name, kind)
      select 'Scale account ' || lpad(number::text, 5, '0'), 'bank'
      from generate_series(1, 10000) as number
    `);

    const count = await db.query<{ count: string }>(
      "select count(*) from accounts where name ilike '%Scale account%'",
    );
    const pageQuery = `select id, name from accounts
      where name ilike '%Scale account%'
      order by sort_order, name
      limit 20 offset $1`;
    const first = await db.query<{ id: string; name: string }>(pageQuery, [0]);
    const last = await db.query<{ id: string; name: string }>(pageQuery, [9980]);
    const explain = await db.query<{ "QUERY PLAN": string }>(`explain analyze ${pageQuery}`, [9980]);
    const plan = explain.rows.map(({ "QUERY PLAN": line }) => line).join("\n");
    const executionMs = Number(plan.match(/Execution Time: ([\d.]+) ms/)?.[1]);

    expect(Number(count.rows[0].count)).toBe(10000);
    expect(first.rows).toHaveLength(20);
    expect(last.rows).toHaveLength(20);
    expect(last.rows[0].name).toBe("Scale account 09981");
    expect(last.rows.at(-1)?.name).toBe("Scale account 10000");
    expect(new Set([...first.rows, ...last.rows].map(({ id }) => id)).size).toBe(40);
    expect(executionMs).toBeLessThan(1000);
  } finally {
    await db.close();
  }
});
