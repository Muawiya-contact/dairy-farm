"use client";

import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "./supabase";
import { getSettings, type LoadedFarmSettings } from "./settings";
import { formatDay, todayPK } from "./dates";
import { addDays } from "./dates";
import { rs } from "./format";
import { loadMastitisRepeatAlerts } from "./mastitis";
import type { CustomerBalanceAdjustment, CustomerKind, CustomerPayment, CustomerProfile, FreeReason, NewCustomer } from "./customer-forms";
import type { Database } from "./database.types";
import type { MilkShiftConfig, MilkShiftName } from "./milk-shifts";
import type { MilkDispositionInput } from "./milk-entry";
import type { MilkQuality } from "./milk-quality";
import { normalizeCompanyStatement, type CompanyStatement } from "./company-statement";

export type Animal = {
  id: string; tag: string; name: string | null; species: "cow" | "buffalo";
  breed: string | null; sex: "female" | "male"; category: "cow" | "heifer" | "calf" | "bull";
  birth_date: string | null; arrival_date: string | null; estimated_age_months_at_arrival: number | null;
  mother_id: string | null; purchase_date: string | null;
  purchase_price: number | null; seller_name: string | null; purchase_location: string | null; photo_path: string | null;
  source: "born" | "purchased" | "gift" | "transfer" | "other"; sire: string | null;
  milking_status: "milking" | "dry" | "none";
  life_status: "active" | "sold" | "dead" | "removed"; exit_date: string | null;
  exit_reason: string | null; sale_price: number | null; notes: string | null;
  updated_at: string;
};
export type AnimalStatus = { id: string; breeding_status: string; service_date: string | null; calving_due: string | null };
type HealthEventDetailValues = Omit<Database["public"]["Tables"]["health_event_details"]["Row"], "health_event_id">;
export type MilkWithdrawalPeriod = {
  id: string; health_event_id: string; animal_id: string; starts_on: string; until_date: string;
  voided_at: string | null; void_reason: string | null; created_by: string | null; created_at: string;
  updated_by: string | null; updated_at: string; version: number;
};
export type HealthEvent = Database["public"]["Tables"]["health_events"]["Row"] & Partial<HealthEventDetailValues> & {
  is_mastitis_case?: boolean;
  milk_withdrawal?: MilkWithdrawalPeriod;
};
type HealthEventDetails = Database["public"]["Tables"]["health_event_details"]["Row"];
export type HealthEventAttachment = Database["public"]["Tables"]["health_event_attachments"]["Row"];
export type Insemination = Database["public"]["Tables"]["inseminations"]["Row"];
export type Calving = Database["public"]["Tables"]["calvings"]["Row"];
export type CalvingOffspring = Database["public"]["Tables"]["calving_offspring"]["Row"];
export type AnimalMilk = { id: string; shift_id: string; animal_id: string; litres: number };
export type AnimalCareTask = Database["public"]["Tables"]["animal_care_tasks"]["Row"];
export type AnimalWeightRecord = Database["public"]["Tables"]["animal_weight_records"]["Row"];
export type AnimalFeedEntry = Database["public"]["Tables"]["animal_feed_entries"]["Row"];
export type AnimalFeedRecord = AnimalFeedEntry & {
  item_name: string;
  category_name: string;
  item_base_unit: string;
  superseded_by: string | null;
};
export type AnimalIncomeEntry = Database["public"]["Tables"]["other_income"]["Row"];
export type Customer = { id: string; name: string; phone: string | null; kind: CustomerKind; free_reason: FreeReason | null; default_morning: number; default_noon: number; default_evening: number; opening_balance: number; opening_date: string; active: boolean; is_local: boolean; sort_order: number };
export type CustomerRate = { id: string; customer_id: string; rate: number; effective_from: string };
export type CompanyRateBand = { id: string; rate_id: string; metric: "fat_percent" | "snf_percent" | "lr"; min_value: number; max_value: number; adjustment_per_litre: number };
export type MilkShift = { id: string; milk_date: string; shift: MilkShiftName; total_litres: number; mode: "total" | "per_animal"; notes: string | null; created_at?: string; updated_at: string } & MilkQuality;
export type MilkDelivery = { id: string; delivery_date: string; shift: MilkShiftName; customer_id: string; litres: number; rate: number | null; amount: number; amount_override?: number | null; receipt_account_id?: string | null; company_fat_percent?: number | null; company_snf_percent?: number | null; company_lr?: number | null; created_at?: string };
export type MilkDisposition = MilkDispositionInput & { id: string; milk_date: string; shift_id: string | null; created_by: string | null; created_at: string; updated_at: string };
export type MilkShiftDistribution = {
  milk_shift: MilkShiftName; opening_litres: number; produced_litres: number; available_litres: number; khata_litres: number; cash_litres: number;
  free_litres: number; farm_use_litres: number; wasted_litres: number; allocated_litres: number;
  remaining_litres: number; khata_amount: number; cash_sale_amount: number; cash_received: number;
};
export type MilkDayDistribution = {
  report_date: string; opening_litres: number; produced_litres: number; available_litres: number;
  khata_litres: number; cash_litres: number; free_litres: number; farm_use_litres: number;
  wasted_litres: number; allocated_litres: number; remaining_litres: number;
  khata_amount: number; cash_sale_amount: number; cash_received: number; shifts: MilkShiftDistribution[];
};
export type Payment = { id: string; customer_id: string; payment_date: string; amount: number; kind: string; method: string | null; account_id: string | null; delivery_id: string | null; company_bill_id?: string | null; note: string | null; revision: number; created_at?: string };
export type ExpenseCategory = { id: string; name: string; is_farm_cost: boolean; is_salary: boolean; active: boolean; sort_order: number };
export type Expense = { id: string; expense_date: string; category_id: string; amount: number; account_id: string; note: string | null; received_by: string | null; salary_period_id: string | null; revision: number };
export type Account = { id: string; name: string; kind: string; is_farm_cash: boolean; active: boolean; opening_date: string };
export type CompanyBill = { id: string; customer_id: string; from_date: string; to_date: string; litres: number; amount: number; created_at?: string };
export type OtherIncome = { id: string; income_date: string; amount: number; kind: string; note: string | null; animal_id: string | null };
export type CustomerReport = { customer_id: string; name: string; kind: string; litres: number; amount: number; previous_balance: number; paid: number; discount: number; refund: number; balance_adjustment: number; balance: number };
export type CustomerClosure = { id: string; closed_date: string; settlement_kind: "payment" | "discount" | "refund" | "zero"; amount: number; reason: string; payment_id: string | null; reopened_at: string | null };
export type CustomerBalance = { customer_id: string; balance: number };
export type HerdAlert = {
  alert_kind: string; severity: "overdue" | "today" | "soon" | "upcoming"; due_date: string;
  animal_id: string; tag: string; message: string; days_left: number; alert_id?: string;
  same_quarter?: boolean; repeated_quarters?: string[]; latest_case_id?: string;
};
export type Pnl = { milk_income: number; other_income: number; total_income: number; farm_expenses: number; personal_expenses: number; profit: number };

export type FarmData = {
  today: string; settings: LoadedFarmSettings; animals: Animal[]; animalStatus: AnimalStatus[];
  health: HealthEvent[]; healthAttachments: HealthEventAttachment[];
  milkWithdrawals: MilkWithdrawalPeriod[];
  inseminations: Insemination[]; calvings: Calving[]; calvingOffspring: CalvingOffspring[]; animalMilk: AnimalMilk[];
  animalCareTasks: AnimalCareTask[]; animalWeights: AnimalWeightRecord[];
  animalFeed: AnimalFeedRecord[]; animalIncome: AnimalIncomeEntry[];
  customers: Customer[]; rates: CustomerRate[]; companyRateBands: CompanyRateBand[]; shifts: MilkShift[]; deliveries: MilkDelivery[]; dispositions: MilkDisposition[]; milkShiftConfig: MilkShiftConfig[];
  payments: Payment[]; categories: ExpenseCategory[]; expenses: Expense[]; accounts: Account[];
  companyBills: CompanyBill[]; otherIncome: OtherIncome[]; reports: CustomerReport[];
  balances: CustomerBalance[]; alerts: HerdAlert[]; monthlyPnl: { month: string; data: Pnl }[];
};

export const money = (value: number | null | undefined) => rs(Number(value) || 0);
export const amount = (value: number | string | null | undefined) => Number(value) || 0;
export const farmToday = todayPK;
export const shortDate = (iso: string) => formatDay(iso).replace(/ \d{4}$/, "");
export const longDate = formatDay;

type Table = keyof Database["public"]["Tables"];
type View = keyof Database["public"]["Views"];
type Report = "customer_month_report" | "herd_alerts" | "pnl_month";

type RowFilter = { column: string; op: "eq" | "gte" | "lt" | "in" | "is"; value: string };

export async function allRows<T>(table: Table, key = "id", filters: RowFilter[] = []): Promise<T[]> {
  const result: T[] = [];
  for (let from = 0; ; from += 1000) {
    let query = getSupabase().from(table).select("*");
    for (const filter of filters) query = query.filter(filter.column, filter.op, filter.value);
    const { data, error } = await query.order(key).range(from, from + 999);
    if (error) throw error;
    result.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return result;
  }
}

/** Keep PostgREST URLs bounded when a long animal history has many related IDs. */
async function rowsForIds<T>(table: Table, column: string, ids: string[], key = "id"): Promise<T[]> {
  const unique = [...new Set(ids)];
  const chunks: Promise<T[]>[] = [];
  for (let from = 0; from < unique.length; from += 100) {
    chunks.push(allRows<T>(table, key, [{ column, op: "in", value: `(${unique.slice(from, from + 100).join(",")})` }]));
  }
  return (await Promise.all(chunks)).flat();
}

async function allViewRows<T>(view: View, key: string, filters: RowFilter[] = []): Promise<T[]> {
  const result: T[] = [];
  for (let from = 0; ; from += 1000) {
    let query = getSupabase().from(view).select("*");
    for (const filter of filters) query = query.filter(filter.column, filter.op, filter.value);
    const { data, error } = await query.order(key).range(from, from + 999);
    if (error) throw error;
    result.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return result;
  }
}

async function report<T>(name: Report, args: Record<string, string>): Promise<T[]> {
  const { data, error } = await getSupabase().rpc(name, args as { p_month: string; p_today: string });
  if (error) throw error;
  return (data ?? []) as T[];
}

export async function milkShiftHistory(signal?: AbortSignal): Promise<MilkShiftConfig[]> {
  let query = getSupabase().rpc("milk_shift_history");
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

const breedingAlertKinds = new Set(["ultrasound", "checkup", "dry_off", "calving"]);

/** Keep the existing herd and health reminders while resolving breeding dates through per-record overrides. */
export async function loadHerdAlerts(date: string): Promise<HerdAlert[]> {
  const supabase = getSupabase();
  const [existing, breeding, care] = await Promise.all([
    supabase.rpc("herd_alerts", { p_today: date }),
    supabase.rpc("animal_breeding_alerts", { p_today: date }),
    supabase.rpc("animal_care_alerts", { p_today: date }),
  ]);
  if (existing.error) throw existing.error;
  if (breeding.error) throw breeding.error;
  if (care.error) throw care.error;
  const canSeeMastitis = await canManageVeterinaryDetails();
  const mastitis = canSeeMastitis ? await loadMastitisRepeatAlerts(date) : [];
  return [
    ...((existing.data ?? []).filter((alert) => !breedingAlertKinds.has(alert.alert_kind)) as HerdAlert[]),
    ...((breeding.data ?? []) as HerdAlert[]),
    ...((care.data ?? []) as HerdAlert[]),
    ...mastitis.map((alert): HerdAlert => ({
      alert_id: alert.alert_id,
      alert_kind: "mastitis_repeat",
      severity: "today",
      due_date: alert.latest_date,
      animal_id: alert.animal_id,
      tag: alert.tag,
      message: alert.same_quarter && alert.repeated_quarters.length
        ? `${alert.repeated_quarters.join(", ")} dono baar · Vet se mashwara karein.`
        : "Pichlay dinon mein dobara case darj hua · Vet se mashwara karein.",
      days_left: 0,
      same_quarter: alert.same_quarter,
      repeated_quarters: alert.repeated_quarters,
      latest_case_id: alert.latest_case_id,
    })),
  ];
}

export type FarmScope = "dashboard" | "animals" | "milk" | "customers" | "expenses" | "breeding";
const only = <T>(needed: boolean, load: () => Promise<T[]>) => needed ? load() : Promise.resolve([] as T[]);
const eq = (column: string, value: string): RowFilter[] => [{ column, op: "eq", value }];
const since = (column: string, from: string): RowFilter[] => [{ column, op: "gte", value: from }];
const monthRows = (column: string, month: string): RowFilter[] => [
  { column, op: "gte", value: `${month}-01` },
  { column, op: "lt", value: addDays(`${month}-01`, 32).slice(0, 7) + "-01" },
];

export async function loadFarmData(scope: FarmScope, id = "", date = farmToday()): Promise<FarmData> {
  const today = farmToday();
  const month = today.slice(0, 7);
  const detail = scope === "animals" && !!id;
  const customerDetail = scope === "customers" && !!id;
  const monthStart = `${month}-01`;
  const months = scope === "dashboard" ? Array.from({ length: Number(today.slice(5, 7)) }, (_, i) => `${today.slice(0, 4)}-${String(i + 1).padStart(2, "0")}-01`) : scope === "expenses" ? [monthStart] : [];
  const [settings, animals, animalStatus, health, inseminations, calvings, customers, rates, shifts, deliveries, dispositions, milkShiftConfig,
    payments, categories, expenses, accounts, companyBills, otherIncome, reports, balances, alerts, pnl] = await Promise.all([
    getSettings(),
    only(["dashboard", "animals", "milk", "breeding"].includes(scope), () => allRows<Animal>("animals")),
    only(scope === "dashboard" || scope === "animals", () => allViewRows<AnimalStatus>("animal_status", "id")),
    only(detail || scope === "expenses", () => allRows<HealthEvent>("health_events", "id", detail ? eq("animal_id", id) : monthRows("event_date", month))),
    only(detail || scope === "breeding", () => allRows<Insemination>("inseminations", "id", detail ? eq("animal_id", id) : [])),
    only(detail || scope === "breeding", () => allRows<Calving>("calvings", "id", detail ? eq("animal_id", id) : [])),
    only(scope === "milk" || scope === "customers" || scope === "dashboard", () => allRows<Customer>("customers")),
    only(scope === "milk" || customerDetail, () => allRows<CustomerRate>("customer_rates", "id", customerDetail ? eq("customer_id", id) : [])),
    only(scope === "dashboard" || scope === "milk" || detail, () => allRows<MilkShift>("milk_shifts", "id",
      detail ? [
        { column: "milk_date", op: "gte", value: addDays(today, -6) },
        { column: "milk_date", op: "lt", value: addDays(today, 1) },
      ] : scope === "dashboard" ? since("milk_date", addDays(today, -1)) : eq("milk_date", date))),
    only(scope === "dashboard" || scope === "milk" || customerDetail, () => allRows<MilkDelivery>("milk_deliveries", "id",
      scope === "dashboard" ? monthRows("delivery_date", month) : scope === "milk" ? eq("delivery_date", date) : eq("customer_id", id))),
    only(scope === "milk", () => allRows<MilkDisposition>("milk_dispositions", "id", eq("milk_date", date))),
    only(["dashboard", "milk", "customers"].includes(scope), milkShiftHistory),
    only(customerDetail || scope === "milk" || scope === "dashboard", () => allRows<Payment>("payments", "id",
      scope === "milk" ? eq("payment_date", date) : scope === "dashboard" ? monthRows("payment_date", month) : eq("customer_id", id))),
    only(["dashboard", "animals", "expenses"].includes(scope), () => allRows<ExpenseCategory>("expense_categories")),
    only(scope === "dashboard" || scope === "expenses", () => allRows<Expense>("expenses", "id", monthRows("expense_date", month))),
    only(["animals", "customers", "expenses", "milk", "dashboard"].includes(scope), () => allRows<Account>("accounts")),
    only(scope === "dashboard" || customerDetail, () => allRows<CompanyBill>("company_bills", "to_date",
      customerDetail ? eq("customer_id", id) : monthRows("to_date", month))),
    only(scope === "dashboard", () => allRows<OtherIncome>("other_income", "id", monthRows("income_date", month))),
    only(scope === "customers", () => report<CustomerReport>("customer_month_report", { p_month: today })),
    only(scope === "customers", () => allViewRows<CustomerBalance>("customer_balances", "customer_id")),
    only(scope === "dashboard" || detail, () => loadHerdAlerts(today)),
    Promise.all(months.map(async (item) => ({ month: item, data: (await report<Pnl>("pnl_month", { p_month: item }))[0] }))),
  ]);
  const [animalMilk, calvingOffspring, animalCareTasks, animalWeights, animalFeedEntries, animalIncome, healthAttachments, healthDetails, milkWithdrawals] = await Promise.all([
    only(detail || scope === "milk", () => allRows<AnimalMilk>("animal_milk", "id",
      detail ? eq("animal_id", id) : shifts.length ? [{ column: "shift_id", op: "in", value: `(${shifts.map((s) => s.id).join(",")})` }] : eq("shift_id", "00000000-0000-0000-0000-000000000000"))),
    only(detail, async () => {
      const related = await allRows<CalvingOffspring>("calving_offspring", "id", eq("animal_id", id));
      if (!calvings.length) return related;
      const children = await rowsForIds<CalvingOffspring>("calving_offspring", "calving_id", calvings.map((c) => c.id));
      return [...new Map([...related, ...children].map((child) => [child.id, child])).values()];
    }),
    only(detail, () => allRows<AnimalCareTask>("animal_care_tasks", "due_date", eq("animal_id", id))),
    only(detail, () => allRows<AnimalWeightRecord>("animal_weight_records", "weight_date", eq("animal_id", id))),
    only(detail, () => allRows<AnimalFeedEntry>("animal_feed_entries", "feed_date", eq("animal_id", id))),
    only(detail, () => allRows<AnimalIncomeEntry>("other_income", "income_date", eq("animal_id", id))),
    only(detail && health.length > 0, () => rowsForIds<HealthEventAttachment>("health_event_attachments", "health_event_id", health.map((event) => event.id))),
    only(detail && health.length > 0, () => rowsForIds<HealthEventDetails>("health_event_details", "health_event_id", health.map((event) => event.id), "health_event_id")),
    only(scope === "milk" || (detail && health.length > 0), () => scope === "milk"
      ? allRows<MilkWithdrawalPeriod>("milk_withdrawal_periods", "id", [
        { column: "starts_on", op: "lt", value: addDays(date, 1) },
        { column: "until_date", op: "gte", value: date },
        { column: "voided_at", op: "is", value: "null" },
      ])
      : rowsForIds<MilkWithdrawalPeriod>("milk_withdrawal_periods", "health_event_id", health.map((event) => event.id), "health_event_id")),
  ]);
  const detailsByEvent = new Map(healthDetails.map(({ health_event_id, ...details }) => [health_event_id, details]));
  const withdrawalsByEvent = new Map(milkWithdrawals.map((period) => [period.health_event_id, period]));
  const detailedHealth: HealthEvent[] = health.map((event) => ({ ...event, ...detailsByEvent.get(event.id), milk_withdrawal: withdrawalsByEvent.get(event.id) }));
  const feedItems = animalFeedEntries.length
    ? await rowsForIds<Database["public"]["Views"]["inventory_items"]["Row"]>("inventory_items" as Table, "id", animalFeedEntries.map((entry) => entry.inventory_item_id))
    : [];
  const feedCategories = feedItems.length
    ? await rowsForIds<Database["public"]["Views"]["inventory_categories"]["Row"]>("inventory_categories" as Table, "id", feedItems.map((item) => item.category_id))
    : [];
  const feedItemsById = new Map(feedItems.map((item) => [item.id, item]));
  const feedCategoriesById = new Map(feedCategories.map((category) => [category.id, category]));
  const companyRateIds = rates.filter((row) => customers.find((customer) => customer.id === row.customer_id)?.kind === "company").map((row) => row.id);
  const companyRateBands = (scope === "milk" || customerDetail) && companyRateIds.length
    ? await rowsForIds<CompanyRateBand>("company_rate_bands", "rate_id", companyRateIds, "rate_id") : [];
  const animalFeed: AnimalFeedRecord[] = animalFeedEntries.map((entry) => {
    const item = feedItemsById.get(entry.inventory_item_id);
    return { ...entry, item_name: item?.name ?? "Archived feed item", item_base_unit: item?.base_unit ?? entry.stock_unit,
      category_name: feedCategoriesById.get(item?.category_id ?? "")?.name ?? "Archived category",
      superseded_by: animalFeedEntries.find((candidate) => candidate.supersedes_id === entry.id)?.id ?? null };
  }).sort((a, b) => b.feed_date.localeCompare(a.feed_date) || b.created_at.localeCompare(a.created_at));
  const linkedBirthCalvings = detail && calvingOffspring.length
    ? await rowsForIds<Calving>("calvings", "id", calvingOffspring.map((row) => row.calving_id))
    : [];
  const animalCalvings = [...new Map([...calvings, ...linkedBirthCalvings].map((row) => [row.id, row])).values()];
  const animalHistoryShifts = detail && animalMilk.length ? await rowsForIds<MilkShift>("milk_shifts", "id", animalMilk.map((r) => r.shift_id)) : [];
  const relevantShifts = detail
    ? [...new Map([...shifts, ...animalHistoryShifts].map((shift) => [shift.id, shift])).values()]
    : shifts;
  return { today, settings, animals, animalStatus, health: detailedHealth, healthAttachments, milkWithdrawals, inseminations, calvings: animalCalvings, calvingOffspring, animalMilk, animalCareTasks, animalWeights, animalFeed, animalIncome,
    customers, rates, companyRateBands, shifts: relevantShifts, deliveries, dispositions, milkShiftConfig, payments, categories, expenses, accounts,
    companyBills, otherIncome, reports, balances, alerts, monthlyPnl: pnl };
}

export function useFarmData(scope: FarmScope, id = "", date = "") {
  return useQuery({ queryKey: ["farm-data", scope, id, date], queryFn: () => loadFarmData(scope, id, date || farmToday()), staleTime: 15_000 });
}

export function customerRate(data: Pick<FarmData, "rates" | "today">, id: string, onDate = data.today): number {
  return amount(data.rates.filter((r) => r.customer_id === id && r.effective_from <= onDate)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0]?.rate);
}

export function companyRateQuote(
  data: Pick<FarmData, "rates" | "companyRateBands">,
  customerId: string,
  onDate: string,
  quality?: Pick<MilkShift, "fat_percent" | "snf_percent" | "lr">,
): number {
  const rate = data.rates.filter((row) => row.customer_id === customerId && row.effective_from <= onDate)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
  if (!rate) return 0;
  const values = { fat_percent: quality?.fat_percent ?? null, snf_percent: quality?.snf_percent ?? null, lr: quality?.lr ?? null };
  const adjustment = data.companyRateBands.filter((band) => band.rate_id === rate.id).reduce((total, band) => {
    const value = values[band.metric];
    const metricMax = band.metric === "fat_percent" ? 15 : band.metric === "snf_percent" ? 20 : 50;
    return value != null && value >= band.min_value
      && (value < band.max_value || (band.max_value === metricMax && value === metricMax))
      ? total + band.adjustment_per_litre : total;
  }, 0);
  const quoted = Math.round((rate.rate + adjustment + Number.EPSILON) * 100) / 100;
  return quoted > 0 && quoted <= 1000000 ? quoted : 0;
}

export function compareCustomers(a: Pick<Customer, "sort_order" | "name" | "id">, b: Pick<Customer, "sort_order" | "name" | "id">): number {
  return (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/** Keep old deliveries visible when a customer is later made inactive. */
export function milkShiftCustomers(data: Pick<FarmData, "customers" | "deliveries">, date: string, shift: MilkShiftName): Customer[] {
  const historical = new Set(data.deliveries.filter((row) => row.delivery_date === date && row.shift === shift).map((row) => row.customer_id));
  return data.customers.filter((customer) => !customer.is_local && customer.kind !== "free" && (historical.has(customer.id) ||
    (customer.active && customer.opening_date <= date))).sort(compareCustomers);
}

/** Walk-in buyers are kept out of standing defaults but stay visible after a saved delivery. */
export function localMilkShiftCustomers(data: Pick<FarmData, "customers" | "deliveries">, date: string, shift: MilkShiftName): Customer[] {
  const historical = new Set(data.deliveries.filter((row) => row.delivery_date === date && row.shift === shift).map((row) => row.customer_id));
  return data.customers.filter((customer) => customer.is_local && customer.kind !== "free" && (historical.has(customer.id) ||
    (customer.active && customer.opening_date <= date))).sort(compareCustomers);
}

/** Old free-customer deliveries remain editable only on the shift where they were recorded. */
export function milkShiftLegacyFreeCustomers(data: Pick<FarmData, "customers" | "deliveries">, date: string, shift: MilkShiftName): Customer[] {
  const historical = new Set(data.deliveries.filter((row) => row.delivery_date === date && row.shift === shift).map((row) => row.customer_id));
  return data.customers.filter((customer) => customer.kind === "free" && historical.has(customer.id)).sort(compareCustomers);
}

export async function loadMilkDayDistribution(date: string): Promise<MilkDayDistribution> {
  const [daily, shifts] = await Promise.all([
    getSupabase().rpc("milk_day_distribution_summary" as never, { p_date: date } as never).abortSignal(AbortSignal.timeout(30_000)),
    getSupabase().rpc("milk_shift_distribution_summary" as never, { p_date: date } as never).abortSignal(AbortSignal.timeout(30_000)),
  ]);
  if (daily.error) throw daily.error;
  if (shifts.error) throw shifts.error;
  const row = (daily.data as unknown as Omit<MilkDayDistribution, "shifts">[] | null)?.[0];
  if (!row) throw new Error("MILK_DISTRIBUTION_SUMMARY_MISSING");
  const numeric = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "report_date" || key === "milk_shift" ? String(item) : Number(item ?? 0)])) as T;
  return { ...numeric(row), shifts: ((shifts.data ?? []) as unknown as MilkShiftDistribution[]).map(numeric) } as MilkDayDistribution;
}

/** An old shift still needs animals that were milking then, even if they are now dry or sold. */
export function milkShiftAnimals(data: Pick<FarmData, "animals" | "animalMilk">, shiftId: string | undefined, date?: string, today?: string): Animal[] {
  const historical = new Set(data.animalMilk.filter((row) => row.shift_id === shiftId).map((row) => row.animal_id));
  return data.animals.filter((animal) => {
    const onFarm = !date || ((!animal.arrival_date || animal.arrival_date <= date)
      && (!animal.birth_date || animal.birth_date <= date)
      && (!animal.exit_date || date < animal.exit_date));
    const wasOnFarmOnPastDay = Boolean(date && today && date < today);
    return historical.has(animal.id) ||
      (animal.sex === "female" && onFarm &&
        (wasOnFarmOnPastDay || (animal.life_status === "active" && animal.milking_status === "milking")));
  });
}

export async function saveMilkEntry(input: { date: string; shift: MilkShiftName; total: number; mode: "total" | "per_animal"; animals: { animal_id: string; litres: number }[]; deliveries: { customer_id: string; litres: number; rate?: number | null; amount_override?: number | null; receipt_account_id?: string | null }[]; dispositions: MilkDispositionInput[]; expectedUpdatedAt: string | null; notes: string; quality?: MilkQuality; clearQuality?: (keyof MilkQuality)[] }) {
  const { data, error } = await getSupabase().rpc("save_milk_entry_with_dispositions", {
    p_date: input.date, p_shift: input.shift, p_total: input.total, p_mode: input.mode,
    p_animals: input.animals, p_deliveries: input.deliveries, p_dispositions: input.dispositions,
    p_expected_updated_at: input.expectedUpdatedAt, p_notes: input.notes,
    p_fat_percent: input.quality?.fat_percent ?? undefined, p_snf_percent: input.quality?.snf_percent ?? undefined,
    p_lr: input.quality?.lr ?? undefined, p_temperature_c: input.quality?.temperature_c ?? undefined,
    p_clear_quality: input.clearQuality ?? [],
  }).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  if (!data) throw new Error("MILK_STALE");
  return data;
}

export async function correctMilkEntry(input: { date: string; shift: MilkShiftName; total: number; mode: "total" | "per_animal"; animals: { animal_id: string; litres: number }[]; deliveries: { customer_id: string; litres: number; rate?: number | null; amount_override?: number | null; receipt_account_id?: string | null }[]; dispositions: MilkDispositionInput[]; expectedUpdatedAt: string; notes: string; reason: string; quality?: MilkQuality; clearQuality?: (keyof MilkQuality)[] }) {
  const { data, error } = await getSupabase().rpc("correct_milk_entry_with_dispositions", {
    p_date: input.date, p_shift: input.shift, p_total: input.total, p_mode: input.mode,
    p_animals: input.animals, p_deliveries: input.deliveries, p_dispositions: input.dispositions,
    p_expected_updated_at: input.expectedUpdatedAt, p_notes: input.notes, p_reason: input.reason,
    p_fat_percent: input.quality?.fat_percent ?? undefined, p_snf_percent: input.quality?.snf_percent ?? undefined,
    p_lr: input.quality?.lr ?? undefined, p_temperature_c: input.quality?.temperature_c ?? undefined,
    p_clear_quality: input.clearQuality ?? [],
  }).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  if (!data) throw new Error("MILK_STALE");
  return data as string;
}

export async function editCashSale(input: {
  entryId: string; expectedLitres: number; expectedRate: number; expectedAmount: number; expectedAccountId: string | null;
  litres: number; rate: number; amount: number; accountId: string; reason: string;
}) {
  const { data, error } = await getSupabase().rpc("edit_cash_sale" as never, {
    p_entry_id: input.entryId, p_expected_litres: input.expectedLitres, p_expected_rate: input.expectedRate,
    p_expected_amount: input.expectedAmount, p_expected_account_id: input.expectedAccountId,
    p_litres: input.litres, p_rate: input.rate, p_amount: input.amount, p_account_id: input.accountId,
    p_reason: input.reason,
  } as never);
  if (error) throw error;
  return data as string;
}

type InsertValue<K extends Table> = K extends "inseminations"
  ? Omit<Database["public"]["Tables"]["inseminations"]["Insert"], "calving_due" | "checkup_due" | "dry_off_due" | "ultrasound_due">
  : Database["public"]["Tables"][K]["Insert"];

export async function insertRow<K extends Table>(table: K, value: InsertValue<K>) {
  const { error } = await getSupabase().from(table).insert(value as never);
  if (error) throw error;
}

export async function updateAnimal(id: string, version: string, value: Database["public"]["Tables"]["animals"]["Update"]) {
  const { data, error } = await getSupabase().from("animals").update(value).eq("id", id).eq("life_status", "active").eq("updated_at", version).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("ANIMAL_STALE");
}

export async function closeAnimal(input: {
  animalId: string; status: "sold" | "dead" | "removed"; date: string; reason: string;
  price: number | null; accountId: string | null;
}) {
  const args = {
    p_animal_id: input.animalId, p_status: input.status, p_exit_date: input.date,
    p_reason: input.reason, p_sale_price: input.price, p_account_id: input.accountId,
  };
  // Typegen marks nullable PostgreSQL function arguments as required strings/numbers.
  const { error } = await getSupabase().rpc("close_animal", args as unknown as Database["public"]["Functions"]["close_animal"]["Args"]);
  if (error) throw error;
}

export async function createCustomer(input: NewCustomer, requestId: string) {
  const { error } = await getSupabase().rpc("create_customer_once", {
    p_request_id: requestId,
    p_name: input.name, p_kind: input.kind, p_phone: input.phone,
    p_morning: input.morning, p_noon: input.noon, p_evening: input.evening, p_rate: input.rate,
    p_opening_balance: input.openingBalance, p_opening_date: input.openingDate,
    p_free_reason: input.freeReason,
  });
  if (error) throw error;
}

export async function createLocalCustomer(input: { name: string; phone: string; kind: "cash" | "free"; rate: number; date: string; freeReason: FreeReason | null }, requestId: string): Promise<string> {
  const { data, error } = await getSupabase().rpc("create_local_customer_once" as never, {
    p_request_id: requestId, p_name: input.name, p_kind: input.kind, p_phone: input.phone,
    p_rate: input.rate, p_opening_date: input.date, p_free_reason: input.freeReason,
  } as never);
  if (error) throw error;
  if (!data) throw new Error("CUSTOMER_STALE");
  return data as string;
}

export async function updateCustomerProfile(id: string, input: CustomerProfile): Promise<void> {
  const { data, error } = await getSupabase().from("customers").update({
    name: input.name, phone: input.phone || null,
    default_morning: input.morning, default_noon: input.noon, default_evening: input.evening, active: input.active,
    free_reason: input.freeReason,
  }).eq("id", id).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("CUSTOMER_STALE");
}

type SettlementAction = "payment" | "discount" | "refund" | "zero";
export async function finalizeCustomerKhata(input: { customerId: string; action: SettlementAction; date: string; method: string | null; accountId: string | null; reason: string }) {
  const { error } = await getSupabase().rpc("finalize_customer_khata" as never, {
    p_customer: input.customerId, p_action: input.action, p_date: input.date,
    p_method: input.method, p_account: input.accountId, p_reason: input.reason,
  } as never);
  if (error) throw error;
}

export async function reopenCustomerKhata(customerId: string) {
  const { error } = await getSupabase().rpc("reopen_customer_khata" as never, { p_customer: customerId } as never);
  if (error) throw error;
}

export async function getCustomerClosureHistory(customerId: string): Promise<CustomerClosure[]> {
  const { data, error } = await getSupabase().rpc("customer_closure_history" as never, { p_customer: customerId } as never) as unknown as { data: unknown[] | null; error: Error | null };
  if (error) throw error;
  return (data ?? []).map((row: unknown) => {
    const value = row as Record<string, unknown>;
    return { ...value, amount: Number(value.amount ?? 0) } as CustomerClosure;
  });
}

export async function recordCustomerPayment(customerId: string, input: CustomerPayment, id = crypto.randomUUID()): Promise<void> {
  const { error } = await getSupabase().from("payments").insert({
    id, customer_id: customerId, payment_date: input.date, amount: input.amount,
    kind: "payment", method: input.method, account_id: input.accountId, note: input.note || null,
  });
  if (!error) return;
  if (error.code !== "23505") throw error;
  const { data, error: lookupError } = await getSupabase().from("payments").select("*").eq("id", id).maybeSingle();
  if (lookupError) throw lookupError;
  if (!data || data.customer_id !== customerId || data.payment_date !== input.date ||
      Number(data.amount) !== input.amount || data.kind !== "payment" || data.method !== input.method ||
      data.account_id !== input.accountId || (data.note ?? "") !== input.note) throw error;
}

export async function recordCustomerBalanceAdjustment(customerId: string, input: CustomerBalanceAdjustment, id = crypto.randomUUID()): Promise<void> {
  const { error } = await getSupabase().rpc("record_customer_balance_adjustment", {
    p_id: id, p_customer: customerId, p_date: input.date,
    p_balance_change: input.balanceChange, p_reason: input.reason,
  });
  if (error) throw error;
}

export async function customerMonthReport(customerId: string, month: string): Promise<CustomerReport | null> {
  const { data, error } = await getSupabase().rpc("customer_month_report", { p_month: `${month}-01` })
    .eq("customer_id", customerId).maybeSingle();
  if (error) throw error;
  return data as CustomerReport | null;
}

export async function saveCustomerRate(customerId: string, rate: number, effectiveFrom: string) {
  const { error } = await getSupabase().from("customer_rates").upsert(
    { customer_id: customerId, rate, effective_from: effectiveFrom },
    { onConflict: "customer_id,effective_from" },
  );
  if (error) throw error;
}

export type CompanyRateBandInput = Pick<CompanyRateBand, "metric" | "min_value" | "max_value" | "adjustment_per_litre">;
export type CompanyRateChartSave = { rateId: string; backfilledCount: number; lockedSkippedCount: number };
export async function saveCompanyRateChart(customerId: string, rate: number, effectiveFrom: string, bands: CompanyRateBandInput[]) {
  const { data, error } = await getSupabase().rpc("save_company_rate_chart", {
    p_customer: customerId, p_rate: rate, p_effective_from: effectiveFrom, p_bands: bands,
  });
  if (error) throw error;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("COMPANY_RATE_SAVE_RESULT_INVALID");
  const result = data as Record<string, unknown>;
  const rateId = result.rate_id;
  const backfilledCount = Number(result.backfilled_count);
  const lockedSkippedCount = Number(result.locked_skipped_count);
  if (typeof rateId !== "string" || !Number.isInteger(backfilledCount) || !Number.isInteger(lockedSkippedCount)) {
    throw new TypeError("COMPANY_RATE_SAVE_RESULT_INVALID");
  }
  return { rateId, backfilledCount, lockedSkippedCount } satisfies CompanyRateChartSave;
}

export async function settleCompanyBill(billId: string, paymentDate: string, accountId: string) {
  const { data, error } = await getSupabase().rpc("settle_company_bill_once", {
    p_bill_id: billId, p_payment_date: paymentDate, p_account_id: accountId,
  });
  if (error) throw error;
  return data;
}

export async function repriceCompanyDeliveries(customerId: string, from: string, to: string, reason: string): Promise<number> {
  const { data, error } = await getSupabase().rpc("reprice_company_deliveries", {
    p_customer: customerId, p_from: from, p_to: to, p_reason: reason,
  });
  if (error) throw error;
  return data;
}

export async function loadCompanyStatement(customerId: string, from: string, to: string): Promise<CompanyStatement> {
  const { data, error } = await getSupabase().rpc("company_statement", {
    p_customer: customerId, p_from: from, p_to: to,
  }).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  return normalizeCompanyStatement(data);
}

export async function recordHealthEvent(input: {
  animalId: string; date: string; kind: string; title: string;
  cost: number; nextDueDate: string | null; categoryId: string | null; accountId: string | null;
  medicine?: string | null; veterinarian?: string | null; notes?: string | null;
  symptoms?: string | null; diagnosis?: string | null; severity?: string | null; currentCondition?: string | null;
  medicineType?: string | null; dosage?: string | null; route?: string | null;
  treatmentStartDate?: string | null; treatmentEndDate?: string | null;
  withdrawalStartsOn?: string | null; withdrawalUntil?: string | null;
}) {
  const args = {
    p_animal_id: input.animalId, p_event_date: input.date, p_kind: input.kind,
    p_title: input.title, p_cost: input.cost, p_next_due_date: input.nextDueDate,
    p_category_id: input.categoryId, p_account_id: input.accountId,
    p_medicine: input.medicine ?? null, p_vet: input.veterinarian ?? null, p_notes: input.notes ?? null,
    p_symptoms: input.symptoms ?? null, p_diagnosis: input.diagnosis ?? null, p_severity: input.severity ?? null,
    p_current_condition: input.currentCondition ?? null, p_medicine_type: input.medicineType ?? null,
    p_dosage: input.dosage ?? null, p_route: input.route ?? null,
    p_treatment_start_date: input.treatmentStartDate ?? null, p_treatment_end_date: input.treatmentEndDate ?? null,
  };
  if (input.withdrawalStartsOn || input.withdrawalUntil) {
    const { error } = await getSupabase().rpc("record_treatment_withdrawal_event" as never, {
      ...args, p_withdrawal_starts_on: input.withdrawalStartsOn ?? null, p_withdrawal_until: input.withdrawalUntil ?? null,
    } as never).abortSignal(AbortSignal.timeout(30_000));
    if (error) throw error;
    return;
  }
  // PostgreSQL accepts NULL for optional event details, although typegen marks RPC args as strings.
  const { error } = await getSupabase().rpc("record_detailed_health_event", args as unknown as Database["public"]["Functions"]["record_detailed_health_event"]["Args"]);
  if (error) throw error;
}

export async function correctMilkWithdrawal(input: {
  withdrawalId: string; expectedVersion: number; startsOn: string | null; untilDate: string | null;
  void: boolean; reason: string;
}): Promise<number> {
  const { data, error } = await getSupabase().rpc("correct_milk_withdrawal" as never, {
    p_withdrawal_id: input.withdrawalId, p_expected_version: input.expectedVersion,
    p_starts_on: input.startsOn, p_until_date: input.untilDate, p_void: input.void, p_reason: input.reason,
  } as never).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  return Number(data);
}

export type MilkWithdrawalOverviewRow = { animal_id: string; tag: string; name: string | null; withdrawal_until: string };
export async function loadMilkWithdrawalOverview(date: string): Promise<MilkWithdrawalOverviewRow[]> {
  const { data, error } = await getSupabase().rpc("milk_withdrawal_overview" as never, { p_date: date } as never)
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  return (data ?? []) as unknown as MilkWithdrawalOverviewRow[];
}

export type MilkWithdrawalReportRow = { report_date: string; milk_shift: MilkShiftName; withheld_litres: number; held_animals: { tag: string; litres: number; until?: string; event_types?: string[] }[] };
export async function loadMilkWithdrawalReport(from: string, to: string): Promise<MilkWithdrawalReportRow[]> {
  const { data, error } = await getSupabase().rpc("milk_withdrawal_report_distribution" as never, { p_from: from, p_to: to } as never)
    .abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  return ((data ?? []) as unknown as MilkWithdrawalReportRow[]).map((row) => ({
    ...row, report_date: String(row.report_date), milk_shift: row.milk_shift,
    withheld_litres: Number(row.withheld_litres ?? 0),
    held_animals: Array.isArray(row.held_animals) ? row.held_animals.map((animal) => ({ ...animal, litres: Number(animal.litres ?? 0) })) : [],
  }));
}

export async function canManageVeterinaryDetails(): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("can_manage_veterinary_details").abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  return data;
}
