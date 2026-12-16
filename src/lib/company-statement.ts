import type { CompanyBill, CustomerRate, MilkDelivery, Payment } from "./farm-data";

export type CompanyStatementDelivery = MilkDelivery & {
  company_fat_percent?: number | null;
  company_snf_percent?: number | null;
  company_lr?: number | null;
};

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

const numeric = (value: number | string | null | undefined) => Number(value ?? 0);
const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const roundQuality = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
/** Reconcile only saved company deliveries and slips. The slip amount is authoritative. */
export function buildCompanyStatement(input: {
  customerId: string;
  from: string;
  to: string;
  deliveries: CompanyStatementDelivery[];
  rates: CustomerRate[];
  bills: CompanyBill[];
  payments: Payment[];
  accountNames?: ReadonlyMap<string, string>;
}): CompanyStatement {
  const rates = input.rates.filter((row) => row.customer_id === input.customerId)
    .slice().sort((a, b) => a.effective_from.localeCompare(b.effective_from));
  const deliveries = input.deliveries
    .filter((row) => row.customer_id === input.customerId && row.delivery_date >= input.from && row.delivery_date <= input.to)
    .slice().sort((a, b) => a.delivery_date.localeCompare(b.delivery_date)
      || ["morning", "noon", "evening"].indexOf(a.shift) - ["morning", "noon", "evening"].indexOf(b.shift)
      || a.id.localeCompare(b.id));

  let rateIndex = -1;
  const deliveryRows: CompanyStatementDeliveryRow[] = deliveries.map((delivery) => {
    while (rateIndex + 1 < rates.length && rates[rateIndex + 1].effective_from <= delivery.delivery_date) rateIndex += 1;
    const rate = rates[rateIndex];
    const baseRate = rate ? numeric(rate.rate) : null;
    const appliedRate = delivery.rate == null ? null : numeric(delivery.rate);
    const quality = {
      fat: delivery.company_fat_percent == null ? null : numeric(delivery.company_fat_percent),
      snf: delivery.company_snf_percent == null ? null : numeric(delivery.company_snf_percent),
      lr: delivery.company_lr == null ? null : numeric(delivery.company_lr),
    };
    const gross = baseRate == null ? null : roundMoney(numeric(delivery.litres) * baseRate);
    // The saved applied rate is the delivery's financial snapshot. Older rows
    // may lack the historical base chart, but that must not erase their value.
    const net = appliedRate == null ? null : roundMoney(numeric(delivery.litres) * appliedRate);
    return {
      id: delivery.id, date: delivery.delivery_date, shift: delivery.shift,
      litres: numeric(delivery.litres), ...quality, baseRate, appliedRate, gross, net,
      qualityAdjustment: gross == null || net == null ? null : roundMoney(net - gross),
    };
  });

  const customerBills = input.bills.filter((bill) => bill.customer_id === input.customerId);
  const bills = customerBills.filter((bill) => bill.to_date >= input.from && bill.to_date <= input.to)
    .slice().sort((a, b) => a.to_date.localeCompare(b.to_date) || a.id.localeCompare(b.id));
  const settlements = new Map(input.payments.filter((payment) => payment.customer_id === input.customerId
    && payment.company_bill_id && payment.kind === "payment" && payment.payment_date <= input.to)
    .map((payment) => [payment.company_bill_id!, payment]));
  const billRows: CompanyStatementBillRow[] = bills.map((bill) => {
    const settlement = settlements.get(bill.id);
    const net = roundMoney(numeric(bill.amount));
    const paid = settlement ? Math.min(net, roundMoney(numeric(settlement.amount))) : 0;
    const fullyCovered = bill.from_date >= input.from && bill.to_date <= input.to;
    const overlappingSlips = customerBills.some((other) => other.id !== bill.id
      && other.from_date <= bill.to_date && bill.from_date <= other.to_date);
    const matchedDeliveries = deliveryRows.filter((row) => row.date >= bill.from_date && row.date <= bill.to_date);
    const hasMissingAppliedRate = matchedDeliveries.some((row) => row.net == null);
    const matchedNet = fullyCovered && !overlappingSlips && !hasMissingAppliedRate
      ? matchedDeliveries.reduce((sum, row) => sum + numeric(row.net), 0) : null;
    return {
      id: bill.id, from: bill.from_date, to: bill.to_date, litres: numeric(bill.litres), net, paid,
      outstanding: roundMoney(Math.max(0, net - paid)),
      status: net === 0 ? "zero" : paid >= net ? "paid" : "unpaid",
      paymentDate: settlement?.payment_date ?? null,
      account: settlement?.account_id ? input.accountNames?.get(settlement.account_id) ?? null : null,
      comparisonAdjustment: matchedNet == null ? null : roundMoney(net - matchedNet),
      comparisonReason: overlappingSlips ? "overlapping_slips"
        : !fullyCovered ? "partial_range" : hasMissingAppliedRate ? "missing_rate_history" : null,
    };
  });

  const weighted = (key: "fat" | "snf" | "lr") => {
    const measured = deliveryRows.filter((row) => row[key] != null && row.litres > 0);
    const totalLitres = measured.reduce((sum, row) => sum + row.litres, 0);
    return {
      value: totalLitres ? roundQuality(measured.reduce((sum, row) => sum + row[key]! * row.litres, 0) / totalLitres) : null,
      litres: roundQuality(totalLitres),
    };
  };
  const fat = weighted("fat");
  const snf = weighted("snf");
  const lr = weighted("lr");
  return {
    deliveries: deliveryRows,
    bills: billRows,
    totals: {
      litres: roundQuality(deliveryRows.reduce((sum, row) => sum + row.litres, 0)),
      fat: fat.value, snf: snf.value, lr: lr.value,
      fatCoverageLitres: fat.litres, snfCoverageLitres: snf.litres, lrCoverageLitres: lr.litres,
      gross: roundMoney(deliveryRows.reduce((sum, row) => sum + numeric(row.gross), 0)),
      qualityAdjustment: roundMoney(deliveryRows.reduce((sum, row) => sum + numeric(row.qualityAdjustment), 0)),
      calculatedNet: roundMoney(deliveryRows.reduce((sum, row) => sum + numeric(row.net), 0)),
      billNet: roundMoney(billRows.reduce((sum, row) => sum + row.net, 0)),
      paid: roundMoney(billRows.reduce((sum, row) => sum + row.paid, 0)),
      outstanding: roundMoney(billRows.reduce((sum, row) => sum + row.outstanding, 0)),
      billAdjustment: roundMoney(billRows.reduce((sum, row) => sum + numeric(row.comparisonAdjustment), 0)),
      missingRateLitres: roundQuality(deliveryRows.filter((row) => row.appliedRate == null)
        .reduce((sum, row) => sum + row.litres, 0)),
      missingBaseRateLitres: roundQuality(deliveryRows.filter((row) => row.baseRate == null)
        .reduce((sum, row) => sum + row.litres, 0)),
    },
  };
}
