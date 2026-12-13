import { daysBetween } from "./dates";
import { milkLitres } from "./milk-entry";
import type { AnimalMilk, MilkShift } from "./farm-data";
import type { MilkShiftName } from "./milk-shifts";

export type AnimalMilkRecord = AnimalMilk & { shift: MilkShift };
const shiftOrder: Record<MilkShiftName, number> = { morning: 0, noon: 1, evening: 2 };

export function parseAnimalProfileMilkLitres(raw: string): number {
  if (!/^\d+(?:\.\d)?$/.test(raw.trim())) throw new RangeError("Litres aik decimal tak likhein.");
  const value = milkLitres(raw, 100);
  if (value <= 0) throw new RangeError("Litres 0 se zyada honi chahiye.");
  return value;
}

export function validateAnimalMilkRange(from: string, to: string, today: string): void {
  if (!from || !to || daysBetween(from, to) < 0 || daysBetween(to, today) < 0 || daysBetween(from, to) > 30) {
    throw new RangeError("Tareekhein durust chunein; aaj se aage nahi aur zyada se zyada 31 din.");
  }
}

export function profileMilkGroups(rows: AnimalMilkRecord[], from = "", to = "") {
  const grouped = new Map<string, AnimalMilkRecord[]>();
  for (const row of rows) {
    const date = row.shift.milk_date;
    if ((from && date < from) || (to && date > to)) continue;
    grouped.set(date, [...(grouped.get(date) ?? []), row]);
  }
  return [...grouped.entries()].sort(([a],[b]) => b.localeCompare(a)).map(([date, records]) => ({
    date,
    rows: records.sort((a,b) => shiftOrder[a.shift.shift] - shiftOrder[b.shift.shift]),
    total: records.reduce((sum, row) => sum + Math.round(Number(row.litres) * 100), 0) / 100,
  }));
}

export function isLateAnimalMilkEntry(row: Pick<AnimalMilk, "created_at"> & { shift: Pick<MilkShift, "milk_date"> }, timeZone = "Asia/Karachi"): boolean {
  if (!row.created_at) return false;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(row.created_at));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  const enteredDate = `${part("year")}-${part("month")}-${part("day")}`;
  return enteredDate > row.shift.milk_date;
}
