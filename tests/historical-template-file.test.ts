import { expect, test } from "vitest";
import ExcelJS from "exceljs";
import { decodeHistoricalCsv, readHistoricalXlsx } from "../src/lib/historical-template-file";

test("historical CSV accepts a UTF-8 BOM and preserves quoted multiline cells", () => {
  const csv = "\uFEFFcustomer_name,record_id\r\n\"Demo, Buyer\",bill-1\r\n\"first line\nsecond line\",bill-2\r\n";
  expect(decodeHistoricalCsv(new TextEncoder().encode(csv).buffer)).toEqual([
    ["customer_name", "record_id"],
    ["Demo, Buyer", "bill-1"],
    ["first line\nsecond line", "bill-2"],
  ]);
});

test("historical CSV rejects invalid UTF-8 with a specific file-format message", () => {
  expect(() => decodeHistoricalCsv(new Uint8Array([0xff]).buffer)).toThrow(
    "CSV ko UTF-8 encoding mein save karke dobara upload karein.",
  );
});

async function xlsx(build: (workbook: ExcelJS.Workbook) => void): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  build(workbook);
  const buffer = await workbook.xlsx.writeBuffer();
  return buffer instanceof ArrayBuffer ? buffer : new Uint8Array(buffer).slice().buffer;
}

test("xlsx reader ignores formatted empty sheets and rows and keeps date-only cells on the same day", async () => {
  const previousTz = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    const bytes = await xlsx((workbook) => {
      const sheet = workbook.addWorksheet("Data");
      sheet.addRow(["animal_tag", "record_id", "record_date", "event_type", "description"]);
      sheet.addRow(["101", "qa-1", new Date(Date.UTC(2026, 9, 1)), "Vaccination", "Fictional"]);
      sheet.getCell("A9000").font = { bold: true };
      workbook.addWorksheet("Notes").getCell("A1").font = { bold: true };
    });
    const result = await readHistoricalXlsx(bytes);
    expect(result.sheetName).toBe("Data");
    expect(result.matrix[1]).toEqual(["101", "qa-1", "2026-10-01", "Vaccination", "Fictional"]);
  } finally {
    if (previousTz === undefined) delete process.env.TZ; else process.env.TZ = previousTz;
  }
});

test("xlsx reader still rejects two data sheets", async () => {
  const bytes = await xlsx((workbook) => {
    workbook.addWorksheet("A").addRow(["x"]);
    workbook.addWorksheet("B").addRow(["y"]);
  });
  await expect(readHistoricalXlsx(bytes)).rejects.toThrow(/sirf aik data sheet/);
});
