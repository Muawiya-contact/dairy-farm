import { expect, it } from "vitest";
import { freshFarmDb } from "./db-fixture";

const owner = "11111111-1111-4111-8111-111111111111";

it("inserts a 5,000 animal import atomically under the local database budget", async () => {
  const db = await freshFarmDb({ farmDay: "2026-12-17" });
  try {
    await db.exec(`insert into auth.users(id) values ('${owner}');
      insert into private.app_owner(user_id) values ('${owner}');
      set role authenticated; set request.jwt.claim.sub = '${owner}';`);
    const rows = Array.from({ length: 5_000 }, (_, index) => ({
      tag: `SCALE-${String(index + 1).padStart(5, "0")}`, name: null, species: "cow", breed: null,
      sex: "female", category: "cow", milking_status: "milking", source: "gift", arrival_date: "2026-12-01",
      birth_date: null, estimated_age_months_at_arrival: null, purchase_date: null, purchase_price: null,
      seller_name: null, purchase_location: null, mother_tag: null, sire: null, notes: null,
    }));
    const before = performance.now();
    await db.query("select public.import_animals($1::uuid,$2::text,$3::text,$4::jsonb,$5::integer)", [
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "a".repeat(64), "synthetic-scale.csv", JSON.stringify(rows), 0,
    ]);
    const elapsed = performance.now() - before;
    console.info("Animal RPC insert + 5,000 rows (PGlite): " + elapsed.toFixed(1) + " ms");
    expect(Number((await db.query<{ count: number }>("select count(*)::int as count from public.animals where import_run_id is not null")).rows[0].count)).toBe(5_000);
    expect(elapsed).toBeLessThan(3_000);
  } finally { await db.close(); }
}, 60_000);
