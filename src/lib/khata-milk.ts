import { getSupabase } from "./supabase";
import type { Database } from "./database.types";

export type KhataMilkReceipt = {
  id: string;
  customer_id: string;
  delivery_id: string;
  sale_date: string;
  payment_date: string | null;
  method: string | null;
  litres: number;
  rate: number;
  bill: number;
  received: number;
  previous_outstanding: number;
  previous_advance: number;
  advance_adjusted: number;
  outstanding: number;
  advance_balance: number;
  status: "due" | "partial" | "paid" | "advance";
  updated_at: string;
};

export type PaymentReceiptSnapshot = {
  amount: number; before_balance: number; after_balance: number; payment_date: string; method: string;
};

export async function loadPaymentReceiptSnapshot(paymentId: string) {
  const { data, error } = await getSupabase().from("khata_payment_receipts")
    .select("amount,before_balance,after_balance,payment_date,method").eq("id", paymentId).maybeSingle();
  if (error) throw error;
  return data;
}

export const khataSaleStatus = {
  due: "Udhaar",
  partial: "Kuch raqam mili",
  paid: "Bill poora ada",
  advance: "Bill ada, advance baqi",
};

export async function loadKhataBalance(customerId: string) {
  const { data, error } = await getSupabase().from("customer_balances")
    .select("balance").eq("customer_id", customerId).single();
  if (error) throw error;
  return Number(data.balance);
}

export async function loadKhataMilkReceipts(customerId: string, month: string) {
  const [year, number] = month.split("-").map(Number);
  const next = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
  const { data, error } = await getSupabase().from("khata_milk_receipts")
    .select("details").eq("customer_id", customerId).gte("sale_date", month + "-01")
    .lt("sale_date", next + "-01").order("created_at", { ascending: false });
  if (error) throw error;
  return data.map((row) => row.details as unknown as KhataMilkReceipt);
}

export async function saveKhataMilkSale(input: {
  id: string; customer: string; date: string; shift: string; version: string | null;
  litres: number; rate: number; received: number; account: string | null;
  paymentDate: string | null; advance: number | null;
}) {
  const args = {
    p_id: input.id, p_customer: input.customer, p_date: input.date, p_shift: input.shift,
    p_version: input.version, p_litres: input.litres, p_rate: input.rate, p_received: input.received,
    p_account: input.account, p_payment_date: input.paymentDate, p_advance: input.advance,
  };
  // Generated RPC arguments omit nullable PostgreSQL inputs.
  const { data, error } = await getSupabase().rpc("save_khata_milk_sale", args as unknown as Database["public"]["Functions"]["save_khata_milk_sale"]["Args"]);
  if (error) throw error;
  return data as unknown as KhataMilkReceipt;
}

export function khataReceiptAmounts(receipt: KhataMilkReceipt) {
  const amounts: [string, number][] = [
    ["Purana baqi", receipt.previous_outstanding],
    ["Purana advance", receipt.previous_advance],
    ["Is sale ka bill", receipt.bill],
    ["Advance istemal hua", receipt.advance_adjusted],
    ["Mili hui raqam", receipt.received],
    ["Naya baqi", receipt.outstanding],
    ["Baqi advance", receipt.advance_balance],
  ];
  return amounts.filter(([, value]) => value !== 0);
}

export async function loadKhataCollections(date: string) {
  const { data, error } = await getSupabase().rpc("khata_collection_summary", { p_date: date });
  if (error) throw error;
  const [row] = data;
  return row;
}
