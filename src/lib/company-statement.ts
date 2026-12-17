export type CompanyStatementDeliveryRow = {
  id: string;
  date: string;
  shift: string;
  litres: number;
  fat: number | null;
  snf: number | null;
  lr: number | null;
  baseRate: number | null;
  appliedRate: number | null;
  gross: number | null;
  qualityAdjustment: number | null;
  net: number | null;
};

export type CompanyStatementBillRow = {
  id: string;
  from: string;
  to: string;
  litres: number;
  net: number;
  paid: number;
  outstanding: number;
  status: "paid" | "unpaid" | "zero";
  paymentDate: string | null;
  account: string | null;
  comparisonAdjustment: number | null;
  comparisonReason: "partial_range" | "overlapping_slips" | "missing_rate_history" | null;
};

export type CompanyStatement = {
  deliveries: CompanyStatementDeliveryRow[];
  bills: CompanyStatementBillRow[];
  totals: {
    litres: number;
    fat: number | null;
    snf: number | null;
    lr: number | null;
    fatCoverageLitres: number;
    snfCoverageLitres: number;
    lrCoverageLitres: number;
    gross: number;
    qualityAdjustment: number;
    calculatedNet: number;
    billNet: number;
    paid: number;
    outstanding: number;
    billAdjustment: number;
    missingRateLitres: number;
    missingBaseRateLitres: number;
  };
};

const numeric = (value: unknown, nullable = false): number | null => {
  if (nullable && (value === null || value === undefined)) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) throw new TypeError("COMPANY_STATEMENT_INVALID");
  return parsed;
};

/** Parse PostgreSQL's JSON result without doing financial arithmetic in the browser. */
export function normalizeCompanyStatement(value: unknown): CompanyStatement {
  if (!value || typeof value !== "object") throw new TypeError("COMPANY_STATEMENT_INVALID");
  const input = value as Record<string, unknown>;
  if (!Array.isArray(input.deliveries) || !Array.isArray(input.bills) || !input.totals || typeof input.totals !== "object") {
    throw new TypeError("COMPANY_STATEMENT_INVALID");
  }
  const totals = input.totals as Record<string, unknown>;
  const deliveries = input.deliveries.map((item): CompanyStatementDeliveryRow => {
    if (!item || typeof item !== "object") throw new TypeError("COMPANY_STATEMENT_INVALID");
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.date !== "string" || typeof row.shift !== "string") {
      throw new TypeError("COMPANY_STATEMENT_INVALID");
    }
    return {
      id: row.id, date: row.date, shift: row.shift,
      litres: numeric(row.litres)!, fat: numeric(row.fat, true), snf: numeric(row.snf, true), lr: numeric(row.lr, true),
      baseRate: numeric(row.baseRate, true), appliedRate: numeric(row.appliedRate, true),
      gross: numeric(row.gross, true), qualityAdjustment: numeric(row.qualityAdjustment, true), net: numeric(row.net, true),
    };
  });
  const bills = input.bills.map((item): CompanyStatementBillRow => {
    if (!item || typeof item !== "object") throw new TypeError("COMPANY_STATEMENT_INVALID");
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.from !== "string" || typeof row.to !== "string"
      || !["paid", "unpaid", "zero"].includes(String(row.status))) throw new TypeError("COMPANY_STATEMENT_INVALID");
    const comparisonReason = row.comparisonReason;
    if (comparisonReason !== null && !["partial_range", "overlapping_slips", "missing_rate_history"].includes(String(comparisonReason))) {
      throw new TypeError("COMPANY_STATEMENT_INVALID");
    }
    return {
      id: row.id, from: row.from, to: row.to,
      litres: numeric(row.litres)!, net: numeric(row.net)!, paid: numeric(row.paid)!, outstanding: numeric(row.outstanding)!,
      status: row.status as CompanyStatementBillRow["status"],
      paymentDate: typeof row.paymentDate === "string" ? row.paymentDate : null,
      account: typeof row.account === "string" ? row.account : null,
      comparisonAdjustment: numeric(row.comparisonAdjustment, true),
      comparisonReason: comparisonReason as CompanyStatementBillRow["comparisonReason"],
    };
  });
  return {
    deliveries, bills,
    totals: {
      litres: numeric(totals.litres)!, fat: numeric(totals.fat, true), snf: numeric(totals.snf, true), lr: numeric(totals.lr, true),
      fatCoverageLitres: numeric(totals.fatCoverageLitres)!, snfCoverageLitres: numeric(totals.snfCoverageLitres)!,
      lrCoverageLitres: numeric(totals.lrCoverageLitres)!, gross: numeric(totals.gross)!,
      qualityAdjustment: numeric(totals.qualityAdjustment)!, calculatedNet: numeric(totals.calculatedNet)!,
      billNet: numeric(totals.billNet)!, paid: numeric(totals.paid)!, outstanding: numeric(totals.outstanding)!,
      billAdjustment: numeric(totals.billAdjustment)!, missingRateLitres: numeric(totals.missingRateLitres)!,
      missingBaseRateLitres: numeric(totals.missingBaseRateLitres)!,
    },
  };
}
