"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BabyIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "./icons";
import { Body, PageHeader, Panel } from "./ui";
import { FarmLoading } from "./FarmDashboard";
import { useFarmData } from "@/lib/farm-data";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { formatDay } from "@/lib/dates";
import BreedingActionDrawer from "./BreedingActionDrawer";
import type { BreedingDashboardRow } from "@/lib/breeding-dashboard";

type Kind = "ultrasound" | "checkup" | "dry_off" | "calving" | "reminder";
type Filter = "all" | Exclude<Kind, "reminder">;
type Animal = { id: string; tag: string; name: string | null; species: "cow" | "buffalo"; breed: string | null; photo_path: string | null; sex: string; category: string; life_status: string; arrival_date: string | null; };
type Cycle = { id: string; animal_id: string; service_date: string; status: string; method: string; semen_type: string; semen_name: string | null; ultrasound_date: string | null; ultrasound_due: string; ultrasound_due_override: string | null; checkup_date: string | null; checkup_due: string; checkup_due_override: string | null; dry_off_date: string | null; dry_off_due: string; dry_off_due_override: string | null; calving_due: string; calving_due_override: string | null; };
type Existing = { id: string; animal_id: string; status: string; service_date: string | null; last_calving_date: string | null; semen_detail: string | null; ultrasound_date: string | null; ultrasound_due: string | null; ultrasound_due_override: string | null; checkup_date: string | null; checkup_due: string | null; checkup_due_override: string | null; dry_off_date: string | null; dry_off_due: string | null; dry_off_due_override: string | null; calving_due: string | null; calving_due_override: string | null; };
type SpeciesRule = { species: "cow" | "buffalo"; ultrasound_days: number; checkup_days: number; dry_off_days: number; calving_days: number; reminder_days: number; calving_reminder_days: number; };
type Reminder = { id: string; animal_id: string; reminder_date: string; note: string; done_at: string | null; };
type CalendarEvent = { id: string; kind: Kind; date: string; animalId: string; tag: string; species: "cow" | "buffalo"; name: string | null; detail: string; source: "cycle" | "existing" | "reminder"; recordId: string | null; existing: boolean; note?: string; daysLeft: number; };

const kindLabel: Record<Kind, string> = { ultrasound: "Ultrasound", checkup: "Checkup", dry_off: "Khushk", calving: "Paidaish", reminder: "Reminder" };
const eventTone: Record<Kind, string> = { ultrasound: "border-blue-600 bg-blue-50 text-blue-900", checkup: "border-violet-600 bg-violet-50 text-violet-900", dry_off: "border-orange-700 bg-orange-50 text-orange-950", calving: "border-emerald-700 bg-emerald-50 text-emerald-950", reminder: "border-slate-500 bg-slate-50 text-slate-900" };
const alertTone: Record<Kind, string> = { ultrasound: "border-blue-600 bg-blue-50/70", checkup: "border-violet-600 bg-violet-50/70", dry_off: "border-orange-700 bg-orange-50/70", calving: "border-emerald-700 bg-emerald-50/70", reminder: "border-slate-500 bg-slate-50/70" };
const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const shiftMonth = (value: string, delta: number) => { const d = new Date(`${value}T12:00:00`); d.setMonth(d.getMonth() + delta); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; };
const dayText = (value: string) => formatDay(value);

async function loadCalendarData() {
  const [animals, cycles, existing, rules, reminders] = await Promise.all([
    getSupabase().from("animals").select("id,tag,name,species,breed,photo_path,sex,category,life_status,arrival_date").eq("life_status", "active").eq("sex", "female").neq("category", "calf").order("tag"),
    getSupabase().from("inseminations").select("id,animal_id,service_date,status,method,semen_type,semen_name,ultrasound_date,ultrasound_due,ultrasound_due_override,checkup_date,checkup_due,checkup_due_override,dry_off_date,dry_off_due,dry_off_due_override,calving_due,calving_due_override").in("status", ["pending", "pregnant"]),
    getSupabase().from("breeding_existing_status").select("id,animal_id,status,service_date,last_calving_date,semen_detail,ultrasound_date,ultrasound_due,ultrasound_due_override,checkup_date,checkup_due,checkup_due_override,dry_off_date,dry_off_due,dry_off_due_override,calving_due,calving_due_override").eq("is_current", true),
    getSupabase().from("breeding_species_settings").select("species,ultrasound_days,checkup_days,dry_off_days,calving_days,reminder_days,calving_reminder_days"),
    getSupabase().from("breeding_custom_reminders").select("id,animal_id,reminder_date,note,done_at").is("done_at", null),
  ]);
  for (const result of [animals, cycles, existing, rules, reminders]) if (result.error) throw result.error;
  return { animals: (animals.data ?? []) as Animal[], cycles: (cycles.data ?? []) as Cycle[], existing: (existing.data ?? []) as Existing[], rules: (rules.data ?? []) as SpeciesRule[], reminders: (reminders.data ?? []) as Reminder[] };
}

function buildEvents(data: Awaited<ReturnType<typeof loadCalendarData>>, today: string): CalendarEvent[] {
  const animalMap = new Map(data.animals.map((animal) => [animal.id, animal]));
  const ruleMap = new Map(data.rules.map((rule) => [rule.species, rule]));
  const events: CalendarEvent[] = [];
  const add = (animal: Animal, source: "cycle" | "existing", recordId: string, existing: boolean, kind: Kind, date: string | null, origin: string) => {
    if (!date) return;
    const rule = ruleMap.get(animal.species);
    const offset = kind === "ultrasound" ? rule?.ultrasound_days : kind === "checkup" ? rule?.checkup_days : kind === "dry_off" ? rule?.dry_off_days : rule?.calving_days;
    const daysLeft = Math.round((new Date(`${date}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000);
    // Set Existing Status is onboarding data. Historical due dates from that snapshot
    // must never be surfaced as stale calendar tasks or alerts.
    if (source === "existing" && daysLeft < 0) return;
    events.push({ id: `${source}-${recordId}-${kind}`, kind, date, animalId: animal.id, tag: animal.tag, species: animal.species, name: animal.name, detail: `${origin}${offset ? ` (+${offset} din)` : ""}`, source, recordId, existing, daysLeft });
  };
  for (const cycle of data.cycles) {
    const animal = animalMap.get(cycle.animal_id); if (!animal) continue;
    if (cycle.status === "pending") add(animal, "cycle", cycle.id, false, "ultrasound", cycle.ultrasound_due_override ?? cycle.ultrasound_due, "AI date");
    else if (cycle.status === "pregnant") {
      if (!cycle.checkup_date) add(animal, "cycle", cycle.id, false, "checkup", cycle.checkup_due_override ?? cycle.checkup_due, "AI date");
      else if (!cycle.dry_off_date) add(animal, "cycle", cycle.id, false, "dry_off", cycle.dry_off_due_override ?? cycle.dry_off_due, "AI date");
      const calvingDate = cycle.calving_due_override ?? cycle.calving_due;
      if (calvingDate <= today && cycle.status === "pregnant") add(animal, "cycle", cycle.id, false, "calving", calvingDate, "AI date");
      else if (cycle.dry_off_date && calvingDate) add(animal, "cycle", cycle.id, false, "calving", calvingDate, "AI date");
    }
  }
  for (const row of data.existing) {
    const animal = animalMap.get(row.animal_id); if (!animal) continue;
    if (row.status === "ai_done") add(animal, "existing", row.id, true, "ultrasound", row.ultrasound_due_override ?? row.ultrasound_due, "AI date");
    if (row.status === "pregnant") {
      if (!row.checkup_date) add(animal, "existing", row.id, true, "checkup", row.checkup_due_override ?? row.checkup_due, "AI date");
      else if (!row.dry_off_date) add(animal, "existing", row.id, true, "dry_off", row.dry_off_due_override ?? row.dry_off_due, "AI date");
      if (row.dry_off_date && row.calving_due_override) add(animal, "existing", row.id, true, "calving", row.calving_due_override, "AI date");
    }
    if (row.status === "dry") add(animal, "existing", row.id, true, "calving", row.calving_due_override ?? row.calving_due, "AI date");
  }
  for (const reminder of data.reminders) {
    const animal = animalMap.get(reminder.animal_id); if (!animal) continue;
    events.push({ id: `reminder-${reminder.id}`, kind: "reminder", date: reminder.reminder_date, animalId: animal.id, tag: animal.tag, species: animal.species, name: animal.name, detail: reminder.note, source: "reminder", recordId: reminder.id, existing: false, note: reminder.note, daysLeft: Math.round((new Date(`${reminder.reminder_date}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000) });
  }
  return events;
}

function monthDays(month: string) {
  const first = new Date(`${month}T12:00:00`);
  const offset = (first.getDay() + 6) % 7;
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((offset + count) / 7) * 7;
  return Array.from({ length: cells }, (_, index) => { const day = new Date(first); day.setDate(index - offset + 1); return day; });
}

function urgency(event: CalendarEvent) {
  if (event.daysLeft < 0) return `${Math.abs(event.daysLeft)} din late`;
  if (event.daysLeft === 0) return "Aaj";
  if (event.daysLeft === 1) return "Kal";
  return `${event.daysLeft} din baad`;
}

function toDashboardRow(event: CalendarEvent): BreedingDashboardRow {
  return { animal_id: event.animalId, tag: event.tag, name: event.name, species: event.species, breed: null, photo_path: null,
    phase: event.kind === "ultrasound" ? "ai_done" : event.kind === "calving" ? "dry" : "pregnant",
    breeding_id: event.recordId, existing_status: event.existing, last_event_date: null, last_detail: "AI", next_event: kindLabel[event.kind], next_date: event.date, days_in_phase: 0, days_left: event.daysLeft, calving_overdue: event.kind === "calving" && event.daysLeft < -15 };
}

function ReminderDialog({ today, animals, initial, onClose, onSaved }: { today: string; animals: Animal[]; initial?: CalendarEvent; onClose: () => void; onSaved: () => void }) {
  const client = useQueryClient();
  const [animalId, setAnimalId] = useState(initial?.animalId ?? "");
  const [date, setDate] = useState(initial?.date ?? today);
  const [note, setNote] = useState(initial?.note ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError("");
    if (!animalId || !date || !note.trim() || note.trim().length > 240) { setError("Animal, tareekh aur 1–240 huroof ka note zaroori hai."); return; }
    setSaving(true);
    try {
      const { error: problem } = await getSupabase().rpc("save_breeding_reminder" as never, { p_reminder_id: initial?.recordId ?? null, p_animal_id: animalId, p_reminder_date: date, p_note: note.trim() } as never);
      if (problem) throw problem;
      await client.invalidateQueries({ queryKey: ["breeding-calendar"] }); onSaved(); onClose();
    } catch (problem) { setError(friendlyError(problem)); }
    finally { setSaving(false); }
  };
  return <div className="fixed inset-0 z-[70] flex justify-end bg-ink/40" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}><section role="dialog" aria-modal="true" aria-labelledby="reminder-heading" className="flex h-full w-full max-w-xl flex-col bg-paper shadow-2xl">
    <header className="border-b border-line px-5 py-5 sm:px-8"><h2 id="reminder-heading" className="font-display text-2xl font-bold">{initial ? "Custom Reminder edit karein" : "Add Custom Reminder"}</h2><p className="mt-1 text-muted">Janwar, tareekh aur chhota note chunein.</p></header>
    <form id="reminder-form" onSubmit={(event) => void save(event)} className="flex-1 space-y-5 overflow-y-auto px-5 py-6 sm:px-8">
      <label className="block font-semibold">Animal *<select required value={animalId} onChange={(event) => setAnimalId(event.target.value)} className="mt-1 min-h-12 w-full rounded-xl border border-line bg-paper px-3"><option value="">Animal chunein</option>{animals.map((animal) => <option key={animal.id} value={animal.id}>Tag #{animal.tag}{animal.name ? ` · ${animal.name}` : ""} ({animal.species === "cow" ? "Cow" : "Buffalo"})</option>)}</select></label>
      <label className="block font-semibold">Tareekh *<input required type="date" min={animals.find((animal) => animal.id === animalId)?.arrival_date ?? undefined} value={date} onChange={(event) => setDate(event.target.value)} className="mt-1 min-h-12 w-full rounded-xl border border-line bg-paper px-3" /></label>
      <label className="block font-semibold">Note *<textarea required maxLength={240} rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Misal: Dr. ko phone karna" className="mt-1 w-full rounded-xl border border-line bg-paper p-3" /><span className="text-xs text-muted">{note.length}/240</span></label>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </form>
    <footer className="flex justify-end gap-3 border-t border-line px-5 py-4 sm:px-8"><button type="button" onClick={onClose} disabled={saving} className="min-h-12 rounded-xl border border-berseem px-5 font-bold text-berseem">Cancel</button><button form="reminder-form" disabled={saving || !animals.length} className="min-h-12 rounded-xl bg-berseem px-5 font-bold text-white">{saving ? "Saving…" : "Save Reminder"}</button></footer>
  </section></div>;
}

export default function BreedingCalendar() {
  const farm = useFarmData("breeding");
  const client = useQueryClient();
  const [month, setMonth] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderEdit, setReminderEdit] = useState<CalendarEvent | undefined>();
  const [reschedule, setReschedule] = useState<CalendarEvent | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const today = farm.data?.today ?? "";
  const displayedMonth = month || (today ? `${today.slice(0, 7)}-01` : "");
  const query = useQuery({ queryKey: ["breeding-calendar", today], queryFn: loadCalendarData, enabled: Boolean(today), staleTime: 15_000 });
  const events = useMemo(() => query.data && today ? buildEvents(query.data, today) : [], [query.data, today]);
  const eventsInMonth = useMemo(() => events.filter((event) => event.date.startsWith(displayedMonth.slice(0, 7))), [events, displayedMonth]);
  const visibleEvents = eventsInMonth.filter((event) => filter === "all" || event.kind === filter);
  const eventGroups = useMemo(() => { const map = new Map<string, CalendarEvent[]>(); for (const event of visibleEvents) map.set(event.date, [...(map.get(event.date) ?? []), event]); return map; }, [visibleEvents]);
  const cells = displayedMonth ? monthDays(displayedMonth) : [];
  const allAlerts = events.filter((event) => {
    if (event.source === "existing" && event.daysLeft < 0) return false;
    const settings = query.data?.rules.find((item) => item.species === event.species);
    const window = event.kind === "calving" ? settings?.calving_reminder_days ?? 30 : settings?.reminder_days ?? 7;
    return event.daysLeft <= window;
  }).sort((a, b) => a.daysLeft - b.daysLeft || a.date.localeCompare(b.date) || a.tag.localeCompare(b.tag));
  const countFor = (kind: Filter) => kind === "all" ? eventsInMonth.length : eventsInMonth.filter((event) => event.kind === kind).length;

  const finishReminder = async (event: CalendarEvent) => {
    if (!event.recordId) return;
    setBusyId(event.id); setError("");
    try { const { error: problem } = await getSupabase().rpc("complete_breeding_reminder" as never, { p_reminder_id: event.recordId } as never); if (problem) throw problem; await client.invalidateQueries({ queryKey: ["breeding-calendar"] }); }
    catch (problem) { setError(friendlyError(problem)); }
    finally { setBusyId(""); }
  };
  const saveReschedule = async (event: CalendarEvent) => {
    if (!rescheduleDate) { setError("Nayi tareekh chunein."); return; }
    setBusyId(event.id); setError("");
    try {
      if (event.source === "reminder" && event.recordId) {
        const { error: problem } = await getSupabase().rpc("save_breeding_reminder" as never, { p_reminder_id: event.recordId, p_animal_id: event.animalId, p_reminder_date: rescheduleDate, p_note: event.note ?? event.detail } as never); if (problem) throw problem;
      } else {
        const { error: problem } = await getSupabase().rpc("reschedule_breeding_event" as never, { p_animal_id: event.animalId, p_kind: event.kind, p_due_date: rescheduleDate } as never); if (problem) throw problem;
      }
      await client.invalidateQueries({ queryKey: ["breeding-calendar"] }); await client.invalidateQueries({ queryKey: ["breeding-dashboard"] }); setReschedule(null);
    } catch (problem) { setError(friendlyError(problem)); }
    finally { setBusyId(""); }
  };
  if (!farm.data || query.isLoading) return <><PageHeader title="Breeding Calendar & Daily Alerts" sub="Agle 7 dinon ke zaroori kaam aur mahana calendar" /><Body><FarmLoading error={farm.error ?? query.error} retry={() => { void farm.refetch(); void query.refetch(); }} /></Body></>;
  if (query.isError) return <><PageHeader title="Breeding Calendar & Daily Alerts" sub="Agle 7 dinon ke zaroori kaam aur mahana calendar" /><Body><Panel><p role="alert" className="text-udhaar">Calendar load nahi hua: {friendlyError(query.error)}</p><button onClick={() => void query.refetch()} className="mt-3 min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem">Dobara koshish</button></Panel></Body></>;

  return <><PageHeader title="Breeding Calendar & Daily Alerts" sub="Agle 7 dinon ke zaroori kaam aur mahana calendar" action={<div className="flex flex-wrap gap-2"><button type="button" onClick={() => setReminderOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-berseem px-4 font-bold text-berseem"><PlusIcon width={18} />Add Custom Reminder</button><Link href="/breeding/new/" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-berseem px-4 font-bold text-white"><PlusIcon width={18} />New Breeding Entry</Link></div>} />
    <Body className="pb-8"><div className="grid items-stretch gap-4 xl:grid-cols-[1.15fr_.85fr]">
      <Panel className="min-w-0 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-bold">Mahana Calendar / {new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(`${displayedMonth}T12:00:00`))}</h2><div className="inline-flex items-center gap-1 rounded-full border border-line px-2"><button type="button" aria-label="Pichla mahina" onClick={() => setMonth(shiftMonth(displayedMonth,-1))} className="grid min-h-10 min-w-9 place-items-center rounded-full hover:bg-ground"><ChevronLeftIcon width={17} /></button><span className="px-1 font-semibold">{new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(`${displayedMonth}T12:00:00`))}</span><button type="button" aria-label="Agla mahina" onClick={() => setMonth(shiftMonth(displayedMonth,1))} className="grid min-h-10 min-w-9 place-items-center rounded-full hover:bg-ground"><ChevronRightIcon width={17} /></button></div></div>
        <div className="mt-4 flex max-w-full flex-wrap gap-2">{(["all","ultrasound","checkup","dry_off","calving"] as Filter[]).map((kind) => <button key={kind} type="button" aria-pressed={filter===kind} onClick={() => setFilter(kind)} className={`min-h-10 rounded-full border px-3 text-sm font-bold ${filter===kind ? "border-ink bg-ink text-white" : "border-line bg-paper"}`}><span aria-hidden className={`mr-2 inline-block size-2.5 rounded-full ${kind==="all"?"bg-ink":kind==="ultrasound"?"bg-blue-600":kind==="checkup"?"bg-violet-600":kind==="dry_off"?"bg-orange-700":"bg-emerald-700"}`} />{kind === "all" ? "All" : kindLabel[kind]} ({countFor(kind)})</button>)}</div>
        <div className="mt-4 grid grid-cols-7 overflow-hidden rounded-2xl border border-line"><div className="col-span-7 grid grid-cols-7 border-b border-line bg-ground text-center text-xs font-bold text-muted sm:text-sm">{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((day) => <div key={day} className="py-2">{day}</div>)}</div>{cells.map((date) => { const key=isoDay(date);const inMonth=key.slice(0,7)===displayedMonth.slice(0,7);const isToday=key===today;const dayEvents=eventGroups.get(key)??[];return <div key={key} className={`min-h-24 min-w-0 border-b border-r border-line p-1.5 sm:min-h-32 sm:p-2 ${inMonth?"bg-paper":"bg-ground/60 text-muted"} ${isToday?"ring-2 ring-inset ring-berseem":""}`}><div className="flex items-center gap-1 text-sm font-semibold">{date.getDate()}{isToday&&<span className="rounded-full bg-berseem-soft px-2 py-0.5 text-[10px] font-bold text-berseem">Aaj</span>}</div><div className="mt-1 space-y-1">{dayEvents.slice(0,3).map((event) => <button key={event.id} type="button" onClick={() => event.source==="reminder" ? (setReminderEdit(event),setReminderOpen(true)) : setSelected(event)} title={`${event.tag} ${kindLabel[event.kind]} · ${event.detail}`} className={`block w-full truncate rounded-full border-l-4 px-1.5 py-1 text-left text-[10px] font-bold sm:text-xs ${event.daysLeft<0?"border-red-600 bg-red-100 text-red-900":eventTone[event.kind]}`}>#{event.tag} {kindLabel[event.kind]}</button>)}{dayEvents.length>3&&<p className="text-[10px] text-muted">+{dayEvents.length-3} aur</p>}</div></div>;})}</div>
        <p className="mt-3 text-xs text-muted">Pills mein rang ke saath event ka naam bhi diya gaya hai; purani Set Existing tareekhein alerts nahi banatin.</p>
      </Panel>
      <Panel className="min-w-0 p-4 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-xl font-bold">Aaj aur Agle 7 Din ke Alerts</h2><span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-900">{allAlerts.length} Pending</span></div>
        {allAlerts.length===0?<div className="grid min-h-48 place-items-center text-center text-muted"><p>Agle reminder window mein koi due kaam nahi.</p></div>:<div className="mt-4 space-y-3">{allAlerts.map((event)=>{const due=event.daysLeft<0;return <article key={event.id} className={`rounded-2xl border-l-8 p-4 ${due?"border-red-700 bg-red-50":alertTone[event.kind]}`}><h3 className="font-display text-lg font-bold">Tag #{event.tag}{event.name?` (${event.name})`:""} - {event.kind==="reminder"?event.detail:`${kindLabel[event.kind]} ${urgency(event)}`}</h3><p className="mt-1 text-muted">{event.kind==="reminder"?"Custom reminder":`${dayText(event.date)} · ${event.detail}`}</p><div className="mt-3 flex flex-wrap gap-2">{event.source==="reminder"?<><button type="button" disabled={busyId===event.id} onClick={()=>void finishReminder(event)} className="min-h-10 rounded-xl bg-berseem px-3 font-bold text-white">Done</button><button type="button" onClick={()=>{setReminderEdit(event);setReminderOpen(true);}} className="min-h-10 rounded-xl border border-line bg-paper px-3 font-bold">Reschedule</button><Link href={`/janwar/?id=${event.animalId}`} className="inline-flex min-h-10 items-center rounded-xl border border-line bg-paper px-3 font-bold">View Details</Link></>:<><button type="button" onClick={()=>setSelected(event)} className="min-h-10 rounded-xl bg-berseem px-3 font-bold text-white">{event.kind==="calving"?<BabyIcon width={16} />:null}{event.kind==="calving"?"Log Calving":event.kind==="dry_off"?"Mark Done / Result":event.kind==="checkup"?"Mark Done / Result":"Record Ultrasound"}</button><button type="button" onClick={()=>{setReschedule(event);setRescheduleDate(event.date);setError("");}} className="min-h-10 rounded-xl border border-line bg-paper px-3 font-bold">Reschedule</button><Link href={`/janwar/?id=${event.animalId}`} className="inline-flex min-h-10 items-center rounded-xl border border-line bg-paper px-3 font-bold">View Details</Link></>}</div></article>;})}</div>}
      </Panel>
    </div>
    {error&&<p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </Body>
    {selected&&<BreedingActionDrawer row={toDashboardRow(selected)} action={selected.kind as Exclude<Kind,"reminder">} onClose={()=>{setSelected(null);void query.refetch();}} />}
    {reminderOpen&&<ReminderDialog today={today} animals={query.data?.animals ?? []} initial={reminderEdit} onClose={()=>{setReminderOpen(false);setReminderEdit(undefined);}} onSaved={()=>void query.refetch()} />}
    {reschedule&&<div className="fixed inset-0 z-[70] grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="reschedule-heading"><form onSubmit={(event)=>{event.preventDefault();void saveReschedule(reschedule);}} className="w-full max-w-md rounded-2xl bg-paper p-5 shadow-xl"><h2 id="reschedule-heading" className="font-display text-xl font-bold">Reschedule · Tag #{reschedule.tag} · {kindLabel[reschedule.kind]}</h2><label className="mt-4 block font-semibold">Nayi tareekh *<input required type="date" value={rescheduleDate} onChange={(event)=>setRescheduleDate(event.target.value)} className="mt-1 min-h-12 w-full rounded-xl border border-line bg-paper px-3" /></label>{error&&<p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}<div className="mt-5 flex justify-end gap-2"><button type="button" onClick={()=>setReschedule(null)} className="min-h-11 rounded-xl border border-line px-4 font-bold">Cancel</button><button disabled={Boolean(busyId)} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white">{busyId?"Saving…":"Save Date"}</button></div></form></div>}
  </>;
}
