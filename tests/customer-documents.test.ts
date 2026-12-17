import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { downloadBlob } from "../src/lib/export-data";
import {
  balanceLabel, buildCompanyDeliveryStatementPdf, buildCustomerPeriodStatementPdf, buildCustomerStatementPdf, buildPaymentReceiptPdf, customerPeriodStatementFigures,
  customerPeriodStatementMessage, customerPeriodStatementRows, documentFilename,
  receiptMessage, shareCustomerPdf, statementLines, statementMessage,
} from "../src/lib/customer-documents";
import type { Customer, CustomerReport, FarmData, Payment } from "../src/lib/farm-data";
import type { CustomerPeriodLedgerLine, CustomerPeriodLedgerSummary } from "../src/lib/reporting";
import type { FarmSettings } from "../src/lib/settings";
import { normalizeCompanyStatement } from "../src/lib/company-statement";

vi.mock("../src/lib/export-data", () => ({ downloadBlob: vi.fn() }));

const farm = { farm_name: "Saim Dairy Farm", owner_name: "Saim", contact_phone: "+923001234567", whatsapp_footer: "Shukriya" } as FarmSettings;
const customer = { id: "c1", name: "Ahmed / Test", phone: "+923001234568" } as Customer;
const report = { customer_id: "c1", previous_balance: -500, litres: 10, amount: 1800, paid: 500, discount: 0, balance: 800 } as CustomerReport;
const payment = { id: "payment-1", customer_id: "c1", payment_date: "2026-10-14", amount: 500, kind: "payment", method: "cash", account_id: "a1", note: null } as Payment;
const data = {
  deliveries: [
    { id: "d1", customer_id: "c1", delivery_date: "2026-10-13", shift: "morning" as const, litres: 10, rate: 180, amount: 1800 },
    { id: "d2", customer_id: "c1", delivery_date: "2026-09-30", shift: "morning" as const, litres: 2, rate: 180, amount: 360 },
  ],
  companyBills: [], payments: [payment],
} satisfies Pick<FarmData, "deliveries" | "companyBills" | "payments">;

const periodReport = (overrides: Partial<CustomerPeriodLedgerSummary> = {}): CustomerPeriodLedgerSummary => ({
  opening_balance: 0, litres: 0, charges: 0, payments: 0, discounts: 0, refunds: 0,
  balance_adjustments: 0, closing_balance: 0, ...overrides,
});

beforeAll(() => vi.stubGlobal("fetch", async (url: string) => {
  const filename = url.split("/").pop();
  if (filename === "icon-192.png") return new Response(readFileSync(resolve("public/brand", filename)));
  if (filename === "coding-moves-services.png") return new Response(readFileSync(resolve("public/brand", filename)));
  if (!url.startsWith("/fonts/pdf/")) return new Response(null, { status: 404 });
  return new Response(readFileSync(resolve("public/fonts/pdf", filename!)));
}));
beforeEach(() => vi.mocked(downloadBlob).mockClear());
afterAll(() => vi.unstubAllGlobals());

it("builds a selected-month ledger from saved records without pulling in another month", () => {
  expect(statementLines(data, "c1", "2026-10")).toMatchObject([
    { id: "d1", charge: 1800, credit: 0, litres: 10 },
    { id: "payment-1", charge: 0, credit: 500, litres: null },
  ]);
  expect(balanceLabel(-500)).toContain("advance");
  expect(balanceLabel(800)).toContain("Baqi");
  expect(documentFilename(customer, "bill", "2026-10")).toBe("bill-Ahmed-Test-2026-10.pdf");
});

it("includes farm identity and exact payment reference in share text", () => {
  expect(statementMessage(farm, customer, "2026-10", report)).toContain("+923001234567");
  expect(statementMessage(farm, customer, "2026-10", report)).toContain("Baqi Rs 800.00");
  expect(statementMessage(farm, customer, "2026-10", report)).toContain("Doodh delivery: 10 L");
  expect(receiptMessage(farm, customer, payment)).toContain("payment-1");
  expect(statementMessage(farm, customer, "2026-10", report)).not.toContain("Dopehr delivery");
  expect(statementMessage(farm, customer, "2026-10", report, 2)).toContain("Dopehr delivery: 2 L");
});

it("keeps saved shift details in Subah, Dopehr, Shaam order on a bill", () => {
  const lines = statementLines({ ...data, deliveries: [
    { ...data.deliveries[0], id: "shaam", shift: "evening", litres: 3 },
    { ...data.deliveries[0], id: "dopehr", shift: "noon", litres: 2 },
    data.deliveries[0],
  ] }, "c1", "2026-10");
  expect(lines.filter((line) => line.detail.endsWith("doodh")).map((line) => line.detail))
    .toEqual(["Subah doodh", "Dopehr doodh", "Shaam doodh"]);
});

it("labels the example's Rs 100 credit as a customer advance and keeps same-day columns and rows", () => {
  const lines: CustomerPeriodLedgerLine[] = [
    { entry_date: "2026-12-09", entry_kind: "delivery", detail: "Subah doodh", litres: 5, charge: 900, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 2180, reference_id: "delivery-1" },
    { entry_date: "2026-12-09", entry_kind: "delivery", detail: "Shaam doodh", litres: 4, charge: 720, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 2900, reference_id: "delivery-2" },
    { entry_date: "2026-12-09", entry_kind: "payment", detail: "Wusooli", litres: null, charge: 0, credit: 1500, payment: 1500, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 1400, reference_id: "payment-1" },
    { entry_date: "2026-12-09", entry_kind: "payment", detail: "Wusooli", litres: null, charge: 0, credit: 1500, payment: 1500, discount: 0, refund: 0, balance_adjustment: 0, running_balance: -100, reference_id: "payment-2" },
  ];
  const report = periodReport({ opening_balance: 1280, litres: 9, charges: 1620, payments: 3000, closing_balance: -100 });
  const figures = customerPeriodStatementFigures(report);
  const rows = customerPeriodStatementRows(lines, new Map([["delivery-1", 180], ["delivery-2", 180]]));

  expect(figures).toMatchObject({ totalPayable: 2900, closingBalance: -100, finalDescription: { label: "Customer Advance", amount: 100 } });
  expect(rows).toHaveLength(4);
  expect(rows.map((row) => [row.details, row.litres, row.rate, row.charges, row.payment, row.adjustment, row.runningBalance])).toEqual([
    ["Subah doodh", "5.00", "180.00", "900.00", "-", "-", "+ 2,180.00"],
    ["Shaam doodh", "4.00", "180.00", "720.00", "-", "-", "+ 2,900.00"],
    ["Wusooli", "-", "-", "-", "1,500.00", "-", "+ 1,400.00"],
    ["Wusooli", "-", "-", "-", "1,500.00", "-", "- 100.00"],
  ]);
  expect(customerPeriodStatementMessage(farm, customer, "2026-12-09", "2026-12-09", report)).toContain("Customer Advance: Rs 100.00");
});

it("shows each ledger value in its own column and uses a dash for non-applicable cells", () => {
  const lines: CustomerPeriodLedgerLine[] = [
    { entry_date: "2026-12-09", entry_kind: "delivery", detail: "Subah doodh", litres: 1, charge: 100, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 100, reference_id: "delivery-1" },
    { entry_date: "2026-12-09", entry_kind: "delivery", detail: "Shaam doodh", litres: 1, charge: 0, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 100, reference_id: "free-delivery" },
    { entry_date: "2026-12-09", entry_kind: "company_bill", detail: "Company parchi (2026-12-01 - 2026-12-09)", litres: 10, charge: 500, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 600, reference_id: "company-bill" },
    { entry_date: "2026-12-09", entry_kind: "payment", detail: "Wusooli", litres: null, charge: 0, credit: 100, payment: 100, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 500, reference_id: "payment-1" },
    { entry_date: "2026-12-09", entry_kind: "discount", detail: "Riayat", litres: null, charge: 0, credit: 20, payment: 0, discount: 20, refund: 0, balance_adjustment: 0, running_balance: 480, reference_id: "discount-1" },
    { entry_date: "2026-12-09", entry_kind: "refund", detail: "Customer advance wapas", litres: null, charge: 0, credit: -10, payment: 0, discount: 0, refund: 10, balance_adjustment: 0, running_balance: 490, reference_id: "refund-1" },
    { entry_date: "2026-12-09", entry_kind: "balance_adjustment", detail: "Purana Khata: usage", litres: null, charge: 0, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: -5, running_balance: 485, reference_id: "adjustment-1" },
  ];
  const rows = customerPeriodStatementRows(lines, new Map([["delivery-1", 100]]));

  expect(rows).toHaveLength(lines.length);
  expect(rows.every((row) => [row.date, row.details, row.litres, row.rate, row.charges, row.payment, row.adjustment, row.runningBalance].every(Boolean))).toBe(true);
  expect(rows[0]).toMatchObject({ litres: "1.00", rate: "100.00", charges: "100.00", payment: "-", adjustment: "-", runningBalance: "+ 100.00" });
  expect(rows[1]).toMatchObject({ litres: "1.00", rate: "No charge", charges: "-", payment: "-", adjustment: "-" });
  expect(rows[2]).toMatchObject({ litres: "10.00", rate: "-", charges: "500.00", payment: "-", adjustment: "-" });
  expect(rows[3]).toMatchObject({ litres: "-", rate: "-", charges: "-", payment: "100.00", adjustment: "-" });
  expect(rows[4].adjustment).toBe("- 20.00");
  expect(rows[5].adjustment).toBe("+ 10.00");
  expect(rows[6].adjustment).toBe("- 5.00");
  const missingRate = customerPeriodStatementRows([{ ...lines[0], reference_id: "missing-rate" }], new Map())[0];
  expect(missingRate.rate).toBe("Not saved");
});

it("keeps discounts, refunds, and signed balance adjustments visible as separate ledger rows", () => {
  const lines: CustomerPeriodLedgerLine[] = [
    { entry_date: "2026-12-09", entry_kind: "discount", detail: "Riayat", litres: null, charge: 0, credit: 20, payment: 0, discount: 20, refund: 0, balance_adjustment: 0, running_balance: 80, reference_id: "discount-1" },
    { entry_date: "2026-12-09", entry_kind: "refund", detail: "Customer advance wapas", litres: null, charge: 0, credit: -10, payment: 0, discount: 0, refund: 10, balance_adjustment: 0, running_balance: 90, reference_id: "refund-1" },
    { entry_date: "2026-12-09", entry_kind: "balance_adjustment", detail: "Purana Khata", litres: null, charge: 0, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: -5, running_balance: 85, reference_id: "adjustment-1" },
    { entry_date: "2026-12-04", entry_kind: "balance_adjustment", detail: "Purana Khata: usage", litres: null, charge: 0, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 10_000, running_balance: 168_000, reference_id: "90a79ce3-0000-4000-8000-000000000001" },
  ];

  expect(customerPeriodStatementRows(lines, new Map()).map((row) => [row.details, row.adjustment]))
    .toEqual([
      ["Riayat", "- 20.00"], ["Customer advance wapas", "+ 10.00"], ["Purana Khata", "- 5.00"],
      ["Purana Khata: usage", "+ 10,000.00"],
    ]);
  expect(customerPeriodStatementRows(lines, new Map())[3].runningBalance).toBe("+ 168,000.00");
});

it.each([
  ["underpayment", periodReport({ opening_balance: 1280, charges: 1620, payments: 2500, closing_balance: 400 }), "Balance Due", 400],
  ["exact payment", periodReport({ opening_balance: 1280, charges: 1620, payments: 2900, closing_balance: 0 }), "Hisaab saaf", 0],
  ["existing advance", periodReport({ opening_balance: -200, charges: 100, closing_balance: -100 }), "Customer Advance", 100],
  ["discount, refund and balance adjustment", periodReport({ opening_balance: 500, charges: 200, payments: 300, discounts: 50, refunds: 20, balance_adjustments: -10, closing_balance: 360 }), "Balance Due", 360],
])("reports %s using the ledger sign convention", (_scenario, report, label, value) => {
  expect(customerPeriodStatementFigures(report as CustomerPeriodLedgerSummary).finalDescription).toEqual({ label, amount: value });
});

it("builds a one-page statement with populated ledger rows and an advance summary", async () => {
  const lines: CustomerPeriodLedgerLine[] = [
    { entry_date: "2026-12-09", entry_kind: "delivery", detail: "Subah doodh", litres: 9, charge: 1620, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 2900, reference_id: "delivery-1" },
    { entry_date: "2026-12-09", entry_kind: "payment", detail: "Wusooli", litres: null, charge: 0, credit: 3000, payment: 3000, discount: 0, refund: 0, balance_adjustment: 0, running_balance: -100, reference_id: "payment-1" },
  ];
  const bytes = await buildCustomerPeriodStatementPdf({
    farm, customer, from: "2026-12-09", to: "2026-12-09",
    report: periodReport({ opening_balance: 1280, litres: 9, charges: 1620, payments: 3000, closing_balance: -100 }),
    lines, deliveryRates: new Map([["delivery-1", 180]]),
  });
  const pdf = new TextDecoder().decode(bytes);

  expect(pdf.slice(0, 8).toString()).toBe("%PDF-1.3");
  expect(bytes.length).toBeGreaterThan(2000);
  expect(pdf).toContain("/Subtype /Image");
  expect(pdf).toContain("/NotoSans");
  expect(pdf).toContain("https://codingmoves.com/?utm_source=dairy-app");
  expect(Number(pdf.match(/\/Count (\d+)/)?.[1] ?? 0)).toBe(1);
});

it("keeps the source statement opening and old-balance adjustment on one page", async () => {
  const lines: CustomerPeriodLedgerLine[] = [
    { entry_date: "2026-12-04", entry_kind: "balance_adjustment", detail: "Purana Khata: usage", litres: null, charge: 0, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 10_000, running_balance: 168_000, reference_id: "90a79ce3-0000-4000-8000-000000000001" },
  ];
  const bytes = await buildCustomerPeriodStatementPdf({
    farm, customer, from: "2026-12-01", to: "2026-12-09",
    report: periodReport({ opening_balance: 158_000, balance_adjustments: 10_000, closing_balance: 168_000 }),
    lines, deliveryRates: new Map(),
  });
  const pdf = new TextDecoder().decode(bytes);

  expect(pdf).toContain("/Count 1");
});

it("wraps long farm/customer names and keeps large statement values legible", async () => {
  const longFarm = {
    ...farm,
    farm_name: "Saim Dairy Farm · Northern Valley Collection and Processing Cooperative ".repeat(2),
    owner_name: "Owner with a very long display name",
    whatsapp_footer: "Thank you for supporting the farm. Please contact us for any clarification. ".repeat(4),
  } as FarmSettings;
  const longCustomer = {
    ...customer,
    name: "QA Customer with a long name for clipping and overlapping checks ".repeat(2),
  } as Customer;
  const lines: CustomerPeriodLedgerLine[] = Array.from({ length: 4 }, (_, index) => ({
    entry_date: `2026-12-0${index + 1}`, entry_kind: "delivery",
    detail: "Long delivery detail that should wrap cleanly without clipping or crossing another column. ".repeat(2),
    litres: 10, charge: 9_999_999_999.9, credit: 0, payment: 0, discount: 0, refund: 0,
    balance_adjustment: 0, running_balance: 9_999_999_999.9 * (index + 1), reference_id: `long-${index}`,
  }));
  const rows = customerPeriodStatementRows(lines, new Map(lines.map((line) => [line.reference_id, 999_999_999.99])));
  const bytes = await buildCustomerPeriodStatementPdf({
    farm: longFarm, customer: longCustomer, from: "2026-12-01", to: "2026-12-04",
    report: periodReport({ litres: 40, charges: 39_999_999_999.6, closing_balance: 39_999_999_999.6 }),
    lines, deliveryRates: new Map(lines.map((line) => [line.reference_id, 999_999_999.99])),
  });
  const pdf = new TextDecoder().decode(bytes);

  expect(rows[0]).toMatchObject({
    litres: "10.00", rate: "999,999,999.99", charges: "9,999,999,999.90",
    runningBalance: "+ 9,999,999,999.90",
  });
  expect(Number(pdf.match(/\/Count (\d+)/)?.[1] ?? 0)).toBe(2);
  expect(pdf).toContain("/Subtype /Image");
});

it("paginates the summary below the repeated customer header", async () => {
  const lines: CustomerPeriodLedgerLine[] = Array.from({ length: 10 }, (_, index) => ({
    entry_date: "2026-12-" + String(index + 1).padStart(2, "0"),
    entry_kind: index === 9 ? "payment" : "delivery",
    detail: index === 9 ? "Wusooli" : "Subah doodh",
    litres: index === 9 ? null : 90,
    charge: index === 9 ? 0 : 16_200,
    credit: index === 9 ? 16_500 : 0,
    payment: index === 9 ? 16_500 : 0,
    discount: 0, refund: 0, balance_adjustment: 0,
    running_balance: index < 9 ? 16_200 * (index + 1) : 129_300,
    reference_id: "statement-row-" + index,
  }));
  const bytes = await buildCustomerPeriodStatementPdf({
    farm, customer, from: "2026-12-01", to: "2026-12-10",
    report: periodReport({ litres: 810, charges: 145_800, payments: 16_500, closing_balance: 129_300 }),
    lines,
    deliveryRates: new Map(lines.filter((line) => line.entry_kind === "delivery").map((line) => [line.reference_id, 180] as const)),
  });
  const pdf = new TextDecoder().decode(bytes);

  expect(Number(pdf.match(/\/Count (\d+)/)?.[1] ?? 0)).toBe(2);
});

it("paginates a long statement and keeps the farm thank-you message printable", async () => {
  const lines: CustomerPeriodLedgerLine[] = Array.from({ length: 35 }, (_, index) => ({
    entry_date: `2026-12-${String((index % 9) + 1).padStart(2, "0")}`,
    entry_kind: "delivery", detail: "Subah doodh", litres: 2, charge: 360, credit: 0, payment: 0,
    discount: 0, refund: 0, balance_adjustment: 0, running_balance: 360 * (index + 1), reference_id: `delivery-${index}`,
  }));
  const bytes = await buildCustomerPeriodStatementPdf({
    farm: { ...farm, whatsapp_footer: "Shukriya. ".repeat(300) } as FarmSettings,
    customer, from: "2026-12-01", to: "2026-12-09",
    report: periodReport({ litres: 70, charges: 12_600, closing_balance: 12_600 }),
    lines, deliveryRates: new Map(lines.map((line) => [line.reference_id, 180])),
  });
  const pdf = new TextDecoder().decode(bytes);

  expect(Number(pdf.match(/\/Count (\d+)/)?.[1] ?? 0)).toBeGreaterThan(1);
  expect(pdf).toContain("/NotoSans");
  expect(pdf).toContain("/Subtype /Image");
});

it("keeps a twelve-month statement at readable font size and adds pages for its rows", async () => {
  const lines: CustomerPeriodLedgerLine[] = Array.from({ length: 150 }, (_, index) => {
    const month = String(Math.floor(index / 13) + 1).padStart(2, "0");
    const day = String((index % 13) + 1).padStart(2, "0");
    return {
      entry_date: `2026-${month}-${day}`,
      entry_kind: "delivery", detail: "Subah doodh", litres: 20, charge: 3_600, credit: 0, payment: 0,
      discount: 0, refund: 0, balance_adjustment: 0, running_balance: 3_600 * (index + 1),
      reference_id: `year-delivery-${index}`,
    };
  });
  const bytes = await buildCustomerPeriodStatementPdf({
    farm, customer, from: "2026-01-01", to: "2026-12-31",
    report: periodReport({ litres: 3_000, charges: 540_000, closing_balance: 540_000 }),
    lines, deliveryRates: new Map(lines.map((line) => [line.reference_id, 180])),
  });
  const pdf = new TextDecoder().decode(bytes);
  const pageCount = Number(pdf.match(/\/Count (\d+)/)?.[1] ?? 0);

  // Keep the 8.2 pt ledger text and paginate instead of shrinking a long range to fit.
  expect(pageCount).toBeGreaterThan(8);
  expect(pdf.match(/8\.2 Tf/g)?.length ?? 0).toBeGreaterThan(lines.length);
});

it("keeps the short thank-you with the final summary page for a long ledger", async () => {
  const lines: CustomerPeriodLedgerLine[] = Array.from({ length: 24 }, (_, index) => ({
    entry_date: `2026-12-${String((index % 9) + 1).padStart(2, "0")}`,
    entry_kind: "delivery", detail: "Subah doodh", litres: 2, charge: 360, credit: 0, payment: 0,
    discount: 0, refund: 0, balance_adjustment: 0, running_balance: 360 * (index + 1), reference_id: `delivery-${index}`,
  }));
  const build = (farmSettings: FarmSettings) => buildCustomerPeriodStatementPdf({
    farm: farmSettings, customer, from: "2026-12-01", to: "2026-12-09",
    report: periodReport({ litres: 70, charges: 12_600, closing_balance: 12_600 }),
    lines, deliveryRates: new Map(lines.map((line) => [line.reference_id, 180])),
  });
  const [withoutFooter, withShortFooter] = await Promise.all([
    build({ ...farm, whatsapp_footer: "" } as FarmSettings),
    build(farm),
  ]);
  const pageCount = (bytes: Uint8Array) => Number(new TextDecoder().decode(bytes).match(/\/Count (\d+)/)?.[1] ?? 0);
  expect(pageCount(withoutFooter)).toBe(3);
  expect(pageCount(withShortFooter)).toBe(3);
});

it("generates separate readable statement and payment PDFs", async () => {
  const statement = await buildCustomerStatementPdf({ farm, customer, month: "2026-10", report, lines: statementLines(data, "c1", "2026-10") });
  const receipt = await buildPaymentReceiptPdf({ farm, customer, payment });
  expect(new TextDecoder().decode(statement.slice(0, 8))).toBe("%PDF-1.3");
  expect(new TextDecoder().decode(receipt.slice(0, 8))).toBe("%PDF-1.3");
  expect(statement.length).toBeGreaterThan(2000);
  expect(receipt.length).toBeGreaterThan(2000);
  expect(new TextDecoder().decode(statement)).toContain("/Subtype /Image");
  expect(new TextDecoder().decode(receipt)).toContain("/Subtype /Image");
  // Customer PDFs embed the shared Unicode fonts, so readable glyphs are encoded in the PDF stream.
  // The referral target remains plain text in each clickable link annotation.
  const statementText = new TextDecoder().decode(statement);
  const receiptText = new TextDecoder().decode(receipt);
  expect(statementText).toContain("/NotoSans");
  expect(receiptText).toContain("/NotoSans");
  expect(statementText).toContain("https://codingmoves.com/?utm_source=dairy-app");
  expect(receiptText).toContain("https://codingmoves.com/?utm_source=dairy-app");
  expect(statementText).toContain("mailto:contact@codingmoves.com");
  expect(receiptText).toContain("mailto:contact@codingmoves.com");
  expect(statementText).toContain("tel:+923710178815");
  expect(receiptText).toContain("tel:+923710178815");
});

it("builds a paginated company delivery statement with reconciled bills and branded PDF links", async () => {
  const deliveries = Array.from({ length: 80 }, (_, index) => ({
    id: `company-delivery-${index}`,
    customer_id: "c1",
    delivery_date: `2026-12-${String((index % 28) + 1).padStart(2, "0")}`,
    shift: index % 2 ? "evening" : "morning",
    litres: 12.5,
    rate: 182.75,
    amount: 0,
    company_fat_percent: 3.5,
    company_snf_percent: 8.5,
    company_lr: 29,
  }));
  const statement = normalizeCompanyStatement({
    deliveries: deliveries.map((row) => ({
      id: row.id, date: row.delivery_date, shift: row.shift, litres: row.litres,
      fat: row.company_fat_percent, snf: row.company_snf_percent, lr: row.company_lr,
      baseRate: 180, appliedRate: 182.75, gross: 2250, qualityAdjustment: 34.38, net: 2284.38,
    })),
    bills: [{ id: "bill-1", from: "2026-12-01", to: "2026-12-28", litres: 1000, net: 182750,
      paid: 182750, outstanding: 0, status: "paid", paymentDate: "2026-12-28", account: "Farm Galla",
      comparisonAdjustment: -0.4, comparisonReason: null }],
    totals: {
      litres: 1000, fat: 3.5, snf: 8.5, lr: 29, fatCoverageLitres: 1000, snfCoverageLitres: 1000,
      lrCoverageLitres: 1000, gross: 180000, qualityAdjustment: 2750.4, calculatedNet: 182750.4,
      billNet: 182750, paid: 182750, outstanding: 0, billAdjustment: -0.4,
      missingRateLitres: 0, missingBaseRateLitres: 0,
    },
  });
  const bytes = await buildCompanyDeliveryStatementPdf({
    farm, customer, from: "2026-12-01", to: "2026-12-31", statement,
  });
  const pdf = new TextDecoder().decode(bytes);
  const pageCount = Number(pdf.match(/\/Count (\d+)/)?.[1] ?? 0);

  expect(pdf.slice(0, 8)).toBe("%PDF-1.3");
  expect(pdf).toContain("/NotoSans");
  expect(pdf).toContain("/Subtype /Link");
  expect(pageCount).toBeGreaterThan(1);
  expect(statement.totals).toMatchObject({ litres: 1000, gross: 180000, qualityAdjustment: 2750.4, calculatedNet: 182750.4, billNet: 182750, paid: 182750, outstanding: 0 });
});

it("continues a long customer message on new pages above the shared footer", async () => {
  const longMessageFarm = { ...farm, whatsapp_footer: "Farm paigham. ".repeat(700) } as FarmSettings;
  const bytes = await buildCustomerStatementPdf({
    farm: longMessageFarm, customer, month: "2026-10", report, lines: [],
  });
  const pdfText = new TextDecoder().decode(bytes);
  const pageCount = Number(pdfText.match(/\/Count (\d+)/)?.[1] ?? 0);

  expect(pageCount).toBeGreaterThan(1);
  expect(pdfText).toContain("/Subtype /Link");
});

it("hands the receipt PDF to the phone's app chooser", async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  const canShare = vi.fn().mockReturnValue(true);
  vi.stubGlobal("navigator", { share, canShare });
  const bytes = new Uint8Array([37, 80, 68, 70]);

  expect(await shareCustomerPdf("receipt.pdf", bytes, "Saim Dairy Farm", "Wusooli receipt")).toBe("shared");
  const payload = share.mock.calls[0][0] as ShareData;
  expect(payload.title).toBe("Saim Dairy Farm");
  expect(payload.text).toBe("Wusooli receipt");
  expect(payload.files?.[0]).toMatchObject({ name: "receipt.pdf", type: "application/pdf" });
  expect(canShare).toHaveBeenCalledWith({ files: payload.files });
  expect(new Uint8Array(await payload.files![0].arrayBuffer())).toEqual(bytes);
});

it("keeps the PDF available for a second tap when native sharing loses activation", async () => {
  const share = vi.fn().mockRejectedValue(new DOMException("Activation expired", "NotAllowedError"));
  vi.stubGlobal("navigator", { share, canShare: () => true });

  expect(await shareCustomerPdf("receipt.pdf", new Uint8Array([37, 80, 68, 70]), "Receipt", "Wusooli"))
    .toBe("retry");
  expect(share).toHaveBeenCalledTimes(1);
});

it("does not download a receipt when the owner cancels the share sheet", async () => {
  const share = vi.fn().mockRejectedValue(new DOMException("Cancelled", "AbortError"));
  vi.stubGlobal("navigator", { share, canShare: () => true });

  expect(await shareCustomerPdf("receipt.pdf", new Uint8Array([37, 80, 68, 70]), "Receipt", "Wusooli"))
    .toBe("cancelled");
  expect(downloadBlob).not.toHaveBeenCalled();
});

it("downloads the PDF when this browser has no File constructor", async () => {
  const originalFile = File;
  const share = vi.fn();
  vi.stubGlobal("File", undefined);
  vi.stubGlobal("navigator", { share, canShare: vi.fn() });
  try {
    expect(await shareCustomerPdf("receipt.pdf", new Uint8Array([37, 80, 68, 70]), "Receipt", "Wusooli"))
      .toBe("downloaded");
    expect(share).not.toHaveBeenCalled();
    expect(downloadBlob).toHaveBeenCalledWith("receipt.pdf", expect.any(Blob));
  } finally {
    vi.stubGlobal("File", originalFile);
  }
});

it("downloads the PDF when the file-share capability check throws", async () => {
  const share = vi.fn();
  vi.stubGlobal("navigator", { share, canShare: vi.fn(() => { throw new DOMException("Blocked", "SecurityError"); }) });

  expect(await shareCustomerPdf("receipt.pdf", new Uint8Array([37, 80, 68, 70]), "Receipt", "Wusooli"))
    .toBe("downloaded");
  expect(share).not.toHaveBeenCalled();
  expect(downloadBlob).toHaveBeenCalledWith("receipt.pdf", expect.any(Blob));
});
