import { expect, it } from "vitest";
import { buildInventoryStocktakeCsv, buildInventoryStocktakePdfTable, type InventoryStocktakeExportLine } from "@/lib/inventory-stocktake-report";

const sample = (overrides: Partial<InventoryStocktakeExportLine> = {}): InventoryStocktakeExportLine => ({
  item_name: "Wanda", base_unit: "kg", batch_code: "WK-1203", found_batch_code: null,
  expiry_date: "2026-12-28", found_expiry_date: null, is_legacy: false,
  expected_qty: 500, counted_qty: 480, variance: -20, note: "4% kam", mark_wastage: false,
  ...overrides,
});

it("builds a posted PDF table with the same per-lot count, variance, and reason as the sheet", () => {
  const { head, body } = buildInventoryStocktakePdfTable([
    sample({}), sample({ item_name: "Calcium", is_legacy: true, batch_code: null, expiry_date: null, expected_qty: 2, counted_qty: 2, variance: 0, note: null }),
    sample({ item_name: "Vaccine", batch_code: "FMD-0912", expected_qty: 3, counted_qty: 3, variance: 0, note: null, mark_wastage: true }),
  ], false);

  expect(head).toEqual(["Item", "Batch", "Expiry", "System", "Asal ginti", "Farq", "Note / wajah"]);
  expect(body[0]).toEqual(["Wanda (kg)", "WK-1203", expect.any(String), "500", "480", "−20", "4% kam"]);
  expect(body[1]).toEqual(["Calcium (kg)", "Purana stock", "—", "2", "2", "0", "—"]);
  expect(body[2]).toEqual(["Vaccine (kg)", "FMD-0912", expect.any(String), "3", "3", "0; Zaya 3", "Miyaad guzri"]);
});

it("omits system quantities and variance from a blind-count PDF table", () => {
  const { head, body } = buildInventoryStocktakePdfTable([sample()], true);
  expect(head).toEqual(["Item", "Batch", "Expiry", "Asal ginti", "Note / wajah"]);
  expect(body[0]).toHaveLength(head.length);
  expect(body[0]).not.toContain("500");
  expect(body[0]).not.toContain("−20");
});

it("exports all count rows to CSV and escapes spreadsheet formulas and separators", () => {
  const csv = buildInventoryStocktakeCsv([
    sample({ item_name: '=HYPERLINK("x")', note: "Shelf, top\nsealed" }),
    sample({ item_name: "Purana stock", batch_code: null, is_legacy: true }),
  ]);
  const rows = csv.split("\r\n");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toBe("Item,Unit,Batch,Expiry,System quantity,Physical count,Variance,Note,Wastage");
  expect(rows[1]).toContain("'=HYPERLINK");
  expect(rows[1]).toContain('"Shelf, top\nsealed"');
  expect(rows[2]).toContain("Purana stock");
});
