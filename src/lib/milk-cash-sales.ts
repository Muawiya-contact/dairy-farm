import { getSupabase } from "./supabase";
import type { MilkShiftName } from "./milk-shifts";

export type CashSale = {
  id: string; sale_no: number | null; sale_date: string; shift: MilkShiftName;
  litres: number; rate: number; calculated_amount: number; final_amount: number;
  amount_adjusted: boolean; account_id: string | null; account_name: string;
  note: string | null; voided_at: string | null; void_reason: string | null;
  version: number; source: "direct" | "legacy"; created_at: string;
};
export type CashSaleInput = {
  requestId: string; date: string; shift: MilkShiftName; litres: number;
  rate: number; finalAmount: number; accountId: string; note: string | null;
};
type RpcClient = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  // The new RPC contract becomes available after the feature migration.
  const client = getSupabase() as unknown as RpcClient;
  const { data, error } = await client.rpc(name, args);
  if (error) throw error;
  return data as T;
}
export const cashSaleKey = ["milk-cash-sales"] as const;
export function recordCashSale(input: CashSaleInput) {
  return rpc<CashSale>("record_milk_cash_sale", {
    p_request_id: input.requestId, p_date: input.date, p_shift: input.shift,
    p_litres: input.litres, p_rate: input.rate, p_final_amount: input.finalAmount,
    p_account_id: input.accountId, p_note: input.note,
  });
}
export function voidCashSale(id: string, version: number, reason: string) {
  return rpc<CashSale>("void_milk_cash_sale", { p_id: id, p_expected_version: version, p_reason: reason });
}
export function cashSalesPage(from: string, to: string, shift: MilkShiftName | null = null,
  account: string | null = null, includeVoided = true, limit = 50, offset = 0) {
  return rpc<{ rows: CashSale[]; total_count: number }>("milk_cash_sales_page", {
    p_from: from, p_to: to, p_shift: shift, p_account_id: account,
    p_include_voided: includeVoided, p_limit: limit, p_offset: offset,
  });
}
export type CashSaleSummary = {
  litres: number; amount: number; average_rate: number; adjusted_count: number;
  adjustment: number; voided_count: number; voided_amount: number;
  accounts: { account_id: string; account_name: string; amount: number }[];
};
export function cashSaleSummary(from: string, to: string) {
  return rpc<CashSaleSummary>("milk_cash_sale_summary", { p_from: from, p_to: to });
}
export function saleNumber(number: number | null) {
  return number == null ? "Purana" : `CS-${String(number).padStart(4, "0")}`;
}
export function decimalUnits(value: string): number | null {
  const clean = value.trim().replaceAll(",", "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) return null;
  const [whole, fraction = ""] = clean.split(".");
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(result) ? result : null;
}
export function calculatedPaisa(litresHundredths: number, ratePaisa: number) {
  return Math.round(litresHundredths * ratePaisa / 100);
}
export function formatPaisa(value: number) {
  return new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 100);
}
