"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays } from "@/lib/dates";
import { loadMilkReportDistributionDaily } from "@/lib/reporting";
import { shortDate } from "@/lib/farm-data";
import { aggregateDashboardTrend, buildDashboardTrend, niceTicks, salesWarning, trendDates, type DashboardTrendPoint } from "@/lib/dashboard";
import { friendlyError } from "@/lib/errors";
import { ChartIcon } from "./icons";

const periods = [{ days: 7, label: "7 Days" }, { days: 30, label: "30 Days" }, { days: 90, label: "3 Months" }, { days: 365, label: "1 Year" }] as const;
const fmt = (value: number) => `${Math.round(value).toLocaleString("en-PK")} L`;

function smoothPath(points: { x: number; y: number }[]): string {
  if (points.length < 2) return "";
  return points.reduce((path, point, index) => {
    if (index === 0) return `M${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    const previous = points[index - 1]; const before = points[index - 2] ?? previous; const after = points[index + 1] ?? point;
    return `${path} C${(previous.x + (point.x - before.x) / 6).toFixed(1)},${(previous.y + (point.y - before.y) / 6).toFixed(1)} ${(point.x - (after.x - previous.x) / 6).toFixed(1)},${(point.y - (after.y - previous.y) / 6).toFixed(1)} ${point.x.toFixed(1)},${point.y.toFixed(1)}`;
  }, "");
}

function salesSegments(points: DashboardTrendPoint[], x: (index: number) => number, y: (value: number) => number) {
  const segments: { x: number; y: number }[][] = []; let current: { x: number; y: number }[] = [];
  points.forEach((point, index) => { if (point.status !== "entry") { if (current.length) segments.push(current); current = []; } else current.push({ x: x(index), y: y(point.sales_litres) }); });
  if (current.length) segments.push(current); return segments;
}

export default function DashboardMilkTrend({ today, recordedDates }: { today: string; recordedDates: ReadonlySet<string> }) {
  const [days, setDays] = useState<number>(7);
  const from = addDays(today, -(days - 1));
  const query = useQuery({ queryKey: ["dashboard-milk-trend", today, days], queryFn: () => loadMilkReportDistributionDaily(from, today), staleTime: 60_000 });
  const rowsByDate = new Map((query.data ?? []).map((row) => [row.report_date, row]));
  const rows = trendDates(today, days).map((date) => rowsByDate.get(date) ?? { report_date: date, opening_litres: 0, produced_litres: 0, cash_litres: 0, khata_litres: 0 });
  const dailyPoints = buildDashboardTrend(rows, recordedDates, today);
  const points = aggregateDashboardTrend(dailyPoints, days === 90 ? "weekly" : days === 365 ? "monthly" : "daily");
  const max = Math.max(1, ...points.map((point) => Math.max(point.produced_litres, point.sales_litres)));
  const ticks = niceTicks(max); const top = ticks.at(-1) ?? 1;
  const plot = { left: 48, right: 12, top: 16, bottom: 32, width: 720, height: 220 }; const innerWidth = plot.width - plot.left - plot.right; const innerHeight = plot.height - plot.top - plot.bottom;
  const x = (index: number) => plot.left + (points.length <= 1 ? innerWidth / 2 : index / (points.length - 1) * innerWidth);
  const y = (value: number) => plot.top + (1 - value / top) * innerHeight;
  const barWidth = Math.max(days > 90 ? 2 : 6, Math.min(days > 30 ? 8 : 32, innerWidth / Math.max(points.length, 1) * 0.55));
  const labelEvery = Math.max(1, Math.ceil(points.length / 7)); const warning = salesWarning(dailyPoints); const entries = points.filter((point) => point.status === "entry");
  const totalProduction = entries.reduce((sum, point) => sum + point.produced_litres, 0); const totalSales = entries.reduce((sum, point) => sum + point.sales_litres, 0);
  const highestSales = entries.reduce<DashboardTrendPoint | null>((highest, point) => !highest || point.sales_litres > highest.sales_litres ? point : highest, null); const highestIndex = highestSales ? points.indexOf(highestSales) : -1;
  return <section aria-labelledby="dashboard-milk-trend-title" className="min-w-0 rounded-2xl border border-line bg-white shadow-sm xl:col-span-7">
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-line bg-ground px-3 py-1.5 text-ink sm:px-4"><h2 id="dashboard-milk-trend-title" className="flex items-center gap-2 font-display text-sm font-bold sm:text-base"><ChartIcon width={19} height={19} />Milk Production Trend</h2><div role="group" aria-label="Milk trend period" className="flex items-center gap-0.5 rounded-full border border-line bg-white p-0.5">{periods.map((period) => <button key={period.days} type="button" aria-pressed={days === period.days} onClick={() => setDays(period.days)} className={`min-h-10 rounded-full px-2 text-[11px] font-bold sm:min-h-8 sm:px-2.5 ${days === period.days ? "bg-berseem text-white" : "text-muted hover:bg-berseem-soft hover:text-berseem-deep"}`}>{period.label}</button>)}</div></div>
    <div className="px-2 py-2 sm:px-3"><div className="mb-1 flex flex-wrap items-center justify-center gap-4 text-xs font-semibold"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-berseem" />Production</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-sky-500" />Milk Sales</span><span className="flex items-center gap-1.5 text-muted"><i className="h-2.5 w-2.5 rounded-sm border border-line [background:repeating-linear-gradient(45deg,#d9dfd4_0_2px,transparent_2px_4px)]" />Entry nahi</span></div>
      {query.isPending ? <p role="status" className="flex h-[210px] items-center justify-center text-sm text-muted">Milk trend load ho raha hai…</p> : query.isError ? <p role="alert" className="flex h-[210px] flex-col items-center justify-center gap-2 px-4 text-center text-sm text-udhaar">Trend nahi khula: {friendlyError(query.error)} <button type="button" onClick={() => void query.refetch()} className="font-semibold underline">Dobara koshish</button></p> : <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="h-[210px] w-full overflow-visible" role="img" aria-label={`${days} din: ${entries.length} din entry, kul paidawar ${fmt(totalProduction)}, kul sales ${fmt(totalSales)}`}><defs><pattern id="missing-entry" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="#c9d3ca" strokeWidth="2" /></pattern></defs>{ticks.map((value) => <g key={value}><line x1={plot.left} x2={plot.width - plot.right} y1={y(value)} y2={y(value)} stroke="#e5ece7" /><text x={plot.left - 7} y={y(value) + 4} textAnchor="end" fill="#536058" fontSize="10">{Math.round(value).toLocaleString("en-PK")}</text></g>)}<text x="11" y={plot.height / 2} transform={`rotate(-90 11 ${plot.height / 2})`} textAnchor="middle" fill="#536058" fontSize="10">Litres</text><line x1={plot.left} x2={plot.width - plot.right} y1={plot.height - plot.bottom} y2={plot.height - plot.bottom} stroke="#b9c9be" />{points.map((point, index) => { const height = point.status === "entry" ? point.produced_litres / top * innerHeight : 36; const barY = plot.height - plot.bottom - height; return <g key={point.report_date}><title>{`${shortDate(point.report_date)} · Production ${fmt(point.produced_litres)} · Sales ${fmt(point.sales_litres)}`}</title><rect x={x(index) - barWidth / 2} y={barY} width={barWidth} height={height} rx={point.status === "entry" ? 6 : 1} fill={point.status === "entry" ? "#2d6a39" : point.status === "aaj" ? "white" : "url(#missing-entry)"} stroke={point.status === "aaj" ? "#9aac9e" : "none"} strokeDasharray={point.status === "aaj" ? "4 3" : undefined} /><text x={x(index)} y={barY - 5} textAnchor="middle" fill={point.status === "entry" ? "#1d4626" : "#7b887e"} fontSize="9">{point.status === "entry" ? fmt(point.produced_litres) : point.status === "aaj" ? "aaj" : "entry nahi"}</text>{(index % labelEvery === 0 || index === points.length - 1) && <text x={x(index)} y={plot.height - 9} textAnchor="middle" fill="#536058" fontSize="10">{days === 365 ? new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(`${point.report_date}T00:00:00Z`)) : shortDate(point.report_date)}</text>}</g>; })}{salesSegments(points, x, y).map((segment, index) => <path key={index} d={smoothPath(segment)} fill="none" stroke="#258ee8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}{entries.map((point) => { const index = points.indexOf(point); return <circle key={`sales-${point.report_date}`} cx={x(index)} cy={y(point.sales_litres)} r="3.6" fill="white" stroke="#258ee8" strokeWidth="2"><title>{`${shortDate(point.report_date)} · Sales ${fmt(point.sales_litres)}`}</title></circle>; })}{highestSales ? <text x={x(highestIndex) + 8} y={y(highestSales.sales_litres) - 8} fill="#1672bb" fontSize="10" fontWeight="700">{fmt(highestSales.sales_litres)}</text> : null}</svg>}{warning ? <p role="alert" className="mt-1 flex items-center gap-1.5 rounded-lg bg-udhaar-soft px-2 py-1.5 text-xs font-semibold text-udhaar"><span aria-hidden="true">⚠</span>{warning}</p> : null}</div>
  </section>;
}
