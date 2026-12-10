import { addDays } from "./dates";

export const HISTORICAL_IMPORT_TEMPLATES = {
  customer_khata: ["customer_name", "record_id", "record_date", "entry_type", "litres", "charged_rs", "paid_rs", "remaining_rs", "description"],
  animal_history: ["animal_tag", "record_id", "record_date", "event_type", "description"],
} as const;

export type HistoricalTemplateKind = keyof typeof HISTORICAL_IMPORT_TEMPLATES;
export type HistoricalTemplateTarget = { id: string; label: string };
export type HistoricalTemplateIssue = { row: number; message: string };
export type HistoricalTemplatePreview = {
  count: number;
  issues: HistoricalTemplateIssue[];
  rows: Record<string, string>[];
};

export type HistoricalTemplateRow = {
  source_key: string;
  kind: "customer_entry" | "animal_event";
  record_date: string;
  source_label: string;
  canonical_label: string;
  customer_id: string | null;
  animal_id: string | null;
  source_workbook: string;
  source_sheet: string;
  source_cell: string;
  source_file_sha256: string;
  row_sha256: string;
  litres: string | null;
  charged_rs: string | null;
  paid_rs: string | null;
  remaining_rs: string | null;
  details:
    | { template_import: string; source_id: string; entry_type: string; description: string }
    | { template_import: string; source_id: string; event_type: string; description: string };
};

const entryTypes = new Set(["delivery", "payment", "discount", "refund", "opening_balance", "adjustment", "other"]);
const recordIdPattern = /^[a-z0-9][a-z0-9._:-]{0,79}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function canonicalDecimal(raw: string, signed: boolean, maxIntegerDigits: number): string | null {
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  if (!signed && raw.startsWith("-")) return null;
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [wholeRaw, fractionalRaw = ""] = unsigned.split(".");
  const whole = wholeRaw.replace(/^0+(?=\d)/, "");
  if (whole.length > maxIntegerDigits) return null;
  const fraction = fractionalRaw.padEnd(2, "0");
  if (negative && /^0+$/.test(whole + fraction)) return `0.${fraction}`;
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

function validDate(value: string, today: string): boolean {
  if (!datePattern.test(value)) return false;
  try {
    addDays(value, 0);
    return value <= today;
  } catch {
    return false;
  }
}

// Spreadsheet apps often keep blank, formatted cells after the last column.
// Ignore them so only populated extra cells block an import.
function usedCells(cells: string[]): string[] {
  let end = cells.length;
  while (end > 0 && !(cells[end - 1] ?? "").trim()) end--;
  return cells.slice(0, end);
}

function exactHeaders(header: string[], columns: readonly string[]): boolean {
  const used = usedCells(header);
  return used.length === columns.length && used.every((cell, index) => cell.trim() === columns[index]);
}

export function previewHistoricalTemplate(
  matrix: string[][],
  kind: HistoricalTemplateKind,
  target: HistoricalTemplateTarget | null,
  today: string,
): HistoricalTemplatePreview {
  const columns = HISTORICAL_IMPORT_TEMPLATES[kind];
  const [header = [], ...body] = matrix;
  if (!exactHeaders(header, columns)) {
    throw new RangeError("Column names aur unki tartib download kiye gaye template jaisi honi chahiye.");
  }
  const filled = body.map((cells, index) => ({ cells, line: index + 2 })).filter(({ cells }) => cells.some((cell) => cell.trim()));
  if (filled.length > 5000) throw new RangeError("Aik file mein 5000 se zyada rows na rakhein.");
  const issues: HistoricalTemplateIssue[] = [];
  const rows: Record<string, string>[] = [];
  const seen = new Set<string>();

  for (const { cells, line } of filled) {
    const row = Object.fromEntries(columns.map((column, index) => [column, (cells[index] ?? "").trim()]));
    rows.push(row);
    const problems: string[] = [];
    if (usedCells(cells).length > columns.length) problems.push("Column count template se nahi milta.");
    const identityKey = kind === "customer_khata" ? "customer_name" : "animal_tag";
    if (!target) problems.push("Pehle maujooda customer ya janwar chunein.");
    else if (row[identityKey] !== target.label) problems.push(`${identityKey} chune gaye profile se bilkul match nahi karta.`);
    if (!recordIdPattern.test(row.record_id.toLowerCase())) problems.push("record_id mein letters, numbers, dot, colon, dash ya underscore likhein.");
    else {
      const sourceId = row.record_id.toLowerCase();
      if (seen.has(sourceId)) problems.push("Is file mein record_id dobara aaya hai.");
      seen.add(sourceId);
    }
    if (!validDate(row.record_date, today)) problems.push("record_date pichhli ya aaj ki valid YYYY-MM-DD tareekh honi chahiye.");

    if (kind === "customer_khata") {
      if (!entryTypes.has(row.entry_type)) problems.push("entry_type delivery, payment, discount, refund, opening_balance, adjustment ya other ho.");
      const litres = row.litres ? canonicalDecimal(row.litres, false, 10) : null;
      const charged = row.charged_rs ? canonicalDecimal(row.charged_rs, false, 12) : null;
      const paid = row.paid_rs ? canonicalDecimal(row.paid_rs, false, 12) : null;
      const remaining = row.remaining_rs ? canonicalDecimal(row.remaining_rs, true, 12) : null;
      if (row.litres && !litres) problems.push("litres non-negative ho aur zyada se zyada 2 decimal hon.");
      if (row.charged_rs && !charged) problems.push("charged_rs non-negative ho aur zyada se zyada 2 decimal hon.");
      if (row.paid_rs && !paid) problems.push("paid_rs non-negative ho aur zyada se zyada 2 decimal hon.");
      if (row.remaining_rs && !remaining) problems.push("remaining_rs signed ho sakta hai aur zyada se zyada 2 decimal hon.");
      if (!litres && !charged && !paid && !remaining) problems.push("Har Khata row mein kam az kam aik litre ya raqam likhein.");
      if (row.description.length > 500) problems.push("description 500 characters se chhoti rakhein.");
      if (!row.description) problems.push("description likhein taake purane record ki wajah samajh aaye.");
    } else {
      if (!row.event_type || row.event_type.length > 80) problems.push("event_type 1 se 80 characters ka likhein.");
      if (!row.description || row.description.length > 500) problems.push("description 1 se 500 characters ka likhein.");
    }
    for (const message of problems) issues.push({ row: line, message });
  }
  if (!filled.length) issues.push({ row: 1, message: "Template mein abhi koi data row nahi hai." });
  return { count: filled.length, issues, rows };
}

export async function sha256Hex(value: ArrayBuffer | string): Promise<string> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function buildHistoricalTemplateRows(input: {
  preview: HistoricalTemplatePreview;
  kind: HistoricalTemplateKind;
  targetId: string;
  targetLabel: string;
  filename: string;
  sheetName: string;
  fileSha256: string;
}): Promise<HistoricalTemplateRow[]> {
  const { preview, kind, targetId, targetLabel, filename, sheetName, fileSha256 } = input;
  if (preview.issues.length || !preview.count) throw new RangeError("Maslay wali file import nahi ho sakti.");
  const isCustomer = kind === "customer_khata";
  return Promise.all(preview.rows.map(async (row) => {
    const sourceId = row.record_id.toLowerCase();
    const canonical = isCustomer
      ? {
          kind: "customer_entry", target_id: targetId, source_id: sourceId, record_date: row.record_date,
          source_label: targetLabel, entry_type: row.entry_type,
          litres: row.litres ? canonicalDecimal(row.litres, false, 10) : null,
          charged_rs: row.charged_rs ? canonicalDecimal(row.charged_rs, false, 12) : null,
          paid_rs: row.paid_rs ? canonicalDecimal(row.paid_rs, false, 12) : null,
          remaining_rs: row.remaining_rs ? canonicalDecimal(row.remaining_rs, true, 12) : null,
          description: row.description,
        }
      : {
          kind: "animal_event", target_id: targetId, source_id: sourceId, record_date: row.record_date,
          source_label: targetLabel, event_type: row.event_type, description: row.description,
        };
    const sourceKey = await sha256Hex(`dairy-historical-template-v1|${canonical.kind}|${targetId}|${sourceId}`);
    const rowHash = await sha256Hex(JSON.stringify(canonical));
    return {
      source_key: sourceKey,
      kind: isCustomer ? "customer_entry" as const : "animal_event" as const,
      record_date: row.record_date,
      source_label: row[isCustomer ? "customer_name" : "animal_tag"],
      canonical_label: targetLabel,
      customer_id: isCustomer ? targetId : null,
      animal_id: isCustomer ? null : targetId,
      source_workbook: filename,
      source_sheet: sheetName,
      source_cell: `row:${sourceId}`,
      source_file_sha256: fileSha256,
      row_sha256: rowHash,
      litres: isCustomer && row.litres ? canonicalDecimal(row.litres, false, 10) : null,
      charged_rs: isCustomer && row.charged_rs ? canonicalDecimal(row.charged_rs, false, 12) : null,
      paid_rs: isCustomer && row.paid_rs ? canonicalDecimal(row.paid_rs, false, 12) : null,
      remaining_rs: isCustomer && row.remaining_rs ? canonicalDecimal(row.remaining_rs, true, 12) : null,
      details: isCustomer
        ? { template_import: "v1", source_id: sourceId, entry_type: row.entry_type, description: row.description }
        : { template_import: "v1", source_id: sourceId, event_type: row.event_type, description: row.description },
    };
  }));
}
