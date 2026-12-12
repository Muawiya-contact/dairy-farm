import { addDays } from "./dates";

export type HijriDate = { year: number; month: number; day: number };
export type GyarhwinReminder = { phase: "early" | "prepare" | "today"; hijri: HijriDate; title: string; message: string };
export const HIJRI_MONTHS = [
  "Muharram", "Safar", "Rabi al-Awwal", "Rabi al-Thani", "Jumada al-Awwal", "Jumada al-Akhirah",
  "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhul Qadah", "Dhul Hijjah",
] as const;

function gregorianJdn(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(0);
  value.setUTCFullYear(year, month - 1, date);
  value.setUTCHours(0, 0, 0, 0);
  return Math.floor(value.getTime() / 86_400_000) + 2_440_588;
}

/** Convert a civil day to the tabular Islamic calendar (30-year arithmetic cycle). */
function tabularHijriDate(day: string): HijriDate {
  const jdn = gregorianJdn(day);
  const daysSinceEpoch = jdn - 1_948_440;
  const yearNumerator = 30 * daysSinceEpoch + 10_646;
  const year = Math.floor(yearNumerator / 10_631);
  const yearRemainder = yearNumerator - year * 10_631;
  const dayOfYear = Math.floor(yearRemainder / 30);
  const monthNumerator = 11 * dayOfYear + 330;
  const month = Math.floor(monthNumerator / 325);
  const monthRemainder = monthNumerator - month * 325;
  const date = Math.floor(monthRemainder / 11) + 1;
  return { year, month, day: date };
}

export function formatHijriDate(value: HijriDate): string {
  return `${value.day} ${HIJRI_MONTHS[value.month - 1]} ${value.year}`;
}

export function gyarhwinDismissalKey(pakistanDay: string, phase: GyarhwinReminder["phase"], adjustmentDays: number): string {
  return `dairy-farm:gyarhwin:dismissed:${pakistanDay}:${phase}:${adjustmentDays}`;
}

// The arithmetic estimate works even when the browser does not include an Islamic ICU calendar.
// It can differ from Pakistan's Ruet-e-Hilal announcement by a day; owners can adjust it by ±2.
export function estimatedHijriDate(pakistanDay: string, adjustmentDays = 0): HijriDate {
  if (!Number.isInteger(adjustmentDays) || adjustmentDays < -2 || adjustmentDays > 2) {
    throw new RangeError("Hijri date adjustment must be between -2 and 2 days");
  }
  const adjustedDay = addDays(pakistanDay, adjustmentDays);
  return tabularHijriDate(adjustedDay);
}

export function gyarhwinReminder(pakistanDay: string, enabled: boolean, adjustmentDays: number): GyarhwinReminder | null {
  if (!enabled) return null;
  const hijri = estimatedHijriDate(pakistanDay, adjustmentDays);
  if (hijri.day < 9 || hijri.day > 11) return null;
  return hijri.day === 9
    ? {
      phase: "early", hijri, title: "Gyarhwin qareeb hai",
      message: "Khairaat ke liye doodh ki zaroorat ho to pehle se plan karein.",
    }
    : hijri.day === 10
    ? {
      phase: "prepare", hijri, title: "Gyarhwin ki tayyari",
      message: "Maghrib ke baad 11win raat. Zaroorat ho to kal ka doodh plan karein.",
    }
    : {
      phase: "today", hijri, title: "Aaj Gyarhwin hai",
      message: "Khairaat ka diya hua doodh Muft customer ke naam darj karein.",
    };
}

export function nextGyarhwinDate(pakistanDay: string, adjustmentDays: number): string | null {
  for (let ahead = 0; ahead <= 35; ahead++) {
    const day = addDays(pakistanDay, ahead);
    const hijri = estimatedHijriDate(day, adjustmentDays);
    if (hijri.day === 11) return day;
  }
  return null;
}
