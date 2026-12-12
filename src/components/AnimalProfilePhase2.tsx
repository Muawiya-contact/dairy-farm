"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { amount, insertRow, longDate, updateAnimal, useFarmData, type Animal } from "@/lib/farm-data";
import { animalAge, animalLifeEvents } from "@/lib/animal-life";
import { animalProfileStatuses, sortHealthEventsNewestFirst } from "@/lib/animal-profile";
import { animalWeightHistory } from "@/lib/animal-weight-history";
import { formatDay } from "@/lib/dates";
import { sumMilkLitres } from "@/lib/milk-entry";
import { friendlyError } from "@/lib/errors";
import { refreshFarmViews } from "@/lib/query-refresh";
import { Body, Panel, StatusTag } from "./ui";
import { AnimalCareTasks } from "./AnimalCareTasks";
import { AnimalHealthHistory } from "./AnimalHealthHistory";
import AnimalWeightsTab, { AnimalWeightSummary } from "./AnimalWeightsTab";
import { ANIMAL_PHOTO_ACCEPT } from "@/lib/animal-photo-policy.mjs";
import { uploadProcessedAnimalPhoto } from "@/lib/animal-photo-upload";
import { words } from "@/lib/animal-workspace-copy";
import { FarmLoading } from "./FarmDashboard";

const tabs = ["events", "weights", "family", "milk", "milk-graph", "health"] as const;
type Tab = typeof tabs[number];
const tabLabels: Record<Tab, string> = { events: "ایونٹس", weights: "وزن", family: "فیملی", milk: "دودھ", "milk-graph": "دودھ کا گراف", health: "صحت" };
const englishLabels: Record<Tab, string> = { events: "Events", weights: "Weights", family: "Family", milk: "Milk", "milk-graph": "Milk Graph", health: "Health" };
const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";

function dateLabel(value: string | null | undefined) { return value ? formatDay(value) : "--"; }
function animalLabel(animal: Animal) { return `${animal.tag}${animal.name ? ` · ${animal.name}` : ""}`; }

function EditAnimalModal({ animal, today, onClose, onSaved }: { animal: Animal; today: string; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const currentStatus = (animal as Animal & { herd_status?: string | null }).herd_status || (animal.milking_status === "milking" || animal.milking_status === "dry" ? animal.milking_status : "other");
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const sex = String(form.get("sex")) as Animal["sex"];
    const status = String(form.get("status"));
    const weight = String(form.get("weight") ?? "").trim();
    setBusy(true); setError("");
    try {
      await updateAnimal(animal.id, animal.updated_at, {
        tag: String(form.get("tag") ?? "").trim(), name: String(form.get("name") ?? "").trim() || null,
        breed: String(form.get("breed") ?? "").trim() || null, sex,
        species: String(form.get("species")), herd_status: status,
        category: status === "calf" ? "calf" : sex === "male" ? "bull" : "cow",
        milking_status: sex === "male" ? "none" : status === "milking" || status === "dry" ? status : "none",
        birth_date: String(form.get("birth") ?? "") || null,
      });
      if (weight) {
        const value = Number(weight);
        if (!Number.isFinite(value) || value < 20 || value > 1500) throw new Error("Weight 20 se 1500 kg ke darmiyan honi chahiye.");
        await insertRow("animal_weight_records", { animal_id: animal.id, weight_date: today, weight_kg: value, notes: "Profile se update" });
      }
      if (photo) await uploadProcessedAnimalPhoto(animal.id, photo);
      onSaved();
    } catch (failure) { setError(friendlyError(failure)); }
    finally { setBusy(false); }
  };
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-animal-title">
    <form onSubmit={save} className="max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 text-[#1b2b22] shadow-2xl">
      <h2 id="edit-animal-title" className="mb-4 text-2xl font-bold">Edit animal</h2>
      <div className="mb-4 flex flex-wrap items-center gap-3"><div className="grid h-20 w-28 place-items-center rounded-xl bg-[#c7b599] text-4xl">🐄</div><label className="grid flex-1 gap-1 text-sm font-semibold">Photo<input type="file" accept={ANIMAL_PHOTO_ACCEPT} disabled={busy} onChange={(event) => { const file = event.target.files?.[0] ?? null; setPhoto(file); setPhotoPreview(file ? URL.createObjectURL(file) : ""); }} className={field} /> <span className="text-xs font-normal text-muted">JPG, PNG, WEBP, GIF, BMP, HEIC · 10 MB tak</span></label>{photoPreview && <img src={photoPreview} alt="Selected animal" className="h-20 w-28 rounded-xl object-cover" />}</div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-semibold">Tag number *<input name="tag" required defaultValue={animal.tag} className={field} /></label><label className="grid gap-1 text-sm font-semibold">Name<input name="name" defaultValue={animal.name ?? ""} className={field} /></label><label className="grid gap-1 text-sm font-semibold">Gender *<select name="sex" defaultValue={animal.sex} className={field}><option value="female">{words.female[0]}</option><option value="male">{words.male[0]}</option></select></label><label className="grid gap-1 text-sm font-semibold">Type<select name="species" defaultValue={animal.species} className={field}><option value="cow">Cow</option><option value="buffalo">Buffalo</option></select></label><label className="grid gap-1 text-sm font-semibold">Current status<select name="status" defaultValue={currentStatus} className={field}><option value="breeder">Breeder</option><option value="pregnant">Pregnant</option><option value="dry">Dry</option><option value="milking">Milking</option><option value="pre_milk">Pre-Milk</option><option value="calf">Calf</option><option value="other">Other</option></select></label><label className="grid gap-1 text-sm font-semibold">Breed<input name="breed" defaultValue={animal.breed ?? ""} className={field} /></label><label className="grid gap-1 text-sm font-semibold">Weight (kg), optional<input name="weight" type="number" min="20" max="1500" step="0.01" className={field} /></label><label className="grid gap-1 text-sm font-semibold">Date of birth, optional<input name="birth" type="date" max={today} defaultValue={animal.birth_date ?? ""} className={field} /></label></div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={onClose} disabled={busy} className="min-h-11 rounded-xl bg-red-600 px-5 font-semibold text-white">Close</button><button disabled={busy} className="min-h-11 rounded-xl bg-[#1e583b] px-5 font-semibold text-white">{busy ? "Saving…" : "Save animal"}</button></div>
    </form>
  </div>;
}

export default function AnimalProfilePhase2({ id }: { id: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const requested = params.get("tab") as Tab | null;
  const tab: Tab = requested && tabs.includes(requested) ? requested : "events";
  const query = useFarmData("animals", id);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [error, setError] = useState("");
  const [milkFrom, setMilkFrom] = useState("");
  const [milkTo, setMilkTo] = useState("");
  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await task(); await refreshFarmViews(qc, "animal"); }
    catch (failure) { setError(friendlyError(failure)); }
    finally { setBusy(false); }
  };
  if (!query.data) return <FarmLoading error={query.error} retry={() => void query.refetch()} />;
  const data = query.data;
  const animal = data.animals.find((item) => item.id === id);
  if (!animal) return <Body><Panel title="Janwar nahi mila"><p>Is tag ka profile dastiyab nahi.</p><Link href="/janwar/" className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-berseem px-4 font-semibold text-berseem">Animal List par wapas</Link></Panel></Body>;
  const status = data.animalStatus.find((item) => item.id === id);
  const health = sortHealthEventsNewestFirst(data.health.filter((item) => item.animal_id === id));
  const weights = animalWeightHistory(data.animalWeights.filter((item) => item.animal_id === id));
  const care = data.animalCareTasks.filter((item) => item.animal_id === id);
  const shifts = new Map(data.shifts.map((shift) => [shift.id, shift]));
  const milk = data.animalMilk.filter((item) => item.animal_id === id).map((item) => ({ ...item, shift: shifts.get(item.shift_id) })).filter((item) => item.shift).sort((a, b) => (b.shift?.milk_date ?? "").localeCompare(a.shift?.milk_date ?? ""));
  const filteredMilk = milk.filter((item) => (!milkFrom || (item.shift?.milk_date ?? "") >= milkFrom) && (!milkTo || (item.shift?.milk_date ?? "") <= milkTo));
  const milkByDay = [...filteredMilk.reduce((map, row) => map.set(row.shift!.milk_date, [...(map.get(row.shift!.milk_date) ?? []), amount(row.litres)]), new Map<string, number[]>())].map(([date, values]) => ({ date, litres: sumMilkLitres(values) })).sort((a, b) => b.date.localeCompare(a.date));
  const profile = animalProfileStatuses(animal, status?.breeding_status, health, data.today);
  const events = animalLifeEvents(animal, data);
  const children = data.calvingOffspring.filter((child) => child.animal_id && data.calvings.some((calving) => calving.id === child.calving_id && calving.animal_id === id)).map((child) => data.animals.find((item) => item.id === child.animal_id)).filter(Boolean) as Animal[];
  const parents = data.animals.filter((item) => item.id === animal.mother_id);
  const siblings = animal.mother_id ? data.animals.filter((item) => item.mother_id === animal.mother_id && item.id !== animal.id) : [];
  const latest = weights[0];
  const previous = weights[1];
  const milkToday = milkByDay.find((row) => row.date === data.today);
  const alert = data.alerts.find((item) => item.animal_id === id && item.due_date <= data.today) ?? data.alerts.find((item) => item.animal_id === id);
  const activeTab = (next: Tab) => `/janwar/?id=${encodeURIComponent(id)}&tab=${next}`;
  const orderedAnimals = [...data.animals].sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true }));
  const position = orderedAnimals.findIndex((item) => item.id === id);
  const previousAnimal = position > 0 ? orderedAnimals[position - 1] : null;
  const nextAnimal = position >= 0 && position < orderedAnimals.length - 1 ? orderedAnimals[position + 1] : null;
  return <Body className="space-y-2 pb-6">
    <div className="flex flex-wrap items-center justify-between gap-1"><Link href="/janwar/" className="inline-flex min-h-9 items-center rounded-lg border border-berseem px-2.5 text-sm font-semibold text-berseem">← Animal List</Link><div className="flex gap-1"><Link href={previousAnimal ? `/janwar/?id=${previousAnimal.id}&tab=${tab}` : "#"} aria-disabled={!previousAnimal} className={`inline-flex min-h-9 items-center rounded-lg border border-line px-2.5 text-sm font-semibold ${previousAnimal ? "" : "pointer-events-none opacity-50"}`}>‹ Previous</Link><Link href={nextAnimal ? `/janwar/?id=${nextAnimal.id}&tab=${tab}` : "#"} aria-disabled={!nextAnimal} className={`inline-flex min-h-9 items-center rounded-lg border border-line px-2.5 text-sm font-semibold ${nextAnimal ? "" : "pointer-events-none opacity-50"}`}>Next ›</Link></div></div>
    <section className="grid gap-2 rounded-xl border border-line bg-paper p-2.5 lg:grid-cols-[96px_minmax(0,1fr)_auto]">
      <div className="grid min-h-24 place-items-center rounded-lg bg-ground text-4xl">🐄</div>
      <div><h1 className="text-xl font-bold">{animalLabel(animal)}</h1><div className="mt-1 flex flex-wrap gap-1.5"><StatusTag status={animal.sex} /><StatusTag status={animal.milking_status} /><StatusTag status={animal.species} /></div><p className="mt-1 text-sm text-muted">Age {animalAge(animal, data.today)} · {animal.breed || "Breed --"}</p></div>
      <div className="flex items-start justify-start lg:justify-end"><button type="button" onClick={() => setEditOpen(true)} className="min-h-9 rounded-lg border border-berseem px-3 text-sm font-semibold text-berseem">Edit animal</button></div>
    </section>
    {tab === "weights" ? <AnimalWeightSummary history={weights} /> : <dl className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"><div className="rounded-lg border border-line bg-paper p-2"><dt className="text-xs text-muted">Latest weight</dt><dd className="text-lg font-bold">{latest ? `${latest.weight_kg.toFixed(2)} kg` : "--"}</dd><small>{latest && previous ? `${latest.weight_kg - previous.weight_kg >= 0 ? "+" : ""}${(latest.weight_kg - previous.weight_kg).toFixed(2)} kg` : "--"}</small></div><div className="rounded-lg border border-line bg-paper p-2"><dt className="text-xs text-muted">Today&apos;s milk</dt><dd className="text-lg font-bold">{animal.sex === "male" ? "--" : milkToday ? `${milkToday.litres} L` : "--"}</dd></div><div className="rounded-lg border border-line bg-paper p-2"><dt className="text-xs text-muted">Days in status</dt><dd className="text-lg font-bold">--</dd></div><div className="rounded-lg border border-line bg-paper p-2"><dt className="text-xs text-muted">Next due</dt><dd className="text-lg font-bold">{dateLabel(profile.healthDueDate || status?.calving_due)}</dd></div></dl>}
    {alert && <div className={`rounded-lg border p-2 text-sm font-semibold ${alert.severity === "overdue" ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900"}`} role="alert">Needs attention: {alert.message}</div>}
    <details id="manage-animal" className="rounded-lg border border-line bg-paper"><summary className="min-h-10 cursor-pointer px-3 py-2 text-sm font-semibold">Manage animal</summary><div className="p-2 pt-0"><button type="button" className="min-h-9 rounded-lg bg-berseem px-2.5 text-sm font-semibold text-white" onClick={() => router.push(`${activeTab("events")}#add-event`)}>+ Add Event</button></div></details>
    <nav className="sticky top-0 z-10 grid grid-cols-2 gap-2 rounded-lg border border-line bg-paper/95 p-2 backdrop-blur sm:grid-cols-3 lg:grid-cols-6" aria-label="Animal profile tabs">{tabs.map((item) => <Link key={item} href={activeTab(item)} aria-current={tab === item ? "page" : undefined} className={`flex min-h-10 w-full items-center justify-center whitespace-nowrap rounded-md px-2 py-2 text-sm font-semibold ${tab === item ? "bg-ink text-white" : "text-muted hover:bg-ground"}`}>{englishLabels[item]} <span className="sr-only">{tabLabels[item]}</span></Link>)}</nav>
    {tab === "events" && <Panel title="Events"><ol className="divide-y divide-line">{events.length ? events.map((event) => <li key={event.id} className="grid gap-1 py-3 sm:grid-cols-[8rem_1fr_auto]"><time className="text-muted">{longDate(event.date)}</time><div><strong>{event.title}</strong><p className="text-sm text-muted">{event.detail}</p></div><button type="button" className="text-sm font-semibold text-berseem">Edit</button></li>) : <li className="py-4 text-muted">No events recorded.</li>}</ol></Panel>}
    {tab === "weights" && <AnimalWeightsTab animalId={animal.id} history={weights} showSummary={false} />}
    {tab === "family" && <Panel title="Family"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[...parents.map((item) => ({ item, relation: "Parent" })), ...siblings.map((item) => ({ item, relation: "Sibling" })), ...children.map((item) => ({ item, relation: "Child" }))].map(({ item, relation }) => <Link key={`${relation}-${item.id}`} href={`/janwar/?id=${item.id}`} className="rounded-xl border border-line p-3 hover:bg-ground"><div className="text-3xl">🐄</div><strong>{item.tag}</strong><p className="text-sm text-muted">{item.name || "--"} · {item.breed || "--"}</p><span className="text-xs font-semibold text-berseem">{relation}</span></Link>)}{!parents.length && !siblings.length && !children.length && <p className="text-muted">No family relations recorded.</p>}</div></Panel>}
    {tab === "milk" && <Panel title="Milk"><div className="mb-3 flex flex-wrap gap-2"><label className="text-sm font-semibold">From<input type="date" value={milkFrom} onChange={(event) => setMilkFrom(event.target.value)} className={field} /></label><label className="text-sm font-semibold">To<input type="date" value={milkTo} onChange={(event) => setMilkTo(event.target.value)} className={field} /></label></div>{animal.sex === "male" ? <p className="text-muted">Milk records are available for female animals only.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">Date</th><th className="p-2 text-left">Session</th><th className="p-2 text-left">Litres</th></tr></thead><tbody>{filteredMilk.map((row) => <tr key={row.id} className="border-t border-line"><td className="p-2">{longDate(row.shift!.milk_date)}</td><td className="p-2">{row.shift!.shift}</td><td className="p-2 font-semibold">{amount(row.litres)} L</td></tr>)}</tbody></table>{!filteredMilk.length && <p className="p-4 text-muted">No milk records for this animal.</p>}</div>}</Panel>}
    {tab === "milk-graph" && <Panel title="Milk Graph">{animal.sex === "male" ? <p className="text-muted">Milk records are available for female animals only.</p> : milkByDay.length ? <div className="grid gap-2 sm:grid-cols-3">{milkByDay.slice(0, 14).map((row) => <div key={row.date} className="rounded-xl bg-ground p-3"><div className="h-32 flex items-end"><div className="w-full rounded-t-lg bg-berseem" style={{ height: `${Math.max(8, Math.min(100, row.litres * 8))}%` }} /></div><p className="mt-2 text-sm">{longDate(row.date)}</p><strong>{row.litres} L</strong></div>)}</div> : <p className="text-muted">No milk records for this animal.</p>}</Panel>}
    {tab === "health" && <><AnimalCareTasks animalId={id} tasks={care} today={data.today} active={animal.life_status === "active"} busy={busy} run={run} /><AnimalHealthHistory animalId={id} events={health} attachments={data.healthAttachments} categories={data.categories} accounts={data.accounts} today={data.today} active={animal.life_status === "active"} busy={busy} run={run} /></>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {editOpen && <EditAnimalModal animal={animal} today={data.today} onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); void query.refetch(); }} />}
    <footer className="pt-4 text-center text-xs text-muted">Build with Ahmad</footer>
  </Body>;
}
