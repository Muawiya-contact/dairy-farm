"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CowIcon, MoreVerticalIcon, PencilIcon, PlusIcon, SearchIcon } from "./icons";
import { Body, PageHeader, Panel } from "./ui";
import { useLanguage } from "./LanguageProvider";
import { formatDay, todayPK } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { useFarmAccess } from "@/lib/farm-access";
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
    title: "Nasl Kashi / Animal Breeding Dashboard",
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

function PhaseChip({ phase, count, active, onClick, label }: { phase: BreedingPhase; count: number | null; active: boolean; onClick: () => void; label: string }) {
  return <button type="button" onClick={onClick} aria-pressed={active} className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem ${active ? "border-berseem bg-berseem text-white" : "border-line bg-paper text-ink hover:bg-berseem-soft"}`}><span aria-hidden="true" className={`size-2 rounded-full ${active ? "bg-white" : dotStyle[phase]}`} />{label} <span className="tabular-nums">({count ?? "—"})</span></button>;
}

function dashboardErrorReason(error: unknown, locale: "english" | "roman-urdu") {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/breeding_dashboard|PGRST202|function.*does not exist/i.test(raw)) return locale === "roman-urdu" ? "Server par Breeding Dashboard abhi tayyar nahi hai." : "The Breeding Dashboard is not ready on the server.";
  if (/fetch|network|failed to fetch|timed? out/i.test(raw)) return locale === "roman-urdu" ? "Server se jawab nahi aaya." : "The server did not respond.";
  return friendlyError(error);
}

export default function BreedingDashboard() {
  const { locale, setLocale } = useLanguage();
  const access = useFarmAccess();
  const text = copy(locale);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [phase, setPhase] = useState<BreedingPhase>("all");
  const [species, setSpecies] = useState<BreedingSpecies>("");
  const [method, setMethod] = useState<BreedingMethod>("");
  const [page, setPage] = useState(1);
  const [comingSoon, setComingSoon] = useState<string | null>(null);
  const query = useQuery({ queryKey: ["breeding-dashboard", deferredSearch, phase, species, method, page], queryFn: () => loadBreedingDashboard({ search: deferredSearch, phase, species, method, page, pageSize: PAGE_SIZE }), staleTime: 15_000 });
  useEffect(() => { if (query.error) console.error("Breeding dashboard load failed", query.error); }, [query.error]);
  const data = query.data;
  const labels: Record<BreedingPhase, string> = { all: text.all, open: text.open, ai_done: text.ai_done, pregnant: text.pregnant, dry: text.dry, fresh: text.fresh };
  const rows = data?.rows ?? [];
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return <>
    <Body className="pt-4 lg:pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <nav aria-label="Breadcrumb" className="min-w-0 truncate">Dashboard <span aria-hidden="true">›</span> Breeding &amp; AI <span aria-hidden="true">›</span> <strong className="text-ink">Breeding Dashboard</strong></nav>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-line bg-paper p-1" aria-label="Language">
            <button type="button" onClick={() => void setLocale("english")} aria-pressed={locale === "english"} className={`min-h-8 rounded-full px-3 font-semibold ${locale === "english" ? "bg-ground text-ink" : "text-muted"}`}>English</button>
            <button type="button" onClick={() => void setLocale("roman-urdu")} aria-pressed={locale === "roman-urdu"} className={`min-h-8 rounded-full px-3 font-semibold ${locale === "roman-urdu" ? "bg-ground text-ink" : "text-muted"}`}>Urdu</button>
          </div>
          <span className="rounded-full border border-line bg-paper px-3 py-2">{formatDay(todayPK())}</span>
          <span className="rounded-full border border-line bg-paper px-3 py-2 font-semibold text-ink">{access.name ?? "Farm owner"}</span>
        </div>
      </div>
    </Body>
    <PageHeader title={text.title} sub={text.subtitle} action={<div className="flex w-full flex-wrap justify-start gap-2 xl:w-auto xl:justify-end"><button type="button" onClick={() => setComingSoon(text.setStatus)} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-berseem bg-paper px-4 text-sm font-bold text-berseem focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem">{text.setStatus}</button><button type="button" onClick={() => setComingSoon(text.add)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-berseem px-4 text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem"><PlusIcon width={18} />{text.add}</button></div>} />
    <Body className="space-y-3 pb-8">
      <div aria-label="Breeding status filters" className="flex flex-wrap gap-2">{BREEDING_PHASES.map((value) => <PhaseChip key={value} phase={value} count={query.isLoading || query.isError ? null : data?.counts[value] ?? null} active={phase === value} onClick={() => { setPhase(value); setPage(1); }} label={labels[value]} />)}</div>
      <Panel className="rounded-b-none border-b-0 p-4 sm:p-5">
        <div className="grid gap-3 2xl:grid-cols-[minmax(0,1.5fr)_minmax(12rem,1fr)_minmax(12rem,1fr)_auto] 2xl:items-end">
          <label className="block text-sm font-semibold"><span className="sr-only">{text.search}</span><span className="relative block"><SearchIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" width={19} /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={text.search} className="min-h-12 w-full rounded-xl border border-line bg-paper py-2 pl-10 pr-3 text-base focus:border-berseem focus:outline-none focus:ring-2 focus:ring-berseem-soft" /></span></label>
          <label className="block text-sm font-semibold"><span className="sr-only">{text.species}</span><select value={species} onChange={(event) => { setSpecies(event.target.value as BreedingSpecies); setPage(1); }} className="min-h-12 w-full rounded-xl border border-line bg-paper px-3 text-base focus:border-berseem focus:outline-none focus:ring-2 focus:ring-berseem-soft"><option value="">{text.species}</option><option value="cow">{locale === "roman-urdu" ? "Gaye" : "Cow"}</option><option value="buffalo">{locale === "roman-urdu" ? "Bhains" : "Buffalo"}</option></select></label>
          <label className="block text-sm font-semibold"><span className="sr-only">{text.method}</span><select value={method} onChange={(event) => { setMethod(event.target.value as BreedingMethod); setPage(1); }} className="min-h-12 w-full rounded-xl border border-line bg-paper px-3 text-base focus:border-berseem focus:outline-none focus:ring-2 focus:ring-berseem-soft"><option value="">{text.method}</option><option value="normal">{locale === "roman-urdu" ? "Normal AI" : "Normal AI"}</option><option value="sexed">{locale === "roman-urdu" ? "Sexed semen" : "Sexed semen"}</option><option value="bull">{locale === "roman-urdu" ? "Bull" : "Bull"}</option></select></label>
          <p className="pb-2 text-sm text-muted"><span className="font-semibold text-ink">{text.herd}: {data?.total_herd ?? "—"}</span> · {text.active}: {data?.breeding_active ?? "—"}</p>
        </div>
      </Panel>
      {query.isLoading && <Panel><p role="status" className="text-muted">{locale === "roman-urdu" ? "Breeding dashboard load ho raha hai…" : "Loading breeding dashboard…"}</p></Panel>}
      {query.isError && <Panel><p role="alert" className="text-udhaar">{locale === "roman-urdu" ? "Dashboard load nahi hua: " : "Could not load the dashboard: "}{dashboardErrorReason(query.error, locale)}</p><p className="mt-1 text-sm text-muted">{locale === "roman-urdu" ? "Tafseeli error browser console mein log kar diya gaya hai." : "The full error has been logged in the browser console."}</p><button type="button" onClick={() => void query.refetch()} className="mt-3 min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem">{locale === "roman-urdu" ? "Dobara koshish" : "Try again"}</button></Panel>}
      {!query.isLoading && !query.isError && <section className="overflow-hidden rounded-b-2xl border border-line bg-paper" aria-label={text.title}>
        <div className="hidden grid-cols-[1.15fr_.95fr_.9fr_1.15fr_.8fr_auto] gap-3 border-b border-line bg-ground px-5 py-3 text-xs font-bold uppercase tracking-wide text-muted xl:grid"><span>{text.animal}</span><span>{text.phase}</span><span>{text.last}</span><span>{text.next}</span><span>{text.days}</span><span>{text.actions}</span></div>
        {rows.map((row) => { const tone = breedingDueTone(row.days_left); return <article key={row.animal_id} className="grid gap-2.5 border-b border-line px-4 py-3 last:border-0 xl:grid-cols-[1.15fr_.95fr_.9fr_1.15fr_.8fr_auto] xl:items-center xl:gap-3 xl:px-5">
          <div className="flex min-w-0 items-center gap-2.5"><span aria-label={row.species === "cow" ? "Cow" : "Buffalo"} className={`grid size-10 shrink-0 place-items-center rounded-full text-white ${row.species === "cow" ? "bg-berseem" : "bg-zinc-700"}`}><CowIcon width={21} /></span><div className="min-w-0"><Link href={`/janwar/?id=${row.animal_id}`} className="block truncate font-display text-[15px] font-bold text-ink hover:text-berseem hover:underline">{row.tag}{row.name ? ` · ${row.name}` : ""}</Link><p className="truncate text-xs text-muted">{row.species === "cow" ? (locale === "roman-urdu" ? "Gaye" : "Cow") : (locale === "roman-urdu" ? "Bhains" : "Buffalo")} · {row.breed || "—"}</p></div></div>
          <div><span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${phaseStyle[row.phase]}`}>{labels[row.phase]}</span></div>
          <div><p className="text-sm font-semibold">{row.last_event_date ? formatDay(row.last_event_date) : "—"}</p><p className="text-xs text-muted">{row.last_detail}</p></div>
          <div><p className="text-sm font-semibold">{row.next_event}</p><p className="flex flex-wrap items-center gap-1 text-xs text-muted">{formatDay(row.next_date)} <PencilIcon width={13} aria-label={locale === "roman-urdu" ? "Baad mein edit hoga" : "Will be editable later"} /><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${dueStyle[tone]}`}>{breedingDueLabel(row.days_left)}</span></p></div>
          <p className="text-sm font-medium">{breedingDaysLabel(row)}</p>
          <div className="flex flex-wrap items-center gap-1.5">{(row.phase === "ai_done" || row.phase === "open") && <button type="button" onClick={() => setComingSoon(row.phase === "ai_done" ? text.ultrasound : text.newBreeding)} className="inline-flex min-h-9 items-center rounded-xl bg-berseem px-3 text-xs font-bold text-white">{row.phase === "ai_done" ? text.ultrasound : text.newBreeding}</button>}<button type="button" onClick={() => setComingSoon(text.view)} className="inline-flex min-h-9 items-center rounded-xl border border-line px-3 text-xs font-bold text-berseem">{text.view}</button><button type="button" onClick={() => setComingSoon(locale === "roman-urdu" ? `${row.tag} ki history` : `${row.tag} history`)} aria-label={locale === "roman-urdu" ? `${row.tag} ki history` : `${row.tag} history`} className="grid min-h-9 min-w-9 place-items-center rounded-xl text-muted hover:bg-ground"><MoreVerticalIcon width={18} /></button></div>
        </article>; })}
        {rows.length === 0 && <div className="p-8 text-center text-muted">{text.empty}</div>}
      </section>}
      {!query.isLoading && !query.isError && data && data.total > PAGE_SIZE && <nav aria-label={locale === "roman-urdu" ? "Safhay" : "Pages"} className="flex items-center justify-end gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">{text.previous}</button><span className="text-sm text-muted">{text.page} {page} / {totalPages}</span><button type="button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">{text.nextPage}</button></nav>}
    </Body>
    {comingSoon && <div role="dialog" aria-modal="true" aria-labelledby="breeding-coming-soon" className="fixed inset-0 z-50 grid place-items-center bg-ink/30 p-4"><div className="w-full max-w-md rounded-2xl bg-paper p-6 shadow-xl"><h2 id="breeding-coming-soon" className="font-display text-xl font-bold">{locale === "roman-urdu" ? "Jald aa raha hai" : "Coming soon"}</h2><p className="mt-2 text-muted">{comingSoon} {locale === "roman-urdu" ? "Phase 1 ke baad available hoga." : "will be available after Phase 1."}</p><button type="button" autoFocus onClick={() => setComingSoon(null)} className="mt-5 min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white">{locale === "roman-urdu" ? "Band karein" : "Close"}</button></div></div>}
  </>;
}
