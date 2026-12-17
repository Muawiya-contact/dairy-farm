"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { longDate } from "@/lib/farm-data";
import { filterAnimalTimeline, pageAnimalTimeline, type TimelineItem, type TimelineRange, type TimelineSource, type UpcomingItem } from "@/lib/animal-timeline";

const sources: { id: TimelineSource | "all"; label: string }[] = [
  { id: "all", label: "All" }, { id: "breeding", label: "Breeding" }, { id: "milk", label: "Milk" }, { id: "weight", label: "Weight" }, { id: "health", label: "Health" }, { id: "farm", label: "Farm" }, { id: "notes", label: "Notes" },
];
const sourceStyle: Record<TimelineSource, string> = {
  breeding: "bg-green-100 text-green-900", milk: "bg-blue-100 text-blue-900", weight: "bg-orange-100 text-orange-900",
  health: "bg-red-100 text-red-900", farm: "bg-stone-100 text-stone-800", notes: "bg-yellow-100 text-yellow-900",
};
const sourceLabel: Record<TimelineSource, string> = { breeding: "Breeding", milk: "Milk", weight: "Weight", health: "Health", farm: "Farm", notes: "Notes" };
const daysLabel = (item: UpcomingItem) => item.daysLeft < 0 ? `${Math.abs(item.daysLeft)} din late` : item.daysLeft === 0 ? "Aaj" : `${item.daysLeft} din baad`;
const daysStyle = (item: UpcomingItem) => item.daysLeft < 0 ? "bg-red-100 text-red-800" : item.daysLeft <= 3 ? "bg-yellow-100 text-yellow-900" : item.daysLeft <= 14 ? "bg-orange-100 text-orange-900" : "bg-blue-100 text-blue-900";

export default function AnimalEventsTab({ items, upcoming, today, onEditFarm }: { items: TimelineItem[]; upcoming: UpcomingItem[]; today: string; onEditFarm: () => void }) {
  const [source, setSource] = useState<TimelineSource | "all">("all");
  const [range, setRange] = useState<TimelineRange>("90");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState(today);
  const [page, setPage] = useState(1);
  const history = useMemo(() => filterAnimalTimeline(items, source, range, today, customFrom, customTo), [items, source, range, today, customFrom, customTo]);
  const visible = pageAnimalTimeline(history, page);
  const upcomingFiltered = upcoming.filter((item) => source === "all" || item.source === source);
  return <div className="space-y-3">
    {!!upcomingFiltered.length && <section className="rounded-xl border border-amber-200 bg-[#fffaf0] p-3 sm:p-4" aria-labelledby="upcoming-title">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 id="upcoming-title" className="font-display text-lg font-bold">Aane wale / Upcoming</h2></div>
      <ul className="divide-y divide-amber-100">{upcomingFiltered.map((item) => <li key={item.id} className="grid gap-2 py-2 sm:grid-cols-[8rem_6rem_minmax(0,1fr)_auto_auto] sm:items-center">
        <time className="text-sm text-muted">{longDate(item.date)}</time><span className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${sourceStyle[item.source]}`}>{sourceLabel[item.source]}</span><div><strong>{item.title}</strong><p className="text-sm text-muted">{item.detail}</p></div>
        <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${daysStyle(item)}`}>{daysLabel(item)}</span><Link href={item.actionUrl} className="min-h-9 rounded-lg border border-line bg-paper px-3 py-1.5 text-center text-sm font-semibold text-berseem">{item.actionLabel}</Link>
      </li>)}</ul>
    </section>}
    <section className="rounded-xl border border-line bg-paper p-3 sm:p-4" aria-labelledby="history-title">
      <div className="mb-3 flex flex-wrap items-center gap-1.5"><h2 id="history-title" className="mr-auto font-display text-lg font-bold">Events / History</h2><div className="flex flex-wrap gap-1.5" aria-label="Event source filters">{sources.map((item) => <button key={item.id} type="button" aria-pressed={source === item.id} onClick={() => { setSource(item.id); setPage(1); }} className={`min-h-9 rounded-full border px-3 text-sm font-semibold ${source === item.id ? "border-berseem bg-berseem text-white" : "border-line text-muted hover:bg-ground"}`}>{item.label}</button>)}</div><label className="grid gap-1 text-xs font-semibold text-muted">Muddat<select aria-label="History date range" value={range} onChange={(event) => { setRange(event.target.value as TimelineRange); setPage(1); }} className="min-h-9 rounded-lg border border-line bg-paper px-2 text-sm text-ink"><option value="30">Last 30 din</option><option value="90">Last 90 din</option><option value="365">Last 1 saal</option><option value="all">All time</option><option value="custom">Custom</option></select></label></div>
      {range === "custom" && <div className="mb-3 flex flex-wrap gap-2"><label className="grid gap-1 text-xs font-semibold">From<input aria-label="Custom history from" type="date" value={customFrom} max={customTo || today} onChange={(event) => { setCustomFrom(event.target.value); setPage(1); }} className="min-h-9 rounded-lg border border-line px-2" /></label><label className="grid gap-1 text-xs font-semibold">To<input aria-label="Custom history to" type="date" value={customTo} max={today} min={customFrom || undefined} onChange={(event) => { setCustomTo(event.target.value); setPage(1); }} className="min-h-9 rounded-lg border border-line px-2" /></label></div>}
      <ol className="divide-y divide-line">{visible.items.map((item) => <li key={item.id} className="grid gap-2 py-3 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-center">
        <time className="text-sm text-muted">{longDate(item.date)}</time><div><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${sourceStyle[item.source]}`}>{sourceLabel[item.source]}</span><strong>{item.title}</strong></div><p className="mt-0.5 text-sm text-muted">{item.detail || "--"}</p></div>
        {item.editable ? <button type="button" onClick={onEditFarm} className="min-h-9 rounded-lg border border-line px-3 text-sm font-semibold text-berseem">Edit</button> : <Link href={item.actionUrl} className="min-h-9 rounded-lg border border-line px-3 py-1.5 text-center text-sm font-semibold text-berseem">{item.actionLabel}</Link>}
      </li>)}{!visible.items.length && <li className="py-6 text-center text-muted">Abhi koi event nahi</li>}</ol>
      {visible.hasMore && <button type="button" onClick={() => setPage((value) => value + 1)} className="mt-3 min-h-10 w-full rounded-lg border border-line font-semibold text-berseem">Load more</button>}
    </section>
  </div>;
}
