import { expect, it } from "vitest";
import { companyRateQuote, type CompanyRateBand, type CustomerRate } from "@/lib/farm-data";

const customerId = "company-1";
const rates: CustomerRate[] = [
  { id: "rate-old", customer_id: customerId, rate: 170, effective_from: "2026-12-01" },
  { id: "rate-current", customer_id: customerId, rate: 180, effective_from: "2026-12-15" },
];
const bands: CompanyRateBand[] = [
  { id: "fat", rate_id: "rate-current", metric: "fat_percent", min_value: 3, max_value: 4, adjustment_per_litre: 5.25 },
  { id: "snf", rate_id: "rate-current", metric: "snf_percent", min_value: 8, max_value: 9, adjustment_per_litre: -2.5 },
];

it("uses the rate effective on the delivery date and adds matching quality adjustments", () => {
  const data = { rates, companyRateBands: bands };
  expect(companyRateQuote(data, customerId, "2026-12-14", { fat_percent: 3.5, snf_percent: 8.5, lr: null })).toBe(170);
  expect(companyRateQuote(data, customerId, "2026-12-15", { fat_percent: 3.5, snf_percent: 8.5, lr: null })).toBe(182.75);
});

it("treats regular band upper limits as exclusive and missing quality as base rate", () => {
  const data = { rates, companyRateBands: bands };
  expect(companyRateQuote(data, customerId, "2026-12-16", { fat_percent: 4, snf_percent: null, lr: null })).toBe(180);
  expect(companyRateQuote(data, customerId, "2026-12-16")).toBe(180);
});

it("includes the exact metric maximum in the final band", () => {
  expect(companyRateQuote({ rates, companyRateBands: [
    { id: "fat-cap", rate_id: "rate-current", metric: "fat_percent", min_value: 14, max_value: 15, adjustment_per_litre: 3 },
    { id: "snf-cap", rate_id: "rate-current", metric: "snf_percent", min_value: 19, max_value: 20, adjustment_per_litre: 2 },
    { id: "lr-cap", rate_id: "rate-current", metric: "lr", min_value: 49, max_value: 50, adjustment_per_litre: 1 },
  ] }, customerId, "2026-12-15", { fat_percent: 15, snf_percent: 20, lr: 50 })).toBe(186);
});

it("returns no quote when no effective schedule exists or adjustments make it invalid", () => {
  expect(companyRateQuote({ rates, companyRateBands: bands }, customerId, "2026-11-30")).toBe(0);
  expect(companyRateQuote({ rates: [{ ...rates[1], rate: 1 }], companyRateBands: [
    { ...bands[0], min_value: 0, max_value: 10, adjustment_per_litre: -2 },
    { ...bands[1], min_value: 0, max_value: 10, adjustment_per_litre: -3 },
  ] }, customerId, "2026-12-16", { fat_percent: 1, snf_percent: 1, lr: null })).toBe(0);
});
