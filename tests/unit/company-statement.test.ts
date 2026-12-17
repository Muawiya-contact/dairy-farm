import { expect, it } from "vitest";
import { normalizeCompanyStatement } from "../../src/lib/company-statement";

it("normalizes PostgreSQL numeric JSON values without doing statement arithmetic in TypeScript", () => {
  const statement = normalizeCompanyStatement({
    deliveries: [{
      id: "d1", date: "2026-12-10", shift: "morning", litres: "10.00", fat: "3.50", snf: null, lr: "29.00",
      baseRate: "180.00", appliedRate: "182.75", gross: "1800.00", qualityAdjustment: "27.50", net: "1827.50",
    }],
    bills: [{
      id: "b1", from: "2026-12-10", to: "2026-12-10", litres: "10", net: "1827.50", paid: "0",
      outstanding: "1827.50", status: "unpaid", paymentDate: null, account: null,
      comparisonAdjustment: "0", comparisonReason: null,
    }],
    totals: {
      litres: "10", fat: "3.50", snf: null, lr: "29", fatCoverageLitres: "10", snfCoverageLitres: "0",
      lrCoverageLitres: "10", gross: "1800", qualityAdjustment: "27.5", calculatedNet: "1827.5",
      billNet: "1827.5", paid: "0", outstanding: "1827.5", billAdjustment: "0",
      missingRateLitres: "0", missingBaseRateLitres: "0",
    },
  });
  expect(statement.deliveries[0]).toMatchObject({ litres: 10, fat: 3.5, snf: null, net: 1827.5 });
  expect(statement.bills[0]).toMatchObject({ net: 1827.5, outstanding: 1827.5, status: "unpaid" });
  expect(statement.totals).toMatchObject({ gross: 1800, qualityAdjustment: 27.5, calculatedNet: 1827.5 });
});

it("rejects malformed or non-finite RPC values instead of printing misleading money", () => {
  expect(() => normalizeCompanyStatement(null)).toThrow("COMPANY_STATEMENT_INVALID");
  expect(() => normalizeCompanyStatement({ deliveries: [], bills: [], totals: { gross: "NaN" } }))
    .toThrow("COMPANY_STATEMENT_INVALID");
});
