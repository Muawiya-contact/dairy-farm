import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

const action = process.argv[2];
if (action !== "seed" && action !== "delete") {
  throw new Error("Usage: node scripts/animals-demo.mjs seed|delete");
}
const connectionString = process.env.ANIMAL_DEMO_DB_URL;
const url = new URL(connectionString ?? "about:blank");
if (!["postgres:", "postgresql:"].includes(url.protocol)
  || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  || url.search || url.hash) {
  throw new Error("Set ANIMAL_DEMO_DB_URL to the connection URL of your isolated local Supabase database.");
}

function localStorageBucket() {
  const api = new URL(process.env.ANIMAL_DEMO_API_URL ?? "about:blank");
  const key = process.env.ANIMAL_DEMO_SERVICE_KEY;
  if (api.protocol !== "http:" || api.hostname !== url.hostname || !api.port
    || api.username || api.password || api.search || api.hash || !key) {
    throw new Error("Set ANIMAL_DEMO_API_URL and ANIMAL_DEMO_SERVICE_KEY for the same isolated local stack.");
  }
  return createClient(api.origin, key, { auth: { persistSession: false } }).storage.from("animal-photos");
}

const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query("begin");
  await client.query("select pg_advisory_xact_lock(76123892)");
  const { rows: [demo] } = await client.query("select enabled from private.demo_access where id = 1");
  if (!demo?.enabled) throw new Error("Enable demo access on the isolated local database first.");

  if (action === "seed") {
    const inserted = await client.query(await readFile(new URL("../supabase/seed/animal-workspace-demo.sql", import.meta.url), "utf8"));
    console.log(`Recorded ${inserted.rowCount} demo weights for newly inserted animals.`);
  } else {
    const demoAnimals = "select id from public.animals where is_demo and tag like 'ANIMAL-DEMO-%'";
    const { rows } = await client.query(`select photo_path, photo_thumb_path from public.animals where id in (${demoAnimals}) for update`);
    const paths = rows.flatMap((row) => [row.photo_path, row.photo_thumb_path].filter(Boolean));
    const storage = paths.length ? localStorageBucket() : null;
    // The append-only trigger protects normal application users. Only the
    // local demo database operator may bypass it in this transaction.
    await client.query("alter table public.animal_weight_records disable trigger animal_weight_record_guard");
    await client.query(`delete from public.animal_weight_records where animal_id in (${demoAnimals})`);
    await client.query("alter table public.animal_weight_records enable trigger animal_weight_record_guard");
    const deleted = await client.query(`delete from public.animals where id in (${demoAnimals})`);
    if (storage) {
      const { error } = await storage.remove(paths);
      if (error) throw new Error("Unable to remove demo photos from local storage.");
    }
    console.log(`Removed ${deleted.rowCount} demo animals.`);
  }
  await client.query("commit");
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  await client.end();
}
