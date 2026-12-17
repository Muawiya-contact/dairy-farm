import { shortDate } from "@/lib/farm-data";

export type InventoryStocktakeExportLine = {
  item_name: string;
  base_unit: string;
  batch_code: string | null;
  found_batch_code: string | null;
  expiry_date: string | null;
  found_expiry_date: string | null;
  is_legacy: boolean;
  expected_qty: number | null;
  counted_qty: number | null;
  variance: number | null;
  note: string | null;
  mark_wastage: boolean;
};

const quantity = (value: number | null) => value === null ? "—" : Number(value).toLocaleString(undefined, { maximumFractionDigits: 6 });
const expiry = (line: InventoryStocktakeExportLine) => {
  const date = line.expiry_date ?? line.found_expiry_date;
  return date ? shortDate(date) : "—";
};
const batch = (line: InventoryStocktakeExportLine) => line.is_legacy ? "Purana stock" : line.batch_code ?? line.found_batch_code ?? "—";
const formulaSafe = (value: unknown) => {
  let text = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(text) && !Number.isFinite(Number(text.trim()))) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function buildInventoryStocktakePdfTable(lines: InventoryStocktakeExportLine[], hideSystem: boolean) {
  const head = hideSystem
    ? ["Item", "Batch", "Expiry", "Asal ginti", "Note / wajah"]
    : ["Item", "Batch", "Expiry", "System", "Asal ginti", "Farq", "Note / wajah"];
  const body = lines.map((line) => {
    const note = line.note ?? (line.mark_wastage ? "Miyaad guzri" : "—");
    if (hideSystem) return [`${line.item_name} (${line.base_unit})`, batch(line), expiry(line), quantity(line.counted_qty), note];
    const variance = Number(line.variance ?? 0);
    const delta = Math.abs(variance) > .0000005 ? `${variance > 0 ? "+" : "−"}${quantity(Math.abs(variance))}` : "0";
    return [
      `${line.item_name} (${line.base_unit})`, batch(line), expiry(line), quantity(line.expected_qty), quantity(line.counted_qty),
      line.variance === null ? "—" : line.mark_wastage ? `${delta}; Zaya ${quantity(line.counted_qty)}` : delta, note,
    ];
  });
  return { head, body };
}

export function buildInventoryStocktakeCsv(lines: InventoryStocktakeExportLine[]) {
  const rows = [
    ["Item", "Unit", "Batch", "Expiry", "System quantity", "Physical count", "Variance", "Note", "Wastage"],
    ...lines.map((line) => [
      line.item_name, line.base_unit, batch(line), line.expiry_date ?? line.found_expiry_date ?? "",
      line.expected_qty, line.counted_qty, line.variance, line.note, line.mark_wastage,
    ]),
  ];
  return rows.map((row) => row.map(formulaSafe).join(",")).join("\r\n");
}
