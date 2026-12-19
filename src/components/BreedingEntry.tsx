"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CloseIcon, PencilIcon, PlusIcon } from "./icons";
import { Body, PageHeader, Panel } from "./ui";
import { FarmLoading } from "./FarmDashboard";
import { useFarmData, type Animal, type FarmData } from "@/lib/farm-data";
import { addDays, daysBetween, formatDay, todayPK } from "@/lib/dates";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { BREEDING_DEFAULTS, type BreedingSpecies, type BreedingSpeciesSettings } from "@/lib/breeding-settings";

type Method = "ai" | "natural";
type DueField = "ultrasound" | "checkup" | "dry_off" | "calving";
type DueOffsetField = "ultrasound_days" | "checkup_days" | "dry_off_days" | "calving_days";
type DueOverrides = Record<DueField, string>;
type BreedingMaterial = { id: string; species: string; name: string; active: boolean };
const inputClass = "mt-1 min-h-12 w-full min-w-0 rounded-xl border border-line bg-paper px-3 outline-none focus-visible:ring-2 focus-visible:ring-berseem";

const dueFields: { key: DueField; label: string; setting: DueOffsetField; note: string }[] = [
  { key: "ultrasound", label: "Ultrasound", setting: "ultrasound_days", note: "Reminder: 7 din pehle" },
  { key: "checkup", label: "Checkup", setting: "checkup_days", note: "Follow-up check" },
  { key: "dry_off", label: "Khushk / Dry-Off", setting: "dry_off_days", note: "Doodh band karne ka waqt" },
  { key: "calving", label: "Expected Bachha", setting: "calving_days", note: "Reminder: 30 din pehle" },
];

async function loadBreedingSettings() {
  const { data, error } = await getSupabase().from("breeding_species_settings").select("*");
  if (error) throw error;
  return (data ?? []) as BreedingSpeciesSettings[];
}
async function loadBreedingMaterials() {
  const { data, error } = await getSupabase().from("breeding_materials").select("id,species,name,active").eq("active", true).order("name");
  if (error) throw error;
  return (data ?? []) as BreedingMaterial[];
}

function animalEligibility(animal: Animal, data: Pick<FarmData, "today" | "animals" | "inseminations" | "calvings">, settings: BreedingSpeciesSettings) {
  if (animal.life_status !== "active" || animal.sex !== "female" || animal.category === "calf" || animal.milking_status === "dry") return false;
  if (data.inseminations.some((record) => record.animal_id === animal.id && ["pending", "pregnant"].includes(record.status))) return false;
  const lastCalving = data.calvings.filter((row) => row.animal_id === animal.id).sort((a, b) => b.calving_date.localeCompare(a.calving_date))[0];
  return !lastCalving || addDays(lastCalving.calving_date, settings.fresh_days) <= data.today;
}

function errorMessage(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const known: Record<string, string> = {
    BREEDING_DATE_FUTURE: "Breeding ki tareekh aaj ya us se pehle chunein.",
    BREEDING_BEFORE_ON_FARM: "Breeding date janwar ki farm par aane ya paida hone se pehle nahi ho sakti.",
    BREEDING_BEFORE_LAST_EVENT: "Nayi breeding pichhli calving ya breeding date se pehle nahi ho sakti.",
    BREEDING_ANIMAL_NOT_ELIGIBLE: "Is janwar ko breeding ke liye nahi chuna ja sakta.",
    BREEDING_ANIMAL_DRY: "Khushk janwar ke liye nayi breeding entry nahi ho sakti.",
    BREEDING_CYCLE_ALREADY_OPEN: "Is janwar ka pehle se aik breeding cycle khula hai.",
    BREEDING_FRESH_PERIOD_ACTIVE: "Fresh period poora hone ke baad hi nayi breeding darj karein.",
    BREEDING_BULL_SPECIES_MISMATCH: "Bull isi species ka, active nar janwar hona chahiye.",
    BREEDING_SEMEN_SPECIES_MISMATCH: "Semen selected janwar ki species ki list se chunein.",
    BREEDING_SHIFT_INVALID: "Morning, evening ya sahi waqt chunein.",
    BREEDING_DUE_DATE_ORDER_INVALID: "Tareekhein tartib mein rakhein: ultrasound, checkup, khushk, phir bachha.",
    BREEDING_COST_INVALID: "Breeding cost zero ya us se zyada, do decimal tak likhein.",
    INVENTORY_INSUFFICIENT_STOCK: "Is semen ka stock kam hai. Inventory mein stock check karein.",
  };
  const match = Object.entries(known).find(([code]) => raw.includes(code));
  return match?.[1] ?? friendlyError(error);
}

function ordinalSuffix(value: number) {
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return "th";
  if (value % 10 === 1) return "st";
  if (value % 10 === 2) return "nd";
  if (value % 10 === 3) return "rd";
  return "th";
}

function StatusCheck({ label, okay }: { label: string; okay: boolean }) {
  return <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-2 text-sm last:border-0"><span>{label}</span><span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${okay ? "bg-berseem-soft text-berseem-deep" : "bg-red-100 text-red-800"}`}>{okay ? <CheckIcon width={14} height={14} /> : <CloseIcon width={14} height={14} />}{okay ? "OK" : "Check"}</span></div>;
}

export default function BreedingEntry({ initialAnimalId = "" }: { initialAnimalId?: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const farm = useFarmData("breeding");
  const settingsQuery = useQuery({ queryKey: ["breeding-species-settings"], queryFn: loadBreedingSettings });
  const materialsQuery = useQuery({ queryKey: ["breeding-materials"], queryFn: loadBreedingMaterials });
  const [animalId, setAnimalId] = useState(initialAnimalId);
  const [serviceDate, setServiceDate] = useState("");
  const [shift, setShift] = useState("morning");
  const [serviceTime, setServiceTime] = useState("09:00");
  const [method, setMethod] = useState<Method>("ai");
  const [semenName, setSemenName] = useState("");
  const [sireId, setSireId] = useState("");
  const [technician, setTechnician] = useState("");
  const [cost, setCost] = useState("0");
  const [notes, setNotes] = useState("");
  const [manualDates, setManualDates] = useState<DueOverrides>({ ultrasound: "", checkup: "", dry_off: "", calving: "" });
  const [editingDates, setEditingDates] = useState<Partial<Record<DueField, boolean>>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const date = serviceDate || farm.data?.today || todayPK();
  const selectedAnimal = farm.data?.animals.find((animal) => animal.id === animalId);
  const species = selectedAnimal?.species as BreedingSpecies | undefined;
  const settings = species ? settingsQuery.data?.find((row) => row.species === species) ?? BREEDING_DEFAULTS[species] : null;
  const eligibleAnimals = useMemo(() => {
    if (!farm.data || !settingsQuery.data) return [];
    return farm.data.animals.filter((animal) => {
      const rules = settingsQuery.data!.find((row) => row.species === animal.species) ?? BREEDING_DEFAULTS[animal.species as BreedingSpecies];
      return rules && animalEligibility(animal, farm.data!, rules);
    }).sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true }));
  }, [farm.data, settingsQuery.data]);
  const sameSpeciesMaterials = materialsQuery.data?.filter((item) => item.species === species) ?? [];
  const sameSpeciesBulls = farm.data?.animals.filter((animal) => animal.species === species && animal.life_status === "active" && animal.sex === "male" && animal.category === "bull") ?? [];
  const previousAttempt = selectedAnimal ? farm.data?.inseminations.filter((item) => item.animal_id === selectedAnimal.id).length ?? 0 : 0;
  const freshPeriodOkay = Boolean(selectedAnimal && settings && animalEligibility(selectedAnimal, { ...farm.data!, today: date }, settings));
  const statusOkay = Boolean(selectedAnimal && !farm.data?.inseminations.some((record) => record.animal_id === selectedAnimal.id && ["pending", "pregnant"].includes(record.status)) && selectedAnimal.milking_status !== "dry");
  const dateOkay = Boolean(farm.data && date <= farm.data.today);
  const baseDates = settings ? Object.fromEntries(dueFields.map((field) => [field.key, addDays(date, settings[field.setting])])) as Record<DueField, string> : null;
  const effectiveDates = baseDates ? Object.fromEntries(dueFields.map((field) => [field.key, manualDates[field.key] || baseDates[field.key]])) as Record<DueField, string> : null;

  if (!farm.data || !settingsQuery.data || !materialsQuery.data) {
    const failure = farm.error ?? settingsQuery.error ?? materialsQuery.error;
    return <FarmLoading error={failure} retry={() => { void farm.refetch(); void settingsQuery.refetch(); void materialsQuery.refetch(); }} />;
  }

  const updateManualDate = (key: DueField, value: string) => setManualDates((current) => ({ ...current, [key]: value }));
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError("");
    if (!selectedAnimal || !settings || !effectiveDates) { setError("Janwar chunein."); return; }
    if (!dateOkay) { setError("Breeding ki tareekh aaj ya us se pehle chunein."); return; }
    if ((selectedAnimal.arrival_date && date < selectedAnimal.arrival_date) || (selectedAnimal.birth_date && date < selectedAnimal.birth_date)) { setError("Breeding date janwar ki farm par aane ya paida hone se pehle nahi ho sakti."); return; }
    const lastEventDate = [...farm.data.calvings.filter((row) => row.animal_id === selectedAnimal.id).map((row) => row.calving_date),
      ...farm.data.inseminations.filter((row) => row.animal_id === selectedAnimal.id).map((row) => row.service_date)].sort().at(-1);
    if (lastEventDate && date < lastEventDate) { setError("Nayi breeding pichhli calving ya breeding date se pehle nahi ho sakti."); return; }
    try { daysBetween(date, date); } catch { setError("Pakistan ki sahi tareekh chunein."); return; }
    const numericCost = Number(cost);
    if (!Number.isFinite(numericCost) || numericCost < 0 || numericCost > 9_999_999_999.99 || Math.round(numericCost * 100) !== numericCost * 100) { setError("Breeding cost zero ya us se zyada, do decimal tak likhein."); return; }
    if (technician.trim().length > 100 || notes.trim().length > 500) { setError("Technician 100 aur remarks 500 huroof tak likhein."); return; }
    if (method === "ai" && !sameSpeciesMaterials.some((item) => item.name === semenName)) { setError("Semen selected janwar ki species ki list se chunein."); return; }
    if (method === "natural" && !sireId) { setError("Isi species ka active bull chunein."); return; }
    if (shift === "exact" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(serviceTime)) { setError("Sahi waqt chunein."); return; }
    if (effectiveDates.ultrasound < date || effectiveDates.checkup < date || effectiveDates.dry_off < date || effectiveDates.calving < date
      || effectiveDates.ultrasound >= effectiveDates.checkup || effectiveDates.checkup >= effectiveDates.dry_off || effectiveDates.dry_off >= effectiveDates.calving) {
      setError("Tareekhein tartib mein rakhein: AI ki tareekh, ultrasound, checkup, khushk, phir bachha."); return;
    }
    setSaving(true);
    try {
      const { error: rpcError } = await getSupabase().rpc("insert_breeding_record" as never, {
        p_animal_id: selectedAnimal.id, p_service_date: date, p_service_shift: shift,
        p_service_time: shift === "exact" ? serviceTime : null, p_method: method,
        p_semen_type: method === "natural" ? "bull" : "normal", p_semen_name: method === "natural" ? null : semenName.trim(),
        p_sire_animal_id: method === "natural" ? sireId : null, p_technician: technician.trim() || null,
        p_service_cost: numericCost, p_notes: notes.trim() || null,
        p_ultrasound_override: effectiveDates.ultrasound === baseDates?.ultrasound ? null : effectiveDates.ultrasound,
        p_checkup_override: effectiveDates.checkup === baseDates?.checkup ? null : effectiveDates.checkup,
        p_dry_off_override: effectiveDates.dry_off === baseDates?.dry_off ? null : effectiveDates.dry_off,
        p_calving_override: effectiveDates.calving === baseDates?.calving ? null : effectiveDates.calving,
      } as never);
      if (rpcError) throw rpcError;
      await Promise.all([
        client.invalidateQueries({ queryKey: ["farm-data"] }),
        client.invalidateQueries({ queryKey: ["breeding-dashboard"] }),
        client.invalidateQueries({ queryKey: ["breeding-materials"] }),
      ]);
      router.push("/breeding/");
    } catch (saveError) { setError(errorMessage(saveError)); }
    finally { setSaving(false); }
  };

  return <>
    <PageHeader title="Nayi Nasl Kashi Entry" sub="Janwar ki AI ya Natural mating ka record darj karein" action={<div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto"><Link href="/breeding/" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 font-semibold">Cancel</Link><button form="new-breeding-form" type="submit" disabled={saving || !eligibleAnimals.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-berseem px-4 font-bold text-white disabled:opacity-50"><PlusIcon width={17} height={17} />{saving ? "Saving…" : "Save Breeding Record"}</button></div>} />
    <Body className="pb-8">
      <form id="new-breeding-form" onSubmit={(event) => void save(event)} className="grid items-start gap-4 xl:grid-cols-[minmax(0,2.8fr)_minmax(19rem,1fr)]">
        <div className="grid min-w-0 gap-4">
          <Panel title="Breeding Details">
            <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
              <label className="min-w-0 font-semibold">Animal Tag & Breed *
                <select required value={animalId} onChange={(event) => { setAnimalId(event.target.value); setSireId(""); setError(""); }} className={inputClass}>
                  <option value="">Janwar chunein</option>
                  {eligibleAnimals.map((animal) => <option key={animal.id} value={animal.id}>{animal.tag} · {animal.species === "cow" ? "Cow" : "Buffalo"}{animal.breed ? ` ${animal.breed}` : ""} (Open)</option>)}
                </select>
                {!eligibleAnimals.length && <span className="mt-1 block text-xs font-normal text-muted">Filhal koi open eligible janwar nahi. Pehle active female janwar add karein ya current cycle complete karein.</span>}
              </label>
              <label className="min-w-0 font-semibold">Breeding Date & Time *
                <span className="mt-1 flex min-h-12 min-w-0 flex-wrap items-center rounded-xl border border-line bg-paper px-3 focus-within:ring-2 focus-within:ring-berseem">
                  <input required aria-label="Breeding date" type="date" max={farm.data.today} value={date} onChange={(event) => { setServiceDate(event.target.value); setError(""); }} className="min-h-10 min-w-0 flex-1 border-0 bg-transparent outline-none" />
                  <select aria-label="Breeding time of day" value={shift} onChange={(event) => setShift(event.target.value)} className="min-h-10 max-w-full border-0 bg-transparent pl-2 outline-none">
                    <option value="morning">Morning</option><option value="evening">Evening</option><option value="exact">Exact time</option>
                  </select>
                  {shift === "exact" && <input aria-label="Exact breeding time" type="time" value={serviceTime} onChange={(event) => setServiceTime(event.target.value)} className="min-h-10 border-0 bg-transparent outline-none" />}
                </span>
              </label>
              <fieldset className="min-w-0 md:col-span-2">
                <legend className="font-semibold">Breeding Method *</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["ai", "natural"] as const).map((value) => <button key={value} type="button" aria-pressed={method === value} onClick={() => { setMethod(value); setError(""); }} className={`min-h-11 rounded-full border px-4 font-semibold ${method === value ? "border-berseem bg-berseem text-white" : "border-line bg-paper"}`}>{value === "ai" ? "AI - Artificial Insemination" : "Natural Service"}</button>)}
                </div>
              </fieldset>
              <label className="min-w-0 font-semibold">Semen / Bull *
                {method === "ai" ? <>
                  <select required value={semenName} onChange={(event) => setSemenName(event.target.value)} disabled={!species || sameSpeciesMaterials.length === 0} className={inputClass}>
                    <option value="">{!species ? "Pehle janwar chunein" : sameSpeciesMaterials.length ? "Semen chunein" : "Is species ke semen record nahi hain"}</option>
                    {sameSpeciesMaterials.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
                  </select>
                  <span className="mt-1 block text-xs font-normal text-muted">Sirf {species === "cow" ? "cow" : "buffalo"} ke semen dikhte hain.</span>
                </> : <select required value={sireId} onChange={(event) => setSireId(event.target.value)} disabled={!species} className={inputClass}><option value="">Isi species ka bull chunein</option>{sameSpeciesBulls.map((bull) => <option key={bull.id} value={bull.id}>{bull.tag}{bull.name ? ` · ${bull.name}` : ""}{bull.breed ? ` · ${bull.breed}` : ""}</option>)}</select>}
              </label>
              <label className="min-w-0 font-semibold">Technician / Doctor<input value={technician} onChange={(event) => setTechnician(event.target.value)} maxLength={100} placeholder="Naam (optional)" className={inputClass} /></label>
              <label className="min-w-0 font-semibold">Breeding Cost (PKR)<span className="relative block"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">Rs.</span><input type="number" inputMode="decimal" min="0" max="9999999999.99" step="0.01" value={cost} onChange={(event) => setCost(event.target.value)} className={`${inputClass} pl-12`} /></span></label>
              <label className="min-w-0 font-semibold">Service Attempt #<input readOnly value={selectedAnimal ? `${previousAttempt + 1}${ordinalSuffix(previousAttempt + 1)} Attempt (auto)` : "Auto"} className={`${inputClass} bg-ground text-muted`} /></label>
              <label className="min-w-0 font-semibold md:col-span-2">Remarks (Optional)<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} rows={2} placeholder="Zaroori tafseel" className={`${inputClass} py-3`} /></label>
            </div>
          </Panel>
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        </div>
        <aside className="grid min-w-0 gap-4 xl:sticky xl:top-4">
          <Panel title="Animal Summary">
            {selectedAnimal ? <dl className="divide-y divide-line text-sm">
              <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 py-3"><dt>Animal</dt><dd className="break-words text-right font-semibold">Tag #{selectedAnimal.tag} · {selectedAnimal.species === "cow" ? "Cow" : "Buffalo"}{selectedAnimal.breed ? ` · ${selectedAnimal.breed}` : ""}</dd></div>
              <div className="flex justify-between gap-2 py-3"><dt>Status</dt><dd className="rounded-full bg-amber-100 px-2.5 py-1 font-semibold text-amber-900">Open</dd></div>
              <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 py-3"><dt>Last calving</dt><dd className="text-right font-semibold">{farm.data.calvings.filter((row) => row.animal_id === selectedAnimal.id).sort((a, b) => b.calving_date.localeCompare(a.calving_date))[0]?.calving_date ? formatDay(farm.data.calvings.filter((row) => row.animal_id === selectedAnimal.id).sort((a, b) => b.calving_date.localeCompare(a.calving_date))[0].calving_date) : "—"}</dd></div>
              <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 py-3"><dt>Days open</dt><dd className="text-right font-semibold">{daysBetween((farm.data.calvings.filter((row) => row.animal_id === selectedAnimal.id).sort((a, b) => b.calving_date.localeCompare(a.calving_date))[0]?.calving_date ?? selectedAnimal.arrival_date ?? farm.data.today), date)} din</dd></div>
            </dl> : <p className="text-sm text-muted">Summary ke liye janwar chunein.</p>}
          </Panel>
          <Panel title="Checks">
            <StatusCheck label={`Fresh period poora (${settings?.fresh_days ?? "—"}d)`} okay={freshPeriodOkay} />
            <StatusCheck label="Animal Pregnant/Dry nahi" okay={statusOkay} />
            <StatusCheck label="Date future mein nahi" okay={dateOkay} />
          </Panel>
        </aside>
        <div className="min-w-0 xl:col-span-2">
          <Panel title="Auto-Calculated Schedule">
            <p className="text-sm text-muted">Settings ke mutabiq khud bane hain. Badalne ke liye pencil par click karein.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              {dueFields.map((field) => {
                const base = baseDates?.[field.key] ?? "";
                const effective = effectiveDates?.[field.key] ?? "";
                const manual = Boolean(manualDates[field.key]);
                return <article key={field.key} className="min-w-0 rounded-2xl border border-line bg-paper p-3">
                  <div className="flex items-start justify-between gap-2"><h3 className="min-w-0 font-semibold">{field.label}</h3><span className="shrink-0 rounded-full bg-neel-soft px-2 py-1 text-xs font-bold text-neel">+{settings?.[field.setting]} din</span></div>
                  {editingDates[field.key] ? <label className="mt-2 block text-xs font-semibold">{field.label} date<input autoFocus type="date" min={date} value={effective} onBlur={() => setEditingDates((current) => ({ ...current, [field.key]: false }))} onChange={(event) => updateManualDate(field.key, event.target.value)} className={inputClass} /></label> : <p className="mt-3 flex min-h-10 items-center justify-between gap-1 font-display text-lg font-bold">{effective ? formatDay(effective) : "—"}<button type="button" aria-label={`${field.label} date edit karein`} onClick={() => setEditingDates((current) => ({ ...current, [field.key]: true }))} className="grid size-9 shrink-0 place-items-center rounded-lg text-berseem hover:bg-berseem-soft"><PencilIcon width={17} height={17} /></button></p>}
                  <p className="mt-1 text-xs text-muted">{manual ? `Manual date · default ${formatDay(base)}` : field.note}</p>
                </article>;
              })}
            </div>
          </Panel>
        </div>
      </form>
    </Body>
  </>;
}
