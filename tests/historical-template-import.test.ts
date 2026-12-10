import { expect, test } from "vitest";
import { HISTORICAL_IMPORT_TEMPLATES, buildHistoricalTemplateRows, previewHistoricalTemplate } from "../src/lib/historical-template-import";

const today = "2026-12-08";
const customer = { id: "11111111-1111-4111-8111-111111111111", label: "Demo Buyer" };
const animal = { id: "22222222-2222-4222-8222-222222222222", label: "QA-ANIMAL-1" };

test("customer history template requires matching selected customer and reports a preview only", () => {
  const result = previewHistoricalTemplate([
    [...HISTORICAL_IMPORT_TEMPLATES.customer_khata],
    ["Demo Buyer", "bill-001", "2026-10-01", "delivery", "4.50", "900", "0", "900", "October milk bill"],
  ], "customer_khata", customer, today);
  expect(result).toEqual({ count: 1, issues: [], rows: [expect.objectContaining({ record_id: "bill-001" })] });

  const mismatch = previewHistoricalTemplate([
    [...HISTORICAL_IMPORT_TEMPLATES.customer_khata],
    ["Other Buyer", "bill-002", "2026-10-02", "payment", "", "", "100", "800", "Payment"],
  ], "customer_khata", customer, today);
  expect(mismatch.issues).toEqual([{ row: 2, message: "customer_name chune gaye profile se bilkul match nahi karta." }]);
});

test("animal history template requires the selected exact tag", () => {
  const result = previewHistoricalTemplate([
    [...HISTORICAL_IMPORT_TEMPLATES.animal_history],
    ["QA-ANIMAL-1", "event-01", "2025-06-15", "Vaccination", "Fictional vaccine record"],
  ], "animal_history", animal, today);
  expect(result.issues).toEqual([]);
  expect(previewHistoricalTemplate([
    [...HISTORICAL_IMPORT_TEMPLATES.animal_history],
    ["QA-ANIMAL-2", "event-02", "2025-06-15", "Vaccination", "Wrong tag"],
  ], "animal_history", animal, today).issues[0].message).toMatch(/match nahi karta/);
});

test("headers, source IDs, dates, entry types, and numeric formats reject unsafe data", () => {
  expect(() => previewHistoricalTemplate([["name", "record_date"]], "customer_khata", customer, today)).toThrow(/template jaisi/);
  const result = previewHistoricalTemplate([
    [...HISTORICAL_IMPORT_TEMPLATES.customer_khata],
    ["Demo Buyer", "same-id", "2027-01-01", "unknown", "-1", "1.999", "1e2", "", ""],
    ["Demo Buyer", "same-id", "not-date", "delivery", "", "", "", "", "Duplicate"],
  ], "customer_khata", customer, today);
  expect(result.issues.map((issue) => issue.message)).toEqual(expect.arrayContaining([
    "Is file mein record_id dobara aaya hai.",
    "record_date pichhli ya aaj ki valid YYYY-MM-DD tareekh honi chahiye.",
    "entry_type delivery, payment, discount, refund, opening_balance, adjustment ya other ho.",
    "litres non-negative ho aur zyada se zyada 2 decimal hon.",
    "charged_rs non-negative ho aur zyada se zyada 2 decimal hon.",
    "paid_rs non-negative ho aur zyada se zyada 2 decimal hon.",
    "Har Khata row mein kam az kam aik litre ya raqam likhein.",
  ]));
});

test("source IDs are stable and changes under the same ID produce a different content digest", async () => {
  const first = previewHistoricalTemplate([
    [...HISTORICAL_IMPORT_TEMPLATES.customer_khata],
    ["Demo Buyer", "Bill-001", "2026-10-01", "delivery", "4.5", "900", "0", "900", "October milk bill"],
  ], "customer_khata", customer, today);
  const equivalent = previewHistoricalTemplate([
    [...HISTORICAL_IMPORT_TEMPLATES.customer_khata],
    ["Demo Buyer", "bill-001", "2026-10-01", "delivery", "4.50", "900.00", "0.00", "900.00", "October milk bill"],
  ], "customer_khata", customer, today);
  const changed = previewHistoricalTemplate([
    [...HISTORICAL_IMPORT_TEMPLATES.customer_khata],
    ["Demo Buyer", "bill-001", "2026-10-01", "delivery", "4.50", "901.00", "0.00", "901.00", "October milk bill"],
  ], "customer_khata", customer, today);
  const input = { kind: "customer_khata" as const, targetId: customer.id, targetLabel: customer.label, filename: "qa-demo.csv", sheetName: "CSV", fileSha256: "a".repeat(64) };
  const rowA = await buildHistoricalTemplateRows({ ...input, preview: first });
  const rowB = await buildHistoricalTemplateRows({ ...input, preview: equivalent });
  const rowC = await buildHistoricalTemplateRows({ ...input, preview: changed });
  expect(rowA[0].source_key).toBe(rowB[0].source_key);
  expect(rowA[0].row_sha256).toBe(rowB[0].row_sha256);
  expect(rowA[0].row_sha256).not.toBe(rowC[0].row_sha256);
  expect(rowA[0].source_cell).toBe("row:bill-001");
});

test("blank trailing cells are ignored but populated extra cells still block the row", () => {
  const header = [...HISTORICAL_IMPORT_TEMPLATES.customer_khata, "", " "];
  const result = previewHistoricalTemplate([
    header,
    ["Demo Buyer", "bill-010", "2026-10-01", "delivery", "1.25", "250", "", "", "Milk", ""],
    ["Demo Buyer", "bill-011", "2026-10-02", "payment", "", "", "100", "", "Payment", "extra"],
  ], "customer_khata", customer, today);
  expect(result.issues).toEqual([{ row: 3, message: "Column count template se nahi milta." }]);
  expect(() => previewHistoricalTemplate([[...header, "notes"]], "customer_khata", customer, today)).toThrow(/template jaisi/);
});
