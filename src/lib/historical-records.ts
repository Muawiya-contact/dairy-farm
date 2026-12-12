import { getSupabase } from "./supabase";
import type { Database } from "./database.types";
import type { HistoricalTemplateRow } from "./historical-template-import";

export type HistoricalRecord = Database["public"]["Tables"]["historical_records"]["Row"];
export type HistoricalImportTargetOption = { id: string; label: string; detail: string };
export type HistoricalKind = "all" | "milk_day" | "expense_day" | "customer_month" | "customer_entry" | "breeding" | "animal_event";
export const HISTORICAL_PAGE_SIZE = 50;
const kinds = new Set<HistoricalKind>(["all", "milk_day", "expense_day", "customer_month", "customer_entry", "breeding", "animal_event"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function nextMonth(month: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new RangeError("Maheena sahi nahi hai.");
  const year = Number(month.slice(0, 4));
  const number = Number(month.slice(5, 7));
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
}

export async function historicalPage(kind: HistoricalKind, month: string, page: number, search = "", customerId = "", animalId = ""): Promise<{ rows: HistoricalRecord[]; count: number }> {
  if (!kinds.has(kind) || (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) || !Number.isInteger(page) || page < 0 || search.length > 80 ||
      (customerId && !uuidPattern.test(customerId)) || (animalId && !uuidPattern.test(animalId)) || (customerId && animalId)) {
    throw new RangeError("Purane record ka filter sahi nahi hai.");
  }
  let query = getSupabase().from("historical_records")
    .select("*", { count: "exact" })
    .order("record_date", { ascending: false, nullsFirst: false })
    .order("source_key")
    .range(page * HISTORICAL_PAGE_SIZE, (page + 1) * HISTORICAL_PAGE_SIZE - 1);
  if (kind !== "all") query = query.eq("kind", kind);
  if (customerId) query = query.eq("customer_id", customerId);
  if (animalId) query = query.eq("animal_id", animalId);
  if (month) query = query.gte("record_date", `${month}-01`).lt("record_date", `${nextMonth(month)}-01`);
  const safeSearch = search.trim().replace(/[^\p{L}\p{N} -]/gu, "");
  if (safeSearch) query = query.or(`source_label.ilike.%${safeSearch}%,canonical_label.ilike.%${safeSearch}%`);
  const { data, error, count } = await query;
  if (error) throw error;
  return { rows: data ?? [], count: count ?? 0 };
}

export async function searchHistoricalImportTargets(kind: "customer_khata" | "animal_history", search: string) {
  const term = search.trim();
  if (term.length < 2 || term.length > 80) return [];
  const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  const client = getSupabase();
  if (kind === "customer_khata") {
    const { data, error } = await client.from("customers").select("id,name,phone,kind,active")
      .ilike("name", pattern).order("name").limit(50);
    if (error) throw error;
    return (data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      detail: `${row.phone || "Phone darj nahi"} · ${row.kind}${row.active ? " · Active" : " · Band"}`,
    }));
  }
  const { data, error } = await client.from("animals").select("id,tag,name,species,life_status")
    .ilike("tag", pattern).order("tag").limit(50);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    label: row.tag,
    detail: `${row.name || "Naam darj nahi"} · ${row.species} · ${row.life_status}`,
  }));
}

export async function saveHistoricalTemplateRows(rows: HistoricalTemplateRow[]): Promise<{ received: number; imported: number; already_present: number }> {
  if (!rows.length || rows.length > 5000) throw new RangeError("Import mein 1 se 5000 entries honi chahiye.");
  const { data, error } = await getSupabase().rpc("import_historical_records", { p_rows: rows });
  if (error) {
    if (error.message.includes("IMPORT_SOURCE_CONFLICT")) throw new RangeError("Yeh record_id pehle mukhtalif maloomat ke sath import hua tha. Purana record badalne ke bajaye naya unique record_id sirf asli naye record ke liye use karein.");
    if (error.message.includes("IMPORT_DUPLICATE_SOURCE_ID")) throw new RangeError("File mein record_id dobara hai. Har record ko alag ID dein.");
    if (error.message.includes("IMPORT_VALIDATION_FAILED")) throw new RangeError("Database ne profile, tareekh, raqam ya template field ko match nahi paya. File dobara check karein.");
    if (error.message.includes("IMPORT_ROW_LIMIT")) throw new RangeError("Aik file mein 5000 se zyada rows na rakhein.");
    if (error.message.includes("IMPORT_ROWS_REQUIRED")) throw new RangeError("File khali hai ya is mein koi data row nahi.");
    throw error;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Database ne import ka tasdeeq shuda natija nahi diya.");
  const summary = data as Record<string, unknown>;
  if (typeof summary.received !== "number" || typeof summary.imported !== "number" || typeof summary.already_present !== "number" ||
      summary.received !== rows.length || summary.imported + summary.already_present !== rows.length) {
    throw new Error("Import count tasdeeq nahi hua. Dobara import se pehle record check karein.");
  }
  return summary as { received: number; imported: number; already_present: number };
}
