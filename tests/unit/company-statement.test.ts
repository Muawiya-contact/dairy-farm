import { expect, it } from "vitest";
import { buildCompanyStatement } from "../../src/lib/company-statement";
import type { CompanyBill, CustomerRate, MilkDelivery, Payment } from "../../src/lib/farm-data";

const rates: CustomerRate[] = [
  { id: "rate-old", customer_id: "company-1", rate: 170, effective_from: "2026-11-01" },
  { id: "rate-current", customer_id: "company-1", rate: 180, effective_from: "2026-12-01" },
];
const deliveries = [
  { id: "d1", customer_id: "company-1", delivery_date: "2026-12-10", shift: "morning", litres: 10, rate: 182.75, amount: 0, company_fat_percent: 3.5, company_snf_percent: 8.5, company_lr: 29 },
  { id: "d2", customer_id: "company-1", delivery_date: "2026-12-11", shift: "evening", litres: 5.5, rate: 180, amount: 0, company_fat_percent: null, company_snf_percent: 8.5, company_lr: 29 },
  { id: "old", customer_id: "company-1", delivery_date: "2026-11-30", shift: "morning", litres: 3, rate: 170, amount: 0, company_fat_percent: 3, company_snf_percent: 8, company_lr: 28 },
  { id: "other", customer_id: "company-2", delivery_date: "2026-12-10", shift: "morning", litres: 20, rate: 180, amount: 0 },
] as unknown as MilkDelivery[];
const bills: CompanyBill[] = [
  { id: "bill-full", customer_id: "company-1", from_date: "2026-12-10", to_date: "2026-12-11", litres: 15.5, amount: 2000 },
  { id: "bill-partial", customer_id: "company-1", from_date: "2026-12-01", to_date: "2026-12-12", litres: 40, amount: 5000 },
  { id: "bill-outside", customer_id: "company-1", from_date: "2026-11-01", to_date: "2026-11-30", litres: 3, amount: 510 },
];
const payments = [
  { id: "p-late", customer_id: "company-1", company_bill_id: "bill-full", payment_date: "2026-12-20", amount: 2000, kind: "payment", account_id: "cash" },
  { id: "p-other", customer_id: "company-2", company_bill_id: "bill-full", payment_date: "2026-12-10", amount: 2000, kind: "payment", account_id: "cash" },
] as unknown as Payment[];

it("returns a clean zero-value statement when the selected dates contain no company activity", () => {
  const statement = buildCompanyStatement({
    customerId: "company-1", from: "2027-01-01", to: "2027-01-31",
    deliveries, rates, bills, payments,
  });
  expect(statement.deliveries).toEqual([]);
  expect(statement.bills).toEqual([]);
  expect(statement.totals).toMatchObject({ litres: 0, calculatedNet: 0, billNet: 0, paid: 0, outstanding: 0 });
});

it("reconciles saved rates, weighted quality, company slips, and payment state within the selected dates", () => {
  const statement = buildCompanyStatement({
    customerId: "company-1", from: "2026-12-10", to: "2026-12-15", deliveries, rates, bills: [bills[0]], payments,
  });

  expect(statement.deliveries).toHaveLength(2);
  expect(statement.deliveries[0]).toMatchObject({ baseRate: 180, appliedRate: 182.75, gross: 1800, qualityAdjustment: 27.5, net: 1827.5 });
  expect(statement.totals).toMatchObject({
    litres: 15.5, fat: 3.5, snf: 8.5, lr: 29,
    gross: 2790, qualityAdjustment: 27.5, calculatedNet: 2817.5,
    fatCoverageLitres: 10, snfCoverageLitres: 15.5, lrCoverageLitres: 15.5,
    billNet: 2000, paid: 0, outstanding: 2000, billAdjustment: -817.5, missingRateLitres: 0,
  });
  expect(statement.bills[0]).toMatchObject({ status: "unpaid", paid: 0, outstanding: 2000, comparisonAdjustment: -817.5 });
});

it("keeps a saved applied value when the historical base chart is unavailable", () => {
  const statement = buildCompanyStatement({
    customerId: "company-1", from: "2026-12-10", to: "2026-12-10",
    deliveries: [{ ...deliveries[0], company_fat_percent: null, company_snf_percent: null, company_lr: null }],
    rates: [], bills: [{ ...bills[0], to_date: "2026-12-10" }], payments: [{ ...payments[0], payment_date: "2026-12-09" }],
  });

  expect(statement.totals).toMatchObject({
    litres: 10, fat: null, snf: null, lr: null, missingRateLitres: 0,
    missingBaseRateLitres: 10, calculatedNet: 1827.5, gross: 0,
  });
  expect(statement.bills[0]).toMatchObject({ status: "paid", paid: 2000, outstanding: 0 });
});

it("does not compare slips when an included delivery has no saved applied rate", () => {
  const statement = buildCompanyStatement({
    customerId: "company-1", from: "2026-12-10", to: "2026-12-11",
    deliveries: [{ ...deliveries[0], rate: null }], rates,
    bills: [bills[0]], payments: [],
  });
  expect(statement.bills[0]).toMatchObject({ comparisonAdjustment: null, comparisonReason: "missing_rate_history" });
  expect(statement.totals).toMatchObject({ missingRateLitres: 10, calculatedNet: 0 });
});

it("does not compare partial or overlapping company slips against the same delivery value", () => {
  const partial = buildCompanyStatement({
    customerId: "company-1", from: "2026-12-10", to: "2026-12-15", deliveries, rates,
    bills: [{ ...bills[0], from_date: "2026-12-01", to_date: "2026-12-12" }], payments: [],
  });
  expect(partial.bills[0]).toMatchObject({ comparisonAdjustment: null, comparisonReason: "partial_range" });

  const overlapping = buildCompanyStatement({
    customerId: "company-1", from: "2026-12-10", to: "2026-12-15", deliveries, rates,
    bills: [
      { ...bills[0], id: "bill-a", from_date: "2026-12-10", to_date: "2026-12-11" },
      { ...bills[0], id: "bill-b", from_date: "2026-12-11", to_date: "2026-12-12" },
    ], payments: [],
  });
  expect(overlapping.bills.map((bill) => bill.comparisonReason)).toEqual(["overlapping_slips", "overlapping_slips"]);
  expect(overlapping.totals.billAdjustment).toBe(0);
});

it("detects an overlapping slip even when the other slip is outside the selected range", () => {
  const statement = buildCompanyStatement({
    customerId: "company-1", from: "2026-12-10", to: "2026-12-11", deliveries, rates,
    bills: [bills[0], { ...bills[2], from_date: "2026-12-11", to_date: "2026-12-20" }], payments: [],
  });
  expect(statement.bills).toHaveLength(1);
  expect(statement.bills[0]).toMatchObject({ comparisonAdjustment: null, comparisonReason: "overlapping_slips" });
});

it("marks slip reconciliation unavailable when an included delivery has no rate snapshot", () => {
  const statement = buildCompanyStatement({
    customerId: "company-1", from: "2026-12-10", to: "2026-12-11",
    deliveries: [{ ...deliveries[0], rate: null }], rates,
    bills: [bills[0]], payments: [],
  });
  expect(statement.bills[0]).toMatchObject({ comparisonAdjustment: null, comparisonReason: "missing_rate_history" });
  expect(statement.totals).toMatchObject({ missingRateLitres: 10, calculatedNet: 0 });
});
