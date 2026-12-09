import { parseCsv } from "./import-preview";

export function decodeHistoricalCsv(bytes: ArrayBuffer): string[][] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new RangeError("CSV ko UTF-8 encoding mein save karke dobara upload karein.");
  }
  return parseCsv(text);
}

// ExcelJS stores date-only cells as UTC midnight. Read them in UTC so a
// browser outside Pakistan does not shift the date by a day.
function safeFileCell(value: unknown, row: number): string {
  if (value == null) return "";
  if (value instanceof Date) {
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
  }
  if (typeof value === "object") throw new RangeError(`Excel row ${row}: formula ya rich text ko plain value banayein.`);
  return String(value);
}

export async function readHistoricalXlsx(bytes: ArrayBuffer): Promise<{ matrix: string[][]; sheetName: string }> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  } catch {
    throw new RangeError("Excel .xlsx file nahi khuli. Saaf .xlsx template dobara save karke upload karein.");
  }
  // rowCount also counts rows that only have formatting; actualRowCount counts rows with values.
  const sheets = workbook.worksheets.filter((sheet) => sheet.actualRowCount > 0);
  if (sheets.length !== 1) throw new RangeError("Excel file mein sirf aik data sheet rakhein.");
  const sheet = sheets[0];
  if (sheet.actualRowCount > 5001) throw new RangeError("Aik file mein 5000 se zyada rows na rakhein.");
  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, line) => {
    matrix[line - 1] = Array.from({ length: row.cellCount }, (_, index) => safeFileCell(row.getCell(index + 1).value, line));
  });
  return { matrix: Array.from(matrix, (cells) => cells ?? []), sheetName: sheet.name };
}
