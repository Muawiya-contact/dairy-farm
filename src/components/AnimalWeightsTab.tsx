"use client";

import Link from "next/link";
import { animalWeightChange, type AnimalWeightHistoryItem } from "@/lib/animal-weight-history";
import { longDate } from "@/lib/farm-data";
import { Panel } from "./ui";

const kg = (value: number) => `${value.toFixed(2)} kg`;

function changeFor(history: AnimalWeightHistoryItem[], index: number) {
  if (index === 0) return null;
  return Number((history[index].weight_kg - history[index - 1].weight_kg).toFixed(2));
}

export function AnimalWeightSummary({ history }: { history: AnimalWeightHistoryItem[] }) {
  const oldest = history[0];
  const newest = history.at(-1);
  const { latest, previous, change_kg: change } = animalWeightChange(history);
  return <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4"><div className="rounded-xl border border-line bg-paper p-3"><dt className="text-sm text-muted">Latest weight</dt><dd className="text-xl font-bold">{latest ? kg(latest.weight_kg) : "--"}</dd><small>{latest ? longDate(latest.weight_date) : "--"}</small></div><div className="rounded-xl border border-line bg-paper p-3"><dt className="text-sm text-muted">Weight change</dt><dd className={`text-xl font-bold ${change == null ? "text-ink" : change > 0 ? "text-berseem-deep" : change < 0 ? "text-udhaar" : "text-ink"}`}>{change == null ? "--" : `${change > 0 ? "↑ +" : change < 0 ? "↓ " : ""}${kg(change)}`}</dd><small>{change == null ? "--" : "Previous record se"}</small></div><div className="rounded-xl border border-line bg-paper p-3"><dt className="text-sm text-muted">Previous weight</dt><dd className="text-xl font-bold">{previous ? kg(previous.weight_kg) : "--"}</dd><small>{previous ? longDate(previous.weight_date) : "--"}</small></div><div className="rounded-xl border border-line bg-paper p-3"><dt className="text-sm text-muted">Total records</dt><dd className="text-xl font-bold">{history.length}</dd><small>{oldest && newest ? `${longDate(oldest.weight_date)} – ${longDate(newest.weight_date)}` : "--"}</small></div></dl>;
}

export default function AnimalWeightsTab({ history, animalId, showSummary = true }: { history: AnimalWeightHistoryItem[]; animalId?: string; showSummary?: boolean }) {
  const { latest, previous, change_kg: change } = animalWeightChange(history);
  const oldest = history[0];
  const newest = history.at(-1);
  const start = oldest ? Date.parse(`${oldest.weight_date}T00:00:00Z`) : 0;
  const end = newest ? Date.parse(`${newest.weight_date}T00:00:00Z`) : 0;
  const span = Math.max(1, end - start);
  const values = history.map((item) => item.weight_kg);
  const minimum = values.length ? Math.min(...values) : 0;
  const maximum = values.length ? Math.max(...values) : 1;
  const valueSpan = Math.max(1, maximum - minimum);
  const chart = history.map((item) => ({
    ...item,
    x: history.length === 1 ? 320 : 36 + ((Date.parse(`${item.weight_date}T00:00:00Z`) - start) / span) * 568,
    y: 210 - ((item.weight_kg - minimum) / valueSpan) * 160,
  }));
  return <div className="space-y-3">
    {showSummary && <AnimalWeightSummary history={history} />}
    {!history.length && <Panel title="Weight records"><p className="text-muted">Abhi koi wazan darj nahi</p><Link href={`/janwar/add-weight/${animalId ? `?animal=${animalId}` : ""}`} className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-semibold text-white">Add Weight</Link></Panel>}
    {history.length > 0 && <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(280px,2fr)]"><Panel title="Weight records"><div className="overflow-x-auto"><table className="w-full min-w-[680px] border-collapse text-sm"><caption className="sr-only">Weight records</caption><thead><tr>{["Tareekh", "Wazan", "Tabdeeli", "Zariya", "Note"].map((heading) => <th key={heading} scope="col" className="bg-berseem-soft px-2 py-2 text-left font-bold">{heading}</th>)}</tr></thead><tbody>{[...history].reverse().map((entry, reverseIndex) => { const index = history.length - 1 - reverseIndex; const delta = changeFor(history, index); return <tr key={entry.id} className="border-b border-line last:border-0"><td className="px-2 py-2">{longDate(entry.weight_date)}</td><td className="px-2 py-2 font-bold">{kg(entry.weight_kg)}</td><td className={`px-2 py-2 font-semibold ${delta == null ? "text-muted" : delta > 0 ? "text-berseem-deep" : delta < 0 ? "text-udhaar" : "text-ink"}`}>{delta == null ? "—" : `${delta > 0 ? "↑ +" : delta < 0 ? "↓ " : ""}${kg(delta)}`}</td><td className="px-2 py-2">{entry.source === "birth" ? "Birth record" : "Farm entry"}</td><td className="px-2 py-2">{entry.notes || "—"}</td></tr>; })}</tbody></table></div></Panel><Panel title="Weight trend"><figure role="img" aria-label="Weight trend chart"><svg viewBox="0 0 640 260" className="h-64 w-full" preserveAspectRatio="none"><line x1="36" y1="50" x2="604" y2="50" stroke="currentColor" opacity=".12" /><line x1="36" y1="130" x2="604" y2="130" stroke="currentColor" opacity=".12" /><line x1="36" y1="210" x2="604" y2="210" stroke="currentColor" opacity=".12" />{chart.length > 1 && <polyline fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" points={chart.map((point) => `${point.x},${point.y}`).join(" ")} />}{chart.map((point) => <g key={point.id}><circle cx={point.x} cy={point.y} r="7" fill="currentColor"><title>{`${longDate(point.weight_date)} · ${kg(point.weight_kg)}`}</title></circle><text x={point.x} y="242" textAnchor="middle" fontSize="13" fill="currentColor">{point.weight_date.slice(0, 7)}</text></g>)}</svg><figcaption className="text-xs text-muted">Oldest se newest · point par date aur weight dekhein.</figcaption></figure></Panel></div>}
  </div>;
}
