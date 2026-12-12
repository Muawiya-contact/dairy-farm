import { getSupabase } from "./supabase";
import { addDays, monthStart, todayPK } from "./dates";
import { getAccountMonth, monthBounds } from "./galla";
import type { Database } from "./database.types";
import { expectedShifts, type MilkShiftConfig } from "./milk-shifts";
import { milkShiftHistory } from "./farm-data";
import { requestWithTimeout } from "./request";

export type MonthLock = Database["public"]["Tables"]["month_locks"]["Row"];
export type MonthLockEvent = Database["public"]["Tables"]["month_lock_events"]["Row"];

export function previousMonth(today = todayPK()): string {
  return addDays(monthStart(today), -1).slice(0, 7);
}

export function validateMonthClose(month: string, today = todayPK()): string | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return "Sahi maheena chunein.";
  return month >= today.slice(0, 7) ? "Sirf guzra hua poora maheena band ho sakta hai." : null;
}

export function shouldRemindCloseMonth(today: string, locks: readonly Pick<MonthLock, "month">[], goLiveDate: string): boolean {
  if (Number(today.slice(8)) <= 10) return false;
  const lastMonthName = previousMonth(today);
  if (lastMonthName < goLiveDate.slice(0, 7)) return false;
  const lastMonth = `${lastMonthName}-01`;
  return !locks.some((lock) => lock.month === lastMonth);
}

export function recentClosedMonths(today = todayPK()): string[] {
  const months: string[] = [];
  let current = previousMonth(today);
  for (let index = 0; index < 12; index++) {
    months.push(current);
    current = previousMonth(`${current}-15`);
  }
  return months;
}

export function countMissingMilkShifts(start: string, end: string, goLive: string,
  shifts: readonly { milk_date: string; shift: string }[], config: readonly MilkShiftConfig[] = []): number {
  const first = start > goLive ? start : goLive;
  if (first >= end) return 0;
  const recorded = new Set(shifts.filter((row) => row.milk_date >= first && row.milk_date < end)
    .map((row) => `${row.milk_date}:${row.shift}`));
  let missing = 0;
  for (let date = first; date < end; date = addDays(date, 1)) {
    for (const shift of expectedShifts(date, config)) if (!recorded.has(`${date}:${shift}`)) missing++;
  }
  return missing;
}

export async function getMonthCloseSummary(month: string, parentSignal?: AbortSignal) {
  const issue = validateMonthClose(month);
  if (issue) throw new RangeError(issue);
  const { start, end } = monthBounds(month);
  return requestWithTimeout(async (signal) => {
    const supabase = getSupabase();
    const [milk, pnl, accounts, settings, shifts, config] = await Promise.all([
      supabase.rpc("milk_month_summary", { p_month: start }).abortSignal(signal),
      supabase.rpc("pnl_month", { p_month: start }).abortSignal(signal),
      getAccountMonth(month, signal),
      supabase.from("settings").select("go_live_date").eq("id", 1).abortSignal(signal).single(),
      supabase.from("milk_shifts").select("milk_date,shift").gte("milk_date", start).lt("milk_date", end).abortSignal(signal),
      milkShiftHistory(signal),
    ]);
    for (const result of [milk, pnl, settings, shifts]) if (result.error) throw result.error;
    const galla = accounts.find((account) => account.is_farm_cash);
    return {
      produced: Number(milk.data?.[0]?.produced ?? 0),
      sales: Number(pnl.data?.[0]?.milk_income ?? 0),
      expenses: Number(pnl.data?.[0]?.farm_expenses ?? 0),
      profit: Number(pnl.data?.[0]?.profit ?? 0),
      gallaClosing: galla ? Number(galla.closing) : null,
      missingShifts: countMissingMilkShifts(start, end, settings.data!.go_live_date, shifts.data ?? [], config),
    };
  }, parentSignal);
}

export type MonthCloseSummary = Awaited<ReturnType<typeof getMonthCloseSummary>>;

export function sameMonthCloseSummary(a: MonthCloseSummary, b: MonthCloseSummary): boolean {
  return a.produced === b.produced && a.sales === b.sales && a.expenses === b.expenses
    && a.profit === b.profit && a.gallaClosing === b.gallaClosing && a.missingShifts === b.missingShifts;
}

const loadMonthLocks = async (signal: AbortSignal): Promise<MonthLock[]> => {
  const { data, error } = await getSupabase().from("month_locks").select("*").order("month", { ascending: false }).abortSignal(signal);
  if (error) throw error;
  return data ?? [];
};

export function getMonthLocks(): Promise<MonthLock[]> {
  return requestWithTimeout(loadMonthLocks);
}

export function getMonthLocksWithSignal(parentSignal: AbortSignal): Promise<MonthLock[]> {
  return requestWithTimeout(loadMonthLocks, parentSignal);
}

const loadMonthLockEvents = async (signal: AbortSignal): Promise<MonthLockEvent[]> => {
  const { data, error } = await getSupabase().from("month_lock_events").select("*")
    .order("created_at", { ascending: false }).limit(20).abortSignal(signal);
  if (error) throw error;
  return data ?? [];
};

export function getMonthLockEvents(): Promise<MonthLockEvent[]> {
  return requestWithTimeout(loadMonthLockEvents);
}

export function getMonthLockEventsWithSignal(parentSignal: AbortSignal): Promise<MonthLockEvent[]> {
  return requestWithTimeout(loadMonthLockEvents, parentSignal);
}

export async function closeFarmMonth(month: string, note: string): Promise<boolean> {
  const issue = validateMonthClose(month);
  if (issue) throw new RangeError(issue);
  if (note.trim().length < 5 || note.length > 500) throw new RangeError("Band karne ki wajah 5 se 500 harf tak likhein.");
  return requestWithTimeout(async (signal) => {
    const { data, error } = await getSupabase().rpc("close_farm_month", { p_month: `${month}-01`, p_note: note.trim() || null }).abortSignal(signal);
    if (error) throw error;
    return data;
  }, undefined, undefined, "SETTINGS_WRITE_TIMEOUT");
}

export async function reopenFarmMonth(month: string, reason: string): Promise<boolean> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new RangeError("Sahi maheena chunein.");
  if (reason.trim().length < 5 || reason.length > 500) throw new RangeError("Dobara kholne ki wajah 5 se 500 harf tak likhein.");
  return requestWithTimeout(async (signal) => {
    const { data, error } = await getSupabase().rpc("reopen_farm_month", { p_month: `${month}-01`, p_reason: reason.trim() }).abortSignal(signal);
    if (error) throw error;
    return data;
  }, undefined, undefined, "SETTINGS_WRITE_TIMEOUT");
}
