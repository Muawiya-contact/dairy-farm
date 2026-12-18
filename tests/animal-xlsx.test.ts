import { expect, it } from "vitest";
import { ANIMAL_IMPORT_COLUMNS } from "../src/lib/animal-import";
import { createAnimalExcelTemplateBlob, readAnimalFile } from "../src/components/AnimalImportSection";

it("builds the Excel template with instructions, dropdowns, text tags, and no importable sample rows", async () => {
  const blob = await createAnimalExcelTemplateBlob();
  const file = new File([blob], "template.xlsx", { type: blob.type });
  const sheets = await readAnimalFile(file);
  expect(sheets.map((sheet) => sheet.name)).toEqual(["Janwar", "Hidayat"]);
  expect(sheets[0].headers).toEqual([...ANIMAL_IMPORT_COLUMNS]);
  expect(sheets[0].rows).toEqual([]);

  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await blob.arrayBuffer()) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const animals = workbook.getWorksheet("Janwar");
  expect(animals?.getCell("A2").numFmt).toBe("@");
  expect(animals?.getCell("B2").dataValidation?.formulae).toEqual(['"cow,buffalo"']);
  expect(animals?.getCell("D2").dataValidation?.formulae).toEqual(['"cow,heifer,calf,bull"']);
  expect(workbook.getWorksheet("Hidayat")?.getCell("A1").text).toMatch(/template v2/);
});

it("reads cached formulas, rich text and Pakistan Excel dates while reporting risky rows", async () => {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Janwar");
  sheet.addRow([...ANIMAL_IMPORT_COLUMNS]);
  const values: Record<string, string | Date> = {
    species: "cow", sex: "female", category: "cow", source: "gift",
    arrival_date: new Date("2026-12-16T23:00:00.000Z"),
  };
  const row = (tag: string) => ANIMAL_IMPORT_COLUMNS.map((field) => field === "tag" ? tag : values[field] ?? "");
  sheet.addRow(row("0007"));
  sheet.getCell("A2").value = 7;
  sheet.getCell("R2").value = { richText: [{ text: "healthy " }, { text: "animal" }] };
  sheet.addRow(row("FORMULA-2"));
  sheet.getCell("A3").value = { formula: '"FORMULA-2"', result: "FORMULA-2" };
  sheet.addRow(row(""));
  sheet.getCell("A4").value = { formula: "1+1" };
  sheet.getRow(4).hidden = true;
  sheet.mergeCells("Q3:R3");

  const buffer = await workbook.xlsx.writeBuffer();
  const parsed = await readAnimalFile(new File([buffer], "edge-cases.xlsx"));
  expect(parsed[0].mergedRanges).toBe(1);
  expect(parsed[0].hiddenRows).toBe(1);
  expect(parsed[0].rows).toHaveLength(3);
  expect(parsed[0].rows[0].cells[0]).toBe("7");
  expect(parsed[0].rows[0].cells[5]).toBe("2026-12-17");
  expect(parsed[0].rows[0].cells[17]).toBe("healthy animal");
  expect(parsed[0].rows[0].warnings).toContain("Tag Excel ne number bana diya — leading zero check karein.");
  expect(parsed[0].rows[1].cells[0]).toBe("FORMULA-2");
  expect(parsed[0].rows[2].warnings.join(" ")).toMatch(/formula ka cached result nahi/);
});
