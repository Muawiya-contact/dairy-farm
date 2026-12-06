import { addDays } from "./dates";

export function titleCaseName(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).map((part) =>
    `${part.slice(0, 1).toLocaleUpperCase("en-PK")}${part.slice(1).toLocaleLowerCase("en-PK")}`,
  ).join(" ");
}

const romanUrduDays = ["Itwar", "Peer", "Mangal", "Budh", "Jumeraat", "Juma", "Hafta"];
export function romanUrduDay(day: string): string {
  return romanUrduDays[new Date(`${day}T00:00:00Z`).getUTCDay()];
}

const shiftNames = { morning: "Subah", noon: "Dopehr", evening: "shaam" } as const;
export function dashboardMessage(input: { expected: readonly string[]; completed: readonly string[]; overdueCount: number }): string {
  const missing = input.expected.filter((shift) => !input.completed.includes(shift));
  let milk = "";
  if (missing.length === 0) milk = "Aaj ka sara doodh darj ho gaya";
  else if (input.completed.length === 0) milk = "Aaj abhi doodh ki koi entry nahi";
  else milk = `${input.completed.includes("morning") ? "Subah ka doodh darj ho gaya." : "Doodh ki entry darj ho gayi."} ${missing.map((shift) => shiftNames[shift as keyof typeof shiftNames] ?? shift).join(" aur ")} ka doodh baqi hai`;
  const late = input.overdueCount ? `${input.overdueCount} janwaron ke kaam late hain` : "";
  const result = [milk, late].filter(Boolean).join(" · ");
  // Do not trim the actionable late-task count away. The normal dashboard copy
  // is already a short single line; the fallback only protects unusual data.
  return result.length <= 100 ? result : `${result.slice(0, 97).trimEnd()}…`;
}

export type DashboardTrendSource = { report_date: string; produced_litres: number; cash_litres: number; khata_litres: number; opening_litres: number };
export type DashboardTrendPoint = DashboardTrendSource & { status: "entry" | "entry_nahi" | "aaj"; sales_litres: number };

export function buildDashboardTrend(rows: readonly DashboardTrendSource[], recordedDates: ReadonlySet<string>, today: string): DashboardTrendPoint[] {
  return rows.map((row) => ({ ...row, sales_litres: row.cash_litres + row.khata_litres,
    status: row.report_date === today && !recordedDates.has(today) ? "aaj" : recordedDates.has(row.report_date) ? "entry" : "entry_nahi" }));
}

/** The daily query remains the source of truth; wider charts group its rows only for display. */
export function aggregateDashboardTrend(points: readonly DashboardTrendPoint[], mode: "daily" | "weekly" | "monthly"): DashboardTrendPoint[] {
  if (mode === "daily") return [...points];
  const groups = new Map<string, DashboardTrendPoint[]>();
  points.forEach((point) => {
    const key = mode === "monthly" ? point.report_date.slice(0, 7) : addDays(point.report_date, -new Date(`${point.report_date}T00:00:00Z`).getUTCDay());
    groups.set(key, [...(groups.get(key) ?? []), point]);
  });
  return [...groups.values()].map((group) => {
    const entries = group.filter((point) => point.status === "entry");
    const last = group.at(-1)!;
    return { ...last,
      produced_litres: entries.reduce((sum, point) => sum + point.produced_litres, 0),
      cash_litres: entries.reduce((sum, point) => sum + point.cash_litres, 0),
      khata_litres: entries.reduce((sum, point) => sum + point.khata_litres, 0),
      sales_litres: entries.reduce((sum, point) => sum + point.sales_litres, 0),
      opening_litres: group[0].opening_litres,
      status: entries.length ? "entry" : group.some((point) => point.status === "aaj") ? "aaj" : "entry_nahi",
    };
  });
}

export function niceTicks(maxValue: number): number[] {
  const rough = Math.max(1, maxValue) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const scaled = rough / power;
  const step = (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power;
  const top = Math.ceil(Math.max(1, maxValue) / step) * step;
  return Array.from({ length: Math.max(2, Math.ceil(top / step) + 1) }, (_, index) => index * step);
}

export function salesWarning(points: readonly DashboardTrendPoint[]): string | null {
  const bad = points.filter((point) => point.status === "entry" && point.sales_litres > point.produced_litres + point.opening_litres);
  if (!bad.length) return null;
  const point = bad.at(-1)!;
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${point.report_date}T00:00:00Z`));
  return `${date}: sales ${Math.round(point.sales_litres).toLocaleString("en-PK")} L, paidawar sirf ${Math.round(point.produced_litres).toLocaleString("en-PK")} L. Doodh ki entries check karein.${bad.length > 1 ? ` +${bad.length - 1} aur din` : ""}`;
}

export function trendDates(today: string, days: number): string[] {
  return Array.from({ length: days }, (_, index) => addDays(today, -(days - 1 - index)));
}
