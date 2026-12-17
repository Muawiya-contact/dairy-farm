import { addDays, daysBetween, formatDay, monthStart } from "./dates";
import type { InventoryReportLot, InventoryReportSummary, InventoryReportTransaction, InventoryReportUsage } from "./farm-inventory";
import { columnLabel, toCsv, type PdfSection } from "./export-data";

export type InventoryReportPreset = "today" | "yesterday" | "week" | "month" | "year" | "custom";
export const inventoryReportMovementLabel = (type: string) => ({
  opening: "Ibtidai stock", purchase: "Naya stock / kharid", usage: "Istemaal / diya",
  adjustment: "Stock mein tabdeeli", wastage: "Zaya stock",
}[type] ?? type);

export const INVENTORY_REPORT_SECTIONS = {
  details: "Report ki tafseel",
  balances: "Har samaan ka stock baqaya",
  usage: "Mulazim ke mutabiq istemal",
  movements: "Stock ki harkat",
  lots: "Batch aur miyaad",
} as const;

export const INVENTORY_REPORT_SUMMARY_COLUMNS = [
  "item_name", "category_name", "stock_unit", "opening_stock", "opening_entries_in", "purchases_in",
  "usage_out", "adjustment_in", "adjustment_out", "wastage_out", "closing_stock", "purchase_amount",
  "current_stock", "current_status",
];
export const INVENTORY_REPORT_USAGE_COLUMNS = [
  "item_name", "category_name", "staff_name", "total_quantity", "stock_unit", "transaction_count",
];
export const INVENTORY_REPORT_TRANSACTION_COLUMNS = [
  "movement_date", "movement_type", "item_name", "category_name", "entered_quantity", "entered_unit",
  "quantity_delta", "stock_unit", "running_balance_after", "staff_name", "unit_rate", "total_amount",
  "account_name", "expense_id", "supplier", "reference", "batch_code", "expiry_date", "purpose", "reason",
  "note", "actor_id",
];
export const INVENTORY_REPORT_LOT_COLUMNS = [
  "item_name", "batch_code", "received_date", "expiry_date", "alert_status", "received_quantity",
  "used_quantity", "wasted_quantity", "remaining_quantity",
];

export type InventoryReportExportContext = {
  from: string;
  to: string;
  filters: string[];
  balanceScope: string;
};

export function inventoryLotTotalsByUnit(lots: InventoryReportLot[]): Map<string, number> {
  const serverTotals = lots.find((lot) => lot.remaining_by_unit)?.remaining_by_unit;
  if (serverTotals && typeof serverTotals === "object" && !Array.isArray(serverTotals)) {
    return new Map(Object.entries(serverTotals).flatMap(([unit, value]) => {
      const total = Number(value);
      return unit && Number.isFinite(total) ? [[unit, total] as const] : [];
    }));
  }
  const totals = new Map<string, number>();
  for (const lot of lots) totals.set(lot.base_unit, (totals.get(lot.base_unit) ?? 0) + Number(lot.remaining_quantity));
  return totals;
}

export function inventoryLotTotalRow(lots: InventoryReportLot[]): Record<string, unknown> | null {
  if (!lots.length) return null;
  const totals = [...inventoryLotTotalsByUnit(lots)]
    .sort(([unitA], [unitB]) => unitA.localeCompare(unitB))
    .map(([unit, value]) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(value)} ${unit}`)
    .join(" · ");
  return { item_name: `Kul (${lots[0].matched_count} batch)`, remaining_quantity: totals, is_total: true };
}

export function inventoryReportExportSections(
  summary: InventoryReportSummary[], usage: InventoryReportUsage[], transactions: InventoryReportTransaction[],
  context?: InventoryReportExportContext, lots: InventoryReportLot[] = [],
): PdfSection[] {
  return [
    ...(context ? [{ title: INVENTORY_REPORT_SECTIONS.details, columns: ["detail", "value"], rows: [
      { detail: "Report ki muddat", value: `${context.from} se ${context.to} tak, dono tareekhein shamil` },
      { detail: "Chhantne ke options", value: context.filters.length ? context.filters.join(" · ") : "Koi option nahin chuna" },
      { detail: "Stock ka daaira", value: context.balanceScope },
      { detail: "Istemaal ki qeemat", value: "Qeemat nahin nikali gayi kyun ke stock dete waqt bharosemand qeemat record nahin hoti." },
    ] }] : []),
    { title: INVENTORY_REPORT_SECTIONS.balances, columns: INVENTORY_REPORT_SUMMARY_COLUMNS, repeatColumns: ["item_name"],
      rows: summary.map((row) => ({ ...row, current_status: row.current_out_of_stock ? "Stock khatam" : row.current_low_stock ? "Stock kam" : "Stock mojood" })) },
    { title: INVENTORY_REPORT_SECTIONS.usage, columns: INVENTORY_REPORT_USAGE_COLUMNS,
      rows: usage.map((row) => ({ ...row, staff_name: row.staff_name ?? "Farm ka aam istemal (mulazim ke baghair)" })) },
    { title: INVENTORY_REPORT_SECTIONS.movements, columns: INVENTORY_REPORT_TRANSACTION_COLUMNS,
      repeatColumns: ["movement_date", "movement_type", "item_name"],
      rows: transactions.map((row) => ({ ...row, movement_type: inventoryReportMovementLabel(row.movement_type),
        staff_name: row.staff_name ?? (row.movement_type === "usage" ? "Farm ka aam istemal (mulazim ke baghair)" : "—") })) },
    { title: INVENTORY_REPORT_SECTIONS.lots, columns: INVENTORY_REPORT_LOT_COLUMNS,
      rows: [...lots.map((row) => ({ ...row,
        batch_code: row.batch_code ?? (row.is_legacy ? "Purana stock" : "—"),
        received_date: row.received_date ?? "Purana record", expiry_date: row.expiry_date ?? "Miyaad nahi",
        alert_status: row.alert_status === "expired" ? "Miyaad guzri"
          : row.alert_status === "expiring" ? "Miyaad qareeb" : row.alert_status === "no_expiry" ? "Miyaad nahi"
            : row.alert_status === "purana" ? "Purana stock" : "Qabil-e-istemaal",
        received_quantity: `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(Number(row.received_quantity))} ${row.base_unit}`,
        used_quantity: `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(Number(row.used_quantity))} ${row.base_unit}`,
        wasted_quantity: `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(Number(row.wasted_quantity))} ${row.base_unit}`,
        remaining_quantity: `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(Number(row.remaining_quantity))} ${row.base_unit}`,
      })), ...(inventoryLotTotalRow(lots) ? [inventoryLotTotalRow(lots)!] : [])] },
  ];
}

export function inventoryReportCsv(sections: PdfSection[]): string {
  const parts = sections.map((section) => `${section.title}\r\n${toCsv(section.columns, section.rows, section.title).replace(/^\uFEFF/, "")}`);
  return `\uFEFF${parts.join("\r\n\r\n")}`;
}

export async function buildInventoryReportWorkbook(
  summary: InventoryReportSummary[], usage: InventoryReportUsage[], transactions: InventoryReportTransaction[],
  context?: InventoryReportExportContext, lots: InventoryReportLot[] = [],
): Promise<Uint8Array<ArrayBuffer>> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sections = inventoryReportExportSections(summary, usage, transactions, context, lots);
  const sheets = [
    ...(context ? [{ name: INVENTORY_REPORT_SECTIONS.details, columns: ["detail", "value"], rows: sections[0].rows }] : []),
    { name: INVENTORY_REPORT_SECTIONS.balances, columns: INVENTORY_REPORT_SUMMARY_COLUMNS, rows: sections.find((section) => section.title === INVENTORY_REPORT_SECTIONS.balances)!.rows },
    { name: INVENTORY_REPORT_SECTIONS.usage, columns: INVENTORY_REPORT_USAGE_COLUMNS, rows: sections.find((section) => section.title === INVENTORY_REPORT_SECTIONS.usage)!.rows },
    { name: INVENTORY_REPORT_SECTIONS.movements, columns: INVENTORY_REPORT_TRANSACTION_COLUMNS, rows: sections.find((section) => section.title === INVENTORY_REPORT_SECTIONS.movements)!.rows },
    { name: INVENTORY_REPORT_SECTIONS.lots, columns: INVENTORY_REPORT_LOT_COLUMNS, rows: sections.find((section) => section.title === INVENTORY_REPORT_SECTIONS.lots)!.rows },
  ];
  for (const entry of sheets) {
    const sheet = workbook.addWorksheet(entry.name);
    sheet.addRow(entry.columns.map((column) => columnLabel(column, entry.name)));
    entry.rows.forEach((row) => {
      const excelRow = sheet.addRow(entry.columns.map((column) => row[column] ?? ""));
      if (row.is_total === true || row.is_grand_total === true) excelRow.font = { bold: true };
    });
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: entry.rows.length + 1, column: entry.columns.length } };
    entry.columns.forEach((column, index) => { sheet.getColumn(index + 1).width = Math.min(34, Math.max(14, columnLabel(column, entry.name).length + 3)); });
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer() as unknown as ArrayBuffer);
}

export function isInventoryReportDateRange(from: string, to: string, today: string): boolean {
  try {
    formatDay(from); formatDay(to); formatDay(today);
    return from <= to && to <= today && daysBetween(from, to) <= 3660;
  } catch { return false; }
}

export function inventoryReportMonthRange(today: string): { from: string; to: string } {
  try { formatDay(today); return { from: monthStart(today), to: today }; }
  catch { return { from: "", to: "" }; }
}

export function inventoryReportYearRange(today: string): { from: string; to: string } {
  try { formatDay(today); return { from: `${today.slice(0, 4)}-01-01`, to: today }; }
  catch { return { from: "", to: "" }; }
}

export function inventoryReportRange(preset: InventoryReportPreset, today: string): { from: string; to: string } {
  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const yesterday = addDays(today, -1);
    return { from: yesterday, to: yesterday };
  }
  if (preset === "week") return { from: addDays(today, -6), to: today };
  if (preset === "month") return inventoryReportMonthRange(today);
  if (preset === "year") return inventoryReportYearRange(today);
  return inventoryReportMonthRange(today);
}
