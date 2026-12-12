"use client";

import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CowIcon, MoreVerticalIcon, PencilIcon, PlusIcon, SearchIcon } from "./icons";
import { Body, PageHeader, Panel } from "./ui";
import { useLanguage } from "./LanguageProvider";
import { formatDay } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { BREEDING_PHASES, breedingDaysLabel, breedingDueLabel, breedingDueTone, loadBreedingDashboard, type BreedingMethod, type BreedingPhase, type BreedingSpecies } from "@/lib/breeding-dashboard";

const PAGE_SIZE = 20;

const phaseStyle: Record<Exclude<BreedingPhase, "all">, string> = {
  open: "bg-amber-100 text-amber-900", ai_done: "bg-blue-100 text-blue-900", pregnant: "bg-emerald-100 text-emerald-900",
  dry: "bg-orange-100 text-orange-900", fresh: "bg-violet-100 text-violet-900",
};
const dueStyle = { late: "bg-red-100 text-red-800", soon: "bg-amber-100 text-amber-900", later: "bg-blue-100 text-blue-900" };
const dotStyle: Record<BreedingPhase, string> = { all: "bg-berseem", open: "bg-amber-500", ai_done: "bg-blue-600", pregnant: "bg-emerald-700", dry: "bg-orange-700", fresh: "bg-violet-600" };

function copy(locale: "english" | "roman-urdu") {
  const urdu = locale === "roman-urdu";
  return {
    title: urdu ? "Nasl Kashi / Animal Breeding Dashboard" : "Animal Breeding Dashboard",
    subtitle: urdu ? "Gaye aur bhains ki breeding, ultrasound aur alerts ek jagah" : "Cow and buffalo breeding, ultrasound, and alerts in one place",
    setStatus: urdu ? "Set Existing / Purana Status" : "Set existing status",
    add: urdu ? "New Breeding Entry" : "New breeding entry",
    all: urdu ? "Sab" : "All", open: urdu ? "Open / Khali" : "Open", ai_done: urdu ? "AI Done / Intezar" : "AI done", pregnant: urdu ? "Pregnant / Gabhan" : "Pregnant", dry: urdu ? "Dry / Khushk" : "Dry", fresh: urdu ? "Fresh / Doodh Wale" : "Fresh",
    search: urdu ? "Tag, nasl ya status dhoondein" : "Search tag, breed, or status",
    species: urdu ? "Janwar: sab qismein" : "Animal: all species", method: urdu ? "Breeding method: sab" : "Breeding method: all",
    herd: urdu ? "Total herd" : "Total herd", active: urdu ? "Breeding active" : "Breeding active",
    animal: urdu ? "Janwar" : "Animal", phase: urdu ? "Maujooda marhala" : "Current phase", last: urdu ? "Aakhri event" : "Last event", next: urdu ? "Agla event" : "Next event", days: urdu ? "Marhalay ke din" : "Days in phase", actions: urdu ? "Actions" : "Actions",
    ultrasound: urdu ? "Record Ultrasound" : "Record ultrasound", newBreeding: urdu ? "New Breeding" : "New breeding", view: urdu ? "Dekhein" : "View", previous: urdu ? "Pichla" : "Previous", nextPage: urdu ? "Agla" : "Next", page: urdu ? "Safha" : "Page",
    empty: urdu ? "Is filter mein koi active breeding animal nahi." : "No active breeding animals match this filter.",
  };
}

function PhaseChip({ phase, count, active, onClick, label }: { phase: BreedingPhase; count: number; active: boolean; onClick: () => void; label: string }) {
  return <button type="button" onClick={onClick} aria-pressed={active} className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem ${active ? "border-berseem bg-berseem text-white" : "border-line bg-paper text-ink hover:bg-berseem-soft"}`}><span aria-hidden="true" className={`size-2 rounded-full ${active ? "bg-white" : dotStyle[phase]}`} />{label} <span className="tabular-nums">({count})</span></button>;
}

export default function BreedingDashboard() {
  const { locale } = useLanguage();
  const text = copy(locale);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [phase, setPhase] = useState<BreedingPhase>("all");
  const [species, setSpecies] = useState<BreedingSpecies>("");
  const [method, setMethod] = useState<BreedingMethod>("");
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ["breeding-dashboard", deferredSearch, phase, species, method, page], queryFn: () => loadBreedingDashboard({ search: deferredSearch, phase, species, method, page, pageSize: PAGE_SIZE }), staleTime: 15_000 });
  const data = query.data;
  const labels: Record<BreedingPhase, string> = { all: text.all, open: text.open, ai_done: text.ai_done, pregnant: text.pregnant, dry: text.dry, fresh: text.fresh };
  const rows = data?.rows ?? [];
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return <>
    <PageHeader title={text.title} sub={text.subtitle} action={<div className="flex flex-wrap justify-end gap-2"><Link href="/breeding/status/" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-berseem bg-paper px-4 text-sm font-bold text-berseem focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem">{text.setStatus}</Link><Link href="/breeding/new/" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-berseem px-4 text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem"><PlusIcon width={18} />{text.add}</Link></div>} />
    <Body className="space-y-4 pb-8">
      <div aria-label="Breeding status filters" className="flex flex-wrap gap-2">{BREEDING_PHASES.map((value) => <PhaseChip key={value} phase={value} count={data?.counts[value] ?? 0} active={phase === value} onClick={() => { setPhase(value); setPage(1); }} label={labels[value]} />)}</div>
      <Panel>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(12rem,1fr)_minmax(12rem,1fr)_auto] lg:items-end">
          <label className="block text-sm font-semibold"><span className="sr-only">{text.search}</span><span className="relative block"><SearchIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" width={19} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={text.search} className="min-h-12 w-full rounded-xl border border-line bg-paper py-2 pl-10 pr-3 text-base focus:border-berseem focus:outline-none focus:ring-2 focus:ring-berseem-soft" /></span></label>
          <label className="block text-sm font-semibold"><span className="sr-only">{text.species}</span><select value={species} onChange={(event) => { setSpecies(event.target.value as BreedingSpecies); setPage(1); }} className="min-h-12 w-full rounded-xl border border-line bg-paper px-3 text-base focus:border-berseem focus:outline-none focus:ring-2 focus:ring-berseem-soft"><option value="">{text.species}</option><option value="cow">{locale === "roman-urdu" ? "Gaye" : "Cow"}</option><option value="buffalo">{locale === "roman-urdu" ? "Bhains" : "Buffalo"}</option></select></label>
          <label className="block text-sm font-semibold"><span className="sr-only">{text.method}</span><select value={method} onChange={(event) => { setMethod(event.target.value as BreedingMethod); setPage(1); }} className="min-h-12 w-full rounded-xl border border-line bg-paper px-3 text-base focus:border-berseem focus:outline-none focus:ring-2 focus:ring-berseem-soft"><option value="">{text.method}</option><option value="normal">{locale === "roman-urdu" ? "Normal AI" : "Normal AI"}</option><option value="sexed">{locale === "roman-urdu" ? "Sexed semen" : "Sexed semen"}</option><option value="bull">{locale === "roman-urdu" ? "Bull" : "Bull"}</option></select></label>
          <p className="pb-2 text-sm text-muted"><span className="font-semibold text-ink">{text.herd}: {data?.total_herd ?? "—"}</span> · {text.active}: {data?.breeding_active ?? "—"}</p>
        </div>
      </Panel>
      {query.isLoading && <Panel><p role="status" className="text-muted">{locale === "roman-urdu" ? "Breeding dashboard load ho raha hai…" : "Loading breeding dashboard…"}</p></Panel>}
      {query.isError && <Panel><p role="alert" className="text-udhaar">{locale === "roman-urdu" ? "Dashboard load nahi hua: " : "Could not load the dashboard: "}{friendlyError(query.error)}</p><button type="button" onClick={() => void query.refetch()} className="mt-3 min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem">{locale === "roman-urdu" ? "Dobara koshish" : "Try again"}</button></Panel>}
      {!query.isLoading && !query.isError && <section className="overflow-hidden rounded-2xl border border-line bg-paper" aria-label={text.title}>
        <div className="hidden min-w-[1000px] grid-cols-[1.2fr_1fr_1fr_1.25fr_1fr_auto] gap-4 border-b border-line bg-ground px-5 py-4 text-xs font-bold uppercase tracking-wide text-muted lg:grid"><span>{text.animal}</span><span>{text.phase}</span><span>{text.last}</span><span>{text.next}</span><span>{text.days}</span><span>{text.actions}</span></div>
        {rows.map((row) => { const tone = breedingDueTone(row.days_left); return <article key={row.animal_id} className="grid gap-3 border-b border-line px-4 py-4 last:border-0 lg:grid-cols-[1.2fr_1fr_1fr_1.25fr_1fr_auto] lg:items-center lg:gap-4 lg:px-5">
          <div className="flex min-w-0 items-center gap-3"><span aria-label={row.species === "cow" ? "Cow" : "Buffalo"} className={`grid size-11 shrink-0 place-items-center rounded-full text-white ${row.species === "cow" ? "bg-berseem" : "bg-zinc-700"}`}><CowIcon width={23} /></span><div className="min-w-0"><Link href={`/janwar/?id=${row.animal_id}`} className="block truncate font-display text-base font-bold text-ink hover:text-berseem hover:underline">{row.tag}{row.name ? ` · ${row.name}` : ""}</Link><p className="truncate text-sm text-muted">{row.species === "cow" ? (locale === "roman-urdu" ? "Gaye" : "Cow") : (locale === "roman-urdu" ? "Bhains" : "Buffalo")} · {row.breed || "—"}</p></div></div>
          <div><span className={`inline-flex rounded-full px-3 py-1 text-sm font-bold ${phaseStyle[row.phase]}`}>{labels[row.phase]}</span></div>
          <div><p className="font-semibold">{row.last_event_date ? formatDay(row.last_event_date) : "—"}</p><p className="text-sm text-muted">{row.last_detail}</p></div>
          <div><p className="font-semibold">{row.next_event}</p><p className="flex flex-wrap items-center gap-1 text-sm text-muted">{formatDay(row.next_date)} <PencilIcon width={14} aria-label={locale === "roman-urdu" ? "Baad mein edit hoga" : "Will be editable later"} /><span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${dueStyle[tone]}`}>{breedingDueLabel(row.days_left)}</span></p></div>
          <p className="font-medium">{breedingDaysLabel(row)}</p>
          <div className="flex flex-wrap items-center gap-2">{(row.phase === "ai_done" || row.phase === "open") && <Link href="/breeding/new/" className="inline-flex min-h-10 items-center rounded-xl bg-berseem px-3 text-sm font-bold text-white">{row.phase === "ai_done" ? text.ultrasound : text.newBreeding}</Link>}<Link href={`/janwar/?id=${row.animal_id}`} className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm font-bold text-berseem">{text.view}</Link><Link href="/breeding/history/" aria-label={locale === "roman-urdu" ? `${row.tag} ki history` : `${row.tag} history`} className="grid min-h-10 min-w-10 place-items-center rounded-xl text-muted hover:bg-ground"><MoreVerticalIcon width={19} /></Link></div>
        </article>; })}
        {rows.length === 0 && <div className="p-8 text-center text-muted">{text.empty}</div>}
      </section>}
      {!query.isLoading && !query.isError && data && data.total > PAGE_SIZE && <nav aria-label={locale === "roman-urdu" ? "Safhay" : "Pages"} className="flex items-center justify-end gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">{text.previous}</button><span className="text-sm text-muted">{text.page} {page} / {totalPages}</span><button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">{text.nextPage}</button></nav>}
    </Body>
  </>;
}
