import type { Database, Tables } from "./database.types";
import { getSupabase } from "./supabase";

export type InventoryCategory = Tables<"inventory_categories">;
export type InventoryItem = Tables<"inventory_items">;
export type InventoryStock = Database["public"]["Functions"]["inventory_stock_on"]["Returns"][number];
export type InventoryMovement = Database["public"]["Functions"]["inventory_item_history"]["Returns"][number];
export type InventoryReportSummary = Database["public"]["Functions"]["inventory_report_summary"]["Returns"][number];
export type InventoryReportUsage = Database["public"]["Functions"]["inventory_report_usage_by_staff"]["Returns"][number];
export type InventoryReportTransaction = Database["public"]["Functions"]["inventory_report_transactions"]["Returns"][number];
export type InventoryLotBalance = Database["public"]["Functions"]["inventory_lot_balances"]["Returns"][number];
export type InventoryAlert = Database["public"]["Functions"]["inventory_alerts"]["Returns"][number];
export type InventoryReportLot = Database["public"]["Functions"]["inventory_report_lots"]["Returns"][number];
export type InventoryStocktake = Database["public"]["Functions"]["inventory_counts_list"]["Returns"][number];
export type InventoryStocktakeLine = Database["public"]["Functions"]["inventory_count_sheet"]["Returns"][number];
export type InventoryStocktakeSummary = Database["public"]["Functions"]["inventory_count_summary"]["Returns"][number];
export const INVENTORY_ALERTS_QUERY_KEY = ["inventory-alerts"] as const;

export function inventoryRiskTransitions(
  before: InventoryAlert[] | undefined,
  after: InventoryAlert[] | undefined,
  itemIds: string[],
): string[] {
  if (!before || !after) return [];
  const transitioned: string[] = [];
  for (const itemId of new Set(itemIds.filter(Boolean))) {
    const previous = before.filter((alert) => alert.item_id === itemId);
    const current = after.filter((alert) => alert.item_id === itemId);
    if (!current.length) continue;
    const previousLow = previous.some((alert) => alert.alert_kind === "low_stock");
    const currentLow = current.some((alert) => alert.alert_kind === "low_stock");
    const previousOut = previous.some((alert) => alert.alert_kind === "out_of_stock");
    const currentOut = current.some((alert) => alert.alert_kind === "out_of_stock");
    const previousUsable = previous.length ? Number(previous[0].usable_stock) : null;
    const currentUsable = Number(current[0].usable_stock);
    const previousExpiredLots = Math.max(0, ...previous.map((alert) => Number(alert.expired_lots) || 0));
    const currentExpiredLots = Math.max(0, ...current.map((alert) => Number(alert.expired_lots) || 0));
    if ((!previousLow && currentLow)
      || (!previousOut && currentOut)
      || (previousUsable !== null && previousUsable > 0 && currentUsable <= 0)
      || currentExpiredLots > previousExpiredLots) transitioned.push(itemId);
  }
  return transitioned;
}
const INVENTORY_ALERTS_LOCAL_KEY = "dairy-inventory-alerts-seen";
export type InventoryExpiryState = "expired" | "expiring" | "ok" | "no_expiry" | "purana";
export type InventoryLotAllocation = { lot_id: string; quantity: number } | { lot_id?: null; purana: true; quantity: number };

export function readLocalInventoryAlertIds(storage: Storage = window.localStorage): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(INVENTORY_ALERTS_LOCAL_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(-250) : [];
  } catch { return []; }
}

export function writeLocalInventoryAlertIds(ids: string[], storage: Storage = window.localStorage) {
  try { storage.setItem(INVENTORY_ALERTS_LOCAL_KEY, JSON.stringify([...new Set(ids)].slice(-250))); }
  catch { /* Alert reads still work for this session when storage is blocked. */ }
}
export type InventoryAccount = Pick<Tables<"accounts">, "id" | "name" | "active" | "opening_date">;
export type InventoryExpenseCategory = Pick<Tables<"expense_categories">, "id" | "name" | "active" | "is_farm_cost" | "is_salary" | "sort_order">;
export type InventoryStaff = Pick<Tables<"staff">, "id" | "name" | "active" | "worker_no">;

export const INVENTORY_UNITS = ["kg", "g", "litre", "ml", "bag", "bori", "piece", "bottle", "ton"] as const;
export type InventoryUnit = typeof INVENTORY_UNITS[number];
export const INVENTORY_UNIT_LABEL: Record<InventoryUnit, string> = {
  kg: "kg", g: "gram", litre: "liter", ml: "ml", bag: "thaila", bori: "bori",
  piece: "adad", bottle: "botal", ton: "ton",
};

export async function getInventoryStock(asOf: string) {
  const { data, error } = await getSupabase().rpc("inventory_stock_on", { p_as_of: asOf });
  if (error) throw error;
  return data ?? [];
}

export async function getInventoryStocktakes(limit = 20, offset = 0) {
  const { data, error } = await getSupabase().rpc("inventory_counts_list", {
    p_limit: limit, p_offset: offset,
  });
  if (error) throw error;
  return data ?? [];
}

export async function getInventoryStocktakeLines(stocktakeId: string, filter = "all", search = "", limit = 50, offset = 0) {
  const { data, error } = await getSupabase().rpc("inventory_count_sheet", {
    p_count_id: stocktakeId, p_filter: filter, p_search: search.trim() || null, p_limit: limit, p_offset: offset,
  });
  if (error) throw error;
  return data ?? [];
}

export async function getInventoryStocktakeSummary(stocktakeId: string) {
  const { data, error } = await getSupabase().rpc("inventory_count_summary", { p_count_id: stocktakeId });
  if (error) throw error;
  return data?.[0] ?? null;
}

export async function getInventoryStocktakePrintLines(stocktakeId: string, maxRows = 10_000) {
  const pageSize = 500;
  const first = await getInventoryStocktakeLines(stocktakeId, "all", "", pageSize, 0);
  const total = Number(first[0]?.matched_count ?? 0);
  if (total > maxRows) throw new Error("INVENTORY_STOCKTAKE_PRINT_LIMIT");
  const rows = [...first];
  for (let offset = pageSize; offset < total; offset += pageSize) {
    rows.push(...await getInventoryStocktakeLines(stocktakeId, "all", "", pageSize, offset));
  }
  return rows;
}

export async function createInventoryStocktake(input: {
  requestId: string; countDate: string; scope: "all" | "category" | "items";
  categoryId: string | null; itemIds: string[]; blind: boolean; counterIds: string[]; note: string;
}) {
  const { data, error } = await getSupabase().rpc("start_inventory_count", {
    p_request_id: input.requestId, p_count_date: input.countDate, p_scope: input.scope,
    p_category_id: input.categoryId, p_item_ids: input.itemIds, p_blind: input.blind,
    p_counter_ids: input.counterIds, p_note: input.note.trim() || null,
  });
  if (error) throw error;
  return data;
}

export async function saveInventoryStocktakeLine(input: {
  lineId: string; expectedVersion: number; quantity: number | null; unit: string | null; note: string; markWastage: boolean;
}) {
  const { data, error } = await getSupabase().rpc("save_inventory_count_line", {
    p_line_id: input.lineId, p_expected_version: input.expectedVersion, p_qty: input.quantity,
    p_unit: input.unit, p_note: input.note.trim() || null, p_mark_wastage: input.markWastage,
  });
  if (error) throw error;
  return data;
}

export async function addFoundInventoryCountLine(input: {
  countId: string; itemId: string; batchCode: string; expiryDate: string | null; unit: string; note: string;
}) {
  const { data, error } = await getSupabase().rpc("add_found_lot_line", {
    p_count_id: input.countId, p_item_id: input.itemId, p_batch_code: input.batchCode.trim(),
    p_expiry_date: input.expiryDate, p_unit: input.unit, p_note: input.note.trim() || null,
  });
  if (error) throw error;
  return data;
}

export async function saveInventoryCountReviewNote(lineId: string, expectedVersion: number, note: string) {
  const { data, error } = await getSupabase().rpc("save_inventory_count_review_note", {
    p_line_id: lineId, p_expected_version: expectedVersion, p_note: note.trim(),
  });
  if (error) throw error;
  return data;
}

export async function recountInventoryCountLine(lineId: string, reason: string) {
  const { data, error } = await getSupabase().rpc("recount_inventory_count_line", { p_line_id: lineId, p_reason: reason.trim() });
  if (error) throw error;
  return data;
}

export async function submitInventoryStocktake(stocktakeId: string) {
  const { data, error } = await getSupabase().rpc("submit_inventory_count", { p_count_id: stocktakeId });
  if (error) throw error;
  return data;
}

export async function postInventoryStocktake(stocktakeId: string, requestId: string, reason: string) {
  const { data, error } = await getSupabase().rpc("post_inventory_count", {
    p_request_id: requestId, p_count_id: stocktakeId, p_reason: reason.trim(),
  });
  if (error) throw error;
  return data;
}

export async function cancelInventoryStocktake(stocktakeId: string, reason: string) {
  const { data, error } = await getSupabase().rpc("cancel_inventory_count", {
    p_count_id: stocktakeId, p_reason: reason.trim(),
  });
  if (error) throw error;
  return data;
}

export async function getInventoryLotBalances(itemId: string | null, asOf: string) {
  const { data, error } = await getSupabase().rpc("inventory_lot_balances", {
    p_item_id: itemId, p_as_of: asOf,
  });
  if (error) throw error;
  return data ?? [];
}

export async function getInventoryAlerts(asOf?: string | null) {
  const { data, error } = await getSupabase().rpc("inventory_alerts", { p_date: asOf ?? null });
  if (error) throw error;
  return data ?? [];
}

export async function markInventoryAlertsSeen(ids: string[]) {
  for (let offset = 0; offset < ids.length; offset += 50) {
    const { error } = await getSupabase().rpc("mark_alerts_seen", { p_ids: ids.slice(offset, offset + 50) });
    if (error) throw error;
  }
}

export async function getInventoryReportLots(input: {
  from: string; to: string; itemId?: string | null; categoryId?: string | null;
  search?: string; batch?: string; expiryStates?: InventoryExpiryState[];
  limit?: number; offset?: number;
}) {
  const { data, error } = await getSupabase().rpc("inventory_report_lots", {
    p_from: input.from, p_to: input.to, p_item_id: input.itemId ?? null,
    p_category_id: input.categoryId ?? null, p_search: input.search || null,
    p_batch: input.batch || null, p_expiry_states: input.expiryStates?.length ? input.expiryStates : null,
    p_limit: input.limit ?? 50, p_offset: input.offset ?? 0,
  });
  if (error) throw error;
  return data ?? [];
}

export async function assignLegacyStockToLot(input: {
  requestId: string; itemId: string; quantity: number; batchCode: string; expiry: string; reason: string;
}) {
  const { data, error } = await getSupabase().rpc("assign_legacy_stock_to_lot", {
    p_request_id: input.requestId, p_item_id: input.itemId, p_quantity: input.quantity,
    p_batch_code: input.batchCode, p_expiry_date: input.expiry || null, p_reason: input.reason,
  });
  if (error) throw error;
  return data;
}

export async function loadInventorySetup() {
  const db = getSupabase();
  const [categories, accounts, expenseCategories, staff] = await Promise.all([
    db.from("inventory_categories").select("*").order("sort_order").order("name"),
    db.from("accounts").select("id,name,active,opening_date").order("name"),
    db.from("expense_categories").select("id,name,active,is_farm_cost,is_salary,sort_order").order("sort_order"),
    db.from("staff").select("id,name,active,worker_no").eq("active", true).order("name"),
  ]);
  for (const result of [categories, accounts, expenseCategories, staff]) if (result.error) throw result.error;
  return {
    categories: (categories.data ?? []) as InventoryCategory[],
    accounts: (accounts.data ?? []) as InventoryAccount[],
    expenseCategories: (expenseCategories.data ?? []) as InventoryExpenseCategory[],
    staff: (staff.data ?? []) as InventoryStaff[],
  };
}

export async function loadInventoryReportStaff() {
  const { data, error } = await getSupabase().from("staff").select("id,name,active,worker_no").order("name");
  if (error) throw error;
  return (data ?? []) as InventoryStaff[];
}

export async function getInventoryItems() {
  const { data, error } = await getSupabase().from("inventory_items").select("*").order("name");
  if (error) throw error;
  return data ?? [];
}

// Stock counts must include active items beyond the API's default row limit.
export async function getInventoryStocktakeItems() {
  const pageSize = 500;
  const limit = 10_000;
  const items: Pick<InventoryItem, "id" | "name" | "category_id" | "base_unit" | "active">[] = [];
  for (let offset = 0; offset <= limit; offset += pageSize) {
    const { data, error } = await getSupabase().from("inventory_items").select("id,name,category_id,base_unit,active")
      .eq("active", true).order("name").order("id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    if (offset === limit && page.length) throw new Error("10,000 se zyada items hain. Chhote daire mein ginti ke liye madad darkar hai.");
    items.push(...page);
    if (page.length < pageSize) break;
  }
  return items;
}

export async function getInventoryHistory(itemId: string, from: string, to: string) {
  const { data, error } = await getSupabase().rpc("inventory_item_history", {
    p_item_id: itemId, p_from: from, p_to: to,
  });
  if (error) throw error;
  return data ?? [];
}

export async function getInventoryReportSummary(from: string, to: string, itemId: string | null, categoryId: string | null) {
  const { data, error } = await getSupabase().rpc("inventory_report_summary", {
    p_from: from, p_to: to, p_item_id: itemId, p_category_id: categoryId,
  });
  if (error) throw error;
  return data ?? [];
}

export async function getInventoryReportUsage(from: string, to: string, itemId: string | null,
  categoryId: string | null, staffId: string | null, unassigned: boolean) {
  const { data, error } = await getSupabase().rpc("inventory_report_usage_by_staff", {
    p_from: from, p_to: to, p_item_id: itemId, p_category_id: categoryId,
    p_staff_id: staffId, p_unassigned: unassigned,
  });
  if (error) throw error;
  return data ?? [];
}

export async function getInventoryReportTransactions(input: {
  from: string; to: string; itemId: string | null; categoryId: string | null;
  staffId: string | null; unassigned: boolean; search: string; limit: number; offset: number;
}) {
  const { data, error } = await getSupabase().rpc("inventory_report_transactions", {
    p_from: input.from, p_to: input.to, p_item_id: input.itemId, p_category_id: input.categoryId,
    p_staff_id: input.staffId, p_unassigned: input.unassigned, p_search: input.search || null,
    p_limit: input.limit, p_offset: input.offset,
  });
  if (error) throw error;
  return data ?? [];
}

export async function createInventoryCategory(requestId: string, name: string, description: string) {
  const { error } = await getSupabase().rpc("create_inventory_category_once", {
    p_request_id: requestId, p_name: name, p_description: description || null,
  });
  if (error) throw error;
}

export async function updateInventoryCategory(category: InventoryCategory) {
  const { error } = await getSupabase().rpc("update_inventory_category", {
    p_category_id: category.id, p_revision: category.revision, p_name: category.name,
    p_description: category.description, p_active: category.active,
  });
  if (error) throw error;
}

export async function createInventoryItem(input: {
  requestId: string; name: string; categoryId: string; unit: InventoryUnit; type: "consumable" | "durable";
  minimum: number; opening: number; openingUnit: InventoryUnit; openingDate: string; batch?: string; expiry?: string;
}) {
  const { data, error } = await getSupabase().rpc("create_inventory_item_with_opening_lot", {
    p_request_id: input.requestId, p_name: input.name, p_category_id: input.categoryId,
    p_base_unit: input.unit, p_item_type: input.type, p_minimum_stock: input.minimum,
    p_opening_quantity: input.opening, p_opening_unit: input.openingUnit, p_opening_date: input.openingDate,
    p_batch_code: input.batch || null, p_expiry_date: input.expiry || null,
  });
  if (error) throw error;
  return data;
}

export async function updateInventoryItem(item: InventoryItem) {
  const { error } = await getSupabase().rpc("update_inventory_item", {
    p_item_id: item.id, p_revision: item.revision, p_name: item.name, p_category_id: item.category_id,
    p_base_unit: item.base_unit, p_item_type: item.item_type, p_minimum_stock: item.minimum_stock,
    p_active: item.active,
  });
  if (error) throw error;
}

export async function recordInventoryPurchase(input: {
  requestId: string; itemId: string; quantity: number; unit: InventoryUnit; rate: number; total: number;
  date: string; accountId: string; expenseCategoryId: string; supplier: string; reference: string;
  note: string; batch: string; expiry: string;
}) {
  const { error } = await getSupabase().rpc("record_inventory_purchase", {
    p_request_id: input.requestId, p_item_id: input.itemId, p_quantity: input.quantity, p_unit: input.unit,
    p_unit_rate: input.rate, p_total_amount: input.total, p_movement_date: input.date,
    p_account_id: input.accountId, p_expense_category_id: input.expenseCategoryId,
    p_supplier: input.supplier || null, p_reference: input.reference || null, p_note: input.note || null,
    p_batch_code: input.batch || null, p_expiry_date: input.expiry || null,
  });
  if (error) throw error;
}

export async function recordInventoryUsage(input: {
  requestId: string; itemId: string; quantity: number; unit: InventoryUnit; date: string;
  purpose: string; staffId: string | null; note: string; lotAllocations?: InventoryLotAllocation[] | null;
}) {
  const { error } = await getSupabase().rpc("record_inventory_usage", {
    p_request_id: input.requestId, p_item_id: input.itemId, p_quantity: input.quantity, p_unit: input.unit,
    p_movement_date: input.date, p_purpose: input.purpose, p_staff_id: input.staffId, p_note: input.note || null,
    p_lot_allocations: input.lotAllocations?.length ? input.lotAllocations : null,
  });
  if (error) throw error;
}

export async function recordInventoryAdjustment(input: {
  requestId: string; itemId: string; quantity: number; unit: InventoryUnit; direction: -1 | 1;
  date: string; type: "adjustment" | "wastage"; reason: string; note: string;
  lotAllocations?: InventoryLotAllocation[] | null; batch?: string; expiry?: string;
}) {
  const { error } = await getSupabase().rpc("record_inventory_adjustment", {
    p_request_id: input.requestId, p_item_id: input.itemId, p_quantity: input.quantity, p_unit: input.unit,
    p_direction: input.direction, p_movement_date: input.date, p_movement_type: input.type,
    p_reason: input.reason, p_note: input.note || null, p_lot_allocations: input.lotAllocations ?? null,
    p_batch_code: input.batch || null, p_expiry_date: input.expiry || null,
  });
  if (error) throw error;
}

export async function getInventoryActivity(input: {
  from?: string; to: string; purchases?: boolean; limit: number; offset?: number;
}) {
  const offset = input.offset ?? 0;
  let query = getSupabase().from("inventory_movements")
    .select("id, item_id, movement_date, movement_type, entered_quantity, entered_unit, total_amount, note, inventory_items(name)")
    .lte("movement_date", input.to)
    .order("movement_date", { ascending: false })
    .order("movement_seq", { ascending: false })
    .range(offset, offset + input.limit - 1);
  if (input.from) query = query.gte("movement_date", input.from);
  if (input.purchases) query = query.eq("movement_type", "purchase");
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}
