import { expect, it } from "vitest";
import {
  parseCompanyBill, parseCompanyRateChart, parseCustomerBalanceAdjustment, parseCustomerPayment, parseCustomerProfile, parseCustomerRate, parseNewCustomer,
} from "../../src/lib/customer-forms";

const today = "2026-10-14";
const form = (fields: Record<string, string>) => {
  const value = new FormData();
  for (const [key, entry] of Object.entries(fields)) value.set(key, entry);
  return value;
};

it("accepts a customer advance but rejects negative rates and milk quantities", () => {
  const base = { name: "  Ahmed  ", phone: "03001234567", openingDate: today,
    rate: "180", morning: "2.50", evening: "1", openingBalance: "-1250.50" };
  expect(parseNewCustomer(form(base), "regular", today)).toMatchObject({
    name: "Ahmed", phone: "+923001234567", openingBalance: -1250.5, rate: 180,
  });
  expect(() => parseNewCustomer(form({ ...base, morning: "-1" }), "regular", today)).toThrow(/Subah doodh/);
  expect(() => parseNewCustomer(form({ ...base, rate: "-180" }), "regular", today)).toThrow(/Doodh ka rate/);
  expect(() => parseNewCustomer(form({ ...base, openingBalance: "12.345" }), "regular", today)).toThrow(/Pichla baqaya/);
  expect(parseNewCustomer(form(base), "cash", today).openingBalance).toBe(0);
});

it("validates edits, payments and effective rates before writing", () => {
  expect(parseCustomerProfile(form({ name: "Ahmed", phone: "", morning: "", evening: "0", active: "on" }), "regular")).toEqual({
    name: "Ahmed", phone: "", morning: 0, noon: 0, evening: 0, active: true, freeReason: null,
  });
  expect(() => parseCustomerProfile(form({ name: "Ahmed", morning: "-0.01" }), "regular")).toThrow(/Subah doodh/);
  const payment = { date: today, amount: "500", method: "cash", account: "farm-account" };
  expect(parseCustomerPayment(form(payment), today).amount).toBe(500);
  expect(parseCustomerPayment(form({ ...payment, amount: "9999999999.99" }), today).amount).toBe(9_999_999_999.99);
  expect(() => parseCustomerPayment(form({ ...payment, amount: "-5" }), today)).toThrow(/Wusooli/);
  expect(() => parseCustomerPayment(form({ ...payment, amount: "0" }), today)).toThrow(/Wusooli/);
  expect(() => parseCustomerPayment(form({ ...payment, amount: "10000000000" }), today)).toThrow(/Wusooli/);
  expect(() => parseCustomerPayment(form({ ...payment, amount: "1.234" }), today)).toThrow(/Wusooli/);
  expect(() => parseCustomerPayment(form({ ...payment, amount: "1e2" }), today)).toThrow(/Wusooli/);
  expect(() => parseCustomerPayment(form({ ...payment, date: "2026-10-15" }), today)).toThrow(/aaj se aage/);
  expect(parseCustomerRate(form({ date: today, rate: "190" }), today, "2026-10-01")).toEqual({ date: today, rate: 190 });
  expect(() => parseCustomerRate(form({ date: "2026-09-30", rate: "190" }), today, "2026-10-01")).toThrow(/pehle/);
  expect(parseCustomerRate(form({ date: "2026-10-15", rate: "190" }), today, "2026-10-01")).toEqual({ date: "2026-10-15", rate: 190 });
  expect(() => parseCustomerRate(form({ date: "2027-10-15", rate: "190" }), today, "2026-10-01")).toThrow(/aik saal/);
});

it("requires a meaningful reason for free customers and keeps other types clean", () => {
  const base = { name: "Ghar", openingDate: today, rate: "150", freeReason: "owner" };
  expect(parseNewCustomer(form(base), "free", today).freeReason).toBe("owner");
  expect(parseNewCustomer(form(base), "regular", today).freeReason).toBeNull();
  expect(() => parseNewCustomer(form({ ...base, freeReason: "" }), "free", today)).toThrow(/wajah/);
  expect(() => parseNewCustomer(form({ ...base, freeReason: "invalid" }), "free", today)).toThrow(/wajah/);
  expect(parseCustomerProfile(form({ name: "Ghar", freeReason: "calves" }), "free").freeReason).toBe("calves");
});

it("rejects activity before the customer opening date", () => {
  const payment = { date: "2026-10-01", amount: "500", method: "cash", account: "farm-account" };
  expect(() => parseCustomerPayment(form(payment), today, "2026-10-02")).toThrow(/pehle/);
  const bill = { from: "2026-10-01", to: today, litres: "10", amount: "200" };
  expect(() => parseCompanyBill(form(bill), today, "2026-10-02")).toThrow(/pehle/);
});

it("checks company bill dates and signed input independently", () => {
  const base = { from: "2026-10-01", to: today, litres: "150.50", amount: "27000" };
  expect(parseCompanyBill(form(base), today)).toEqual({ from: "2026-10-01", to: today, litres: 150.5, amount: 27000 });
  expect(() => parseCompanyBill(form({ ...base, litres: "-1" }), today)).toThrow(/Slip litres/);
  expect(() => parseCompanyBill(form({ ...base, amount: "-1" }), today)).toThrow(/Company bill/);
  expect(() => parseCompanyBill(form({ ...base, from: "2026-10-15" }), today)).toThrow(/aaj se aage/);
  expect(() => parseCompanyBill(form({ ...base, to: "2026-09-30" }), today)).toThrow(/shuru se pehle/);
});

it("validates company base rates, quality ranges, decimal adjustments, and overlap", () => {
  const base = { date: today, rate: "180.50", bands: JSON.stringify([
    { metric: "fat_percent", min_value: "3.00", max_value: "4.00", adjustment_per_litre: "5.25" },
    { metric: "snf_percent", min_value: "8", max_value: "9", adjustment_per_litre: "-2.50" },
  ]) };
  expect(parseCompanyRateChart(form(base), today, "2026-10-01")).toMatchObject({
    rate: 180.5, bands: [{ metric: "fat_percent", adjustment_per_litre: 5.25 }, { metric: "snf_percent", adjustment_per_litre: -2.5 }],
  });
  expect(() => parseCompanyRateChart(form({ ...base, rate: "1000001" }), today, "2026-10-01")).toThrow(/1,000,000/);
  expect(() => parseCompanyRateChart(form({ ...base, bands: JSON.stringify([{ metric: "fat_percent", min_value: "4", max_value: "3", adjustment_per_litre: "1" }]) }), today, "2026-10-01")).toThrow(/had/);
  expect(() => parseCompanyRateChart(form({ ...base, bands: JSON.stringify([
    { metric: "fat_percent", min_value: "3", max_value: "4", adjustment_per_litre: "1" },
    { metric: "fat_percent", min_value: "3.5", max_value: "5", adjustment_per_litre: "2" },
  ]) }), today, "2026-10-01")).toThrow(/overlap/);
  expect(() => parseCompanyRateChart(form({ ...base, bands: JSON.stringify([{ metric: "lr", min_value: "0", max_value: "51", adjustment_per_litre: "1" }]) }), today, "2026-10-01")).toThrow(/had/);
  expect(() => parseCompanyRateChart(form({ ...base, bands: JSON.stringify([{ metric: "fat_percent", min_value: "3", max_value: "4", adjustment_per_litre: "-180.50" }]) }), today, "2026-10-01")).toThrow(/laagu rate/);
  expect(() => parseCompanyRateChart(form({ ...base, bands: JSON.stringify([{ metric: "fat_percent", min_value: "3", max_value: "4", adjustment_per_litre: "1.001" }]) }), today, "2026-10-01")).toThrow(/do decimal/);
  expect(() => parseCompanyRateChart(form({ ...base, bands: "not-json" }), today, "2026-10-01")).toThrow(/dobara/);
});

it("records old Khata dues and advances as separate signed balance changes", () => {
  const common = { date: "2026-10-10", amount: "1250.50", reason: "Purana cash hisaab" };
  expect(parseCustomerBalanceAdjustment(form({ ...common, direction: "due" }), today, "2026-10-01"))
    .toEqual({ date: common.date, balanceChange: 1250.5, reason: common.reason });
  expect(parseCustomerBalanceAdjustment(form({ ...common, direction: "advance" }), today, "2026-10-01"))
    .toEqual({ date: common.date, balanceChange: -1250.5, reason: common.reason });
  expect(() => parseCustomerBalanceAdjustment(form({ ...common, date: "2026-09-30", direction: "due" }), today, "2026-10-01")).toThrow(/pehle/);
  expect(() => parseCustomerBalanceAdjustment(form({ ...common, date: "2026-10-15", direction: "due" }), today, "2026-10-01")).toThrow(/aaj se aage/);
  expect(() => parseCustomerBalanceAdjustment(form({ ...common, amount: "0", direction: "due" }), today, "2026-10-01")).toThrow(/Purana Khata/);
  expect(() => parseCustomerBalanceAdjustment(form({ ...common, reason: "ab", direction: "due" }), today, "2026-10-01")).toThrow(/wajah/);
});
