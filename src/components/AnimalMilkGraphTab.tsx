import { useMemo, useState } from "react";
import { longDate } from "@/lib/farm-data";
import { Panel } from "./ui";

export type MilkGraphDay = { date: string; litres: number };

const dayMs = 24 * 60 * 60 * 1000;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const parseDay = (value: string) => new Date(`${value}T00:00:00Z`).getTime();
const formatLitres = (value: number) => `${value.toFixed(1).replace(/\.0$/, "")} L`;

function smoothPath(points: Array<{ x: number; y: number }>) {
  if (points.length < 2) return points.length ? `M ${points[0].x} ${points[0].y}` : "";
  return points.reduce((path, point, index) => {
    if (!index) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const midpoint = (previous.x + point.x) / 2;
    return `${path} C ${midpoint} ${previous.y}, ${midpoint} ${point.y}, ${point.x} ${point.y}`;
  }, "");
}

function dateRange(today: string, days: number) {
  const end = parseDay(today);
  return end - (days - 1) * dayMs;
}

export default function AnimalMilkGraphTab({ days, today, records, male = false }: { days?: number; today: string; records: MilkGraphDay[]; male?: boolean }) {
  const [range, setRange] = useState(days ?? 30);
  const visible = useMemo(() => records.filter((row) => parseDay(row.date) >= dateRange(today, range) && parseDay(row.date) <= parseDay(today)).sort((a, b) => a.date.localeCompare(b.date)), [records, range, today]);
  const todayMilk = visible.find((row) => row.date === today)?.litres;
  const previousMilk = visible.find((row) => row.date === isoDay(new Date(parseDay(today) - dayMs)))?.litres;
  const averageRows = visible.filter((row) => parseDay(row.date) >= dateRange(today, 7));
  const average = averageRows.length ? averageRows.reduce((total, row) => total + row.litres, 0) / averageRows.length : null;
  const change = todayMilk != null && previousMilk != null ? todayMilk - previousMilk : null;
  const max = Math.max(1, ...visible.map((row) => row.litres));
  const points = visible.map((row, index) => ({ ...row, x: visible.length === 1 ? 380 : 42 + (parseDay(row.date) - parseDay(visible[0].date)) / Math.max(dayMs, parseDay(visible.at(-1)!.date) - parseDay(visible[0].date)) * 696, y: 220 - (row.litres / max) * 180, index }));
  const areaPath = points.length ? `${smoothPath(points)} L ${points.at(-1)!.x} 220 L ${points[0].x} 220 Z` : "";
  const segments = points.slice(1).map((point, index) => ({ from: points[index], to: point, missing: parseDay(point.date) - parseDay(points[index].date) > dayMs }));

  return <Panel>
    {male ? <p className="text-muted">Milk records are available for female animals only.</p> : <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="text-2xl font-bold">Milk Graph</h2><div className="flex gap-1" role="group" aria-label="Milk graph range">{[7, 30, 90].map((value) => <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)} className={`min-h-9 rounded-lg border px-3 text-sm font-semibold ${range === value ? "border-berseem bg-berseem text-white" : "border-line text-ink"}`}>{value} din</button>)}</div></div>
      <dl className="mb-4 grid gap-2 sm:grid-cols-3"><div className="rounded-xl bg-ground p-3"><dt className="text-sm text-muted">Aaj ka doodh</dt><dd className="text-2xl font-bold">{todayMilk == null ? "—" : formatLitres(todayMilk)}</dd></div><div className="rounded-xl bg-ground p-3"><dt className="text-sm text-muted">7 din ka ausat (darj din)</dt><dd className="text-2xl font-bold">{average == null ? "—" : formatLitres(average)}</dd></div><div className="rounded-xl bg-ground p-3"><dt className="text-sm text-muted">Pichle din se</dt><dd className={`text-2xl font-bold ${change == null ? "" : change >= 0 ? "text-berseem-deep" : "text-udhaar"}`}>{change == null ? "—" : `${change >= 0 ? "↑ +" : "↓ "}${formatLitres(Math.abs(change))}`}</dd></div></dl>
      {!visible.length && <p className="rounded-xl border border-line bg-ground p-5 text-muted">Is muddat mein doodh ki entry nahi</p>}
      {visible.length > 0 && visible.length <= 2 && <div className="flex min-h-44 items-end gap-6 rounded-xl bg-ground p-5">{visible.map((row) => <div key={row.date} className="flex flex-1 flex-col items-center gap-2"><div className="w-12 rounded-t-lg bg-berseem" style={{ height: `${Math.max(12, row.litres / max * 140)}px` }} title={`${longDate(row.date)} · ${formatLitres(row.litres)}`} /><span className="text-xs text-muted">{longDate(row.date)}</span><strong>{formatLitres(row.litres)}</strong></div>)}</div>}
      {visible.length > 2 && <figure role="img" aria-label="Milk trend chart" className="rounded-xl bg-ground p-2"><svg viewBox="0 0 780 270" className="h-72 w-full" preserveAspectRatio="none"><path d={areaPath} fill="currentColor" opacity=".08" />{[0, .25, .5, .75, 1].map((ratio) => <g key={ratio}><line x1="42" y1={220 - ratio * 180} x2="738" y2={220 - ratio * 180} stroke="currentColor" opacity=".14" /><text x="4" y={224 - ratio * 180} fontSize="12" fill="currentColor">{Math.round(max * ratio)} L</text></g>)}{segments.map(({ from, to, missing }) => <path key={`${from.date}-${to.date}`} d={smoothPath([from, to])} fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray={missing ? "7 7" : undefined} />)}{points.map((point) => <g key={point.date}><circle cx={point.x} cy={point.y} r="5" fill="currentColor"><title>{`${longDate(point.date)} · ${formatLitres(point.litres)}`}</title></circle><text x={point.x} y="248" textAnchor="middle" fontSize="11" fill="currentColor">{point.date.slice(5)}</text></g>)}</svg><figcaption className="px-2 pb-1 text-xs text-muted">Recorded days only · missing days are shown as dashed joins.</figcaption></figure>}
    </>}
  </Panel>;
}
