"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PencilIcon } from "./icons";
import { FarmLoading } from "./FarmDashboard";
import { useFarmData, type Animal } from "@/lib/farm-data";
import { addDays, formatDay } from "@/lib/dates";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import { BREEDING_DEFAULTS, type BreedingSpecies, type BreedingSpeciesSettings } from "@/lib/breeding-settings";

type Status = "open" | "ai_done" | "pregnant" | "dry" | "fresh";
type Dates = { ultrasound: string; checkup: string; dry_off: string; calving: string };
type Rule = { key: keyof Dates; offset: keyof Pick<BreedingSpeciesSettings, "ultrasound_days" | "checkup_days" | "dry_off_days" | "calving_days">; label: string };
const rules: Rule[] = [
  { key: "ultrasound", offset: "ultrasound_days", label: "Ultrasound" },
  { key: "checkup", offset: "checkup_days", label: "Checkup" },
  { key: "dry_off", offset: "dry_off_days", label: "Dry-off" },
  { key: "calving", offset: "calving_days", label: "Expected Calving" },
];
const input = "mt-1 min-h-12 w-full min-w-0 rounded-xl border border-line bg-paper px-3 outline-none focus-visible:ring-2 focus-visible:ring-berseem";
const statusLabels: { key: Status; label: string }[] = [
  { key: "open", label: "Open" }, { key: "ai_done", label: "AI Done" }, { key: "pregnant", label: "Pregnant" }, { key: "dry", label: "Dry" }, { key: "fresh", label: "Fresh" },
];

async function settingsRows() {
  const { data, error } = await getSupabase().from("breeding_species_settings").select("*");
  if (error) throw error;
  return (data ?? []) as BreedingSpeciesSettings[];
}

export default function SetExistingBreedingStatusDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const farm = useFarmData("breeding");
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({ queryKey: ["breeding-species-settings"], queryFn: settingsRows, enabled: open });
  const [animalId, setAnimalId] = useState("");
  const [status, setStatus] = useState<Status>("open");
  const [serviceDate, setServiceDate] = useState("");
  const [lastCalvingDate, setLastCalvingDate] = useState("");
  const [semenDetail, setSemenDetail] = useState("");
  const [manual, setManual] = useState<Dates>({ ultrasound: "", checkup: "", dry_off: "", calving: "" });
  const [editing, setEditing] = useState<Partial<Record<keyof Dates, boolean>>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const animals = useMemo(() => (farm.data?.animals ?? []).filter((animal) => animal.life_status === "active" && animal.sex === "female" && animal.category !== "calf").sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true })), [farm.data?.animals]);
  const animal = animals.find((row) => row.id === animalId) as Animal | undefined;
  const species = animal?.species as BreedingSpecies | undefined;
  const settings = species ? settingsQuery.data?.find((row) => row.species === species) ?? BREEDING_DEFAULTS[species] : undefined;
  const base = settings && serviceDate ? Object.fromEntries(rules.map((rule) => [rule.key, addDays(serviceDate, settings[rule.offset])])) as Dates : null;
  const due = base ? Object.fromEntries(rules.map((rule) => [rule.key, manual[rule.key] || base[rule.key]])) as Dates : null;
  const requiresService = status === "ai_done" || status === "pregnant";
  const needsCalving = status === "fresh";

  if (!open) return null;
  const failure = farm.error ?? settingsQuery.error;
  const loading = !farm.data || !settingsQuery.data;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError("");
    if (!animal || !settings) { setError("Animal chunein."); return; }
    const today = farm.data?.today ?? "";
    if (requiresService && (!serviceDate || serviceDate > today)) { setError("AI Done ya Pregnant ke liye aaj ya purani Last AI tareekh zaroori hai."); return; }
    if (needsCalving && !lastCalvingDate) { setError("Fresh status ke liye last calving date zaroori hai."); return; }
    if (lastCalvingDate && (lastCalvingDate > today || (serviceDate && lastCalvingDate > serviceDate))) { setError("Last calving ki tareekh aaj ya AI date se pehle honi chahiye."); return; }
    if (semenDetail.trim().length > 100) { setError("Bull/semen detail 100 huroof tak likhein."); return; }
    if (requiresService && due && (due.ultrasound < serviceDate || due.checkup < serviceDate || due.dry_off < serviceDate || due.calving < serviceDate || due.ultrasound >= due.checkup || due.checkup >= due.dry_off || due.dry_off >= due.calving)) {
      setError("Agli tareekhein tartib mein rakhein: ultrasound, checkup, khushk, phir bachha."); return;
    }
    setSaving(true);
    try {
      const { error: saveError } = await getSupabase().rpc("set_breeding_existing_status" as never, {
        p_animal_id: animal.id, p_status: status, p_service_date: requiresService ? serviceDate : null,
        p_last_calving_date: lastCalvingDate || null, p_semen_detail: semenDetail.trim() || null,
        p_ultrasound_override: due?.ultrasound === base?.ultrasound ? null : due?.ultrasound ?? null,
        p_checkup_override: due?.checkup === base?.checkup ? null : due?.checkup ?? null,
        p_dry_off_override: due?.dry_off === base?.dry_off ? null : due?.dry_off ?? null,
        p_calving_override: due?.calving === base?.calving ? null : due?.calving ?? null,
      } as never);
      if (saveError) throw saveError;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["farm-data"] }),
        queryClient.invalidateQueries({ queryKey: ["breeding-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["animal-alerts"] }),
        queryClient.invalidateQueries({ queryKey: ["herd-alerts"] }),
      ]);
      onClose();
    } catch (saveError) {
      const raw = saveError instanceof Error ? saveError.message : String(saveError ?? "");
      const known: Record<string, string> = {
        BREEDING_CYCLE_ALREADY_OPEN: "Is animal ka breeding cycle pehle se khula hai; pehle uska result record karein.",
        BREEDING_EXISTING_FRESH_PERIOD_ACTIVE: "Fresh period abhi poora nahi hua; Fresh status chunein.",
        BREEDING_EXISTING_FRESH_PERIOD_COMPLETE: "Fresh period poora ho gaya; Open status chunein.",
        BREEDING_EXISTING_SERVICE_DATE_REQUIRED: "AI Done ya Pregnant ke liye Last AI date zaroori hai.",
        BREEDING_EXISTING_CALVING_DATE_REQUIRED: "Fresh status ke liye last calving date zaroori hai.",
        BREEDING_EXISTING_DATE_INVALID: "Tareekh animal ki paidaish ya farm aane ke baad, aur aaj ya us se pehle honi chahiye.",
        BREEDING_DUE_DATE_ORDER_INVALID: "Agli tareekhein tartib mein rakhein.",
        BREEDING_ANIMAL_NOT_ELIGIBLE: "Sirf active female janwar chunein.",
      };
      const match = Object.entries(known).find(([code]) => raw.includes(code));
      setError(match?.[1] ?? friendlyError(saveError));
    } finally { setSaving(false); }
  };

  return <div className="fixed inset-0 z-[70] flex justify-end bg-ink/40" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="existing-status-heading" className="flex h-full w-full max-w-none flex-col bg-paper shadow-2xl md:max-w-[min(920px,52vw)] xl:max-w-[min(920px,36vw)]">
      <header className="border-b border-line px-5 py-5 sm:px-8"><h2 id="existing-status-heading" className="font-display text-2xl font-bold">Set Existing / Purana Status</h2><p className="mt-2 text-muted">Software shuru karte waqt maujooda janwar ki halat darj karein. Koi purana alert nahi banega.</p></header>
      {loading ? <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-8"><FarmLoading error={failure} retry={() => { void farm.refetch(); void settingsQuery.refetch(); }} /></div> : <form id="existing-status-form" onSubmit={(event) => void save(event)} className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8">
        <label className="block font-semibold">Animal *<select required value={animalId} onChange={(event) => { setAnimalId(event.target.value); setError(""); }} className={input}><option value="">Animal chunein</option>{animals.map((row) => <option key={row.id} value={row.id}>Tag #{row.tag} - {row.species === "cow" ? "Cow" : "Buffalo"}{row.breed ? ` ${row.breed}` : ""}</option>)}</select></label>
        {!animals.length && <p className="mt-2 text-sm text-muted">Koi active female janwar nahi mila.</p>}
        <fieldset className="mt-5"><legend className="font-semibold">Current Status *</legend><div className="mt-2 flex flex-wrap gap-2">{statusLabels.map((item) => <button key={item.key} type="button" aria-pressed={status === item.key} onClick={() => { setStatus(item.key); setError(""); }} className={`min-h-11 rounded-full border px-4 font-semibold ${status === item.key ? "border-berseem bg-berseem text-white" : "border-line bg-paper"}`}>{item.label}</button>)}</div></fieldset>
        {requiresService && <label className="mt-5 block font-semibold">Last AI / Breeding Date *<input required type="date" max={farm.data?.today} value={serviceDate} onChange={(event) => { setServiceDate(event.target.value); setError(""); }} className={input} /></label>}
        {(status === "open" || status === "dry" || status === "fresh") && <label className="mt-5 block font-semibold">Last Calving Date {needsCalving ? "*" : "(optional)"}<input required={needsCalving} type="date" max={farm.data?.today} value={lastCalvingDate} onChange={(event) => { setLastCalvingDate(event.target.value); setError(""); }} className={input} /></label>}
        <label className="mt-5 block font-semibold">Bull / Semen (optional)<input value={semenDetail} onChange={(event) => setSemenDetail(event.target.value)} maxLength={100} placeholder="Bull tag ya semen detail" className={input} /></label>
        {animal && settings && requiresService && due && <section className="mt-5 rounded-2xl border border-line bg-ground p-4 sm:p-5"><h3 className="font-display text-xl font-bold">Agley Events (edit kar sakte hain)</h3><div className="mt-2 divide-y divide-line">{rules.filter((rule) => status !== "pregnant" || rule.key !== "ultrasound").map((rule) => <div key={rule.key} className="flex min-h-14 items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="font-medium">{rule.label} (+{settings[rule.offset]}d)</p><p className="text-xs text-muted">{manual[rule.key] ? "Manual date" : "Settings ke mutabiq"}</p></div>{editing[rule.key] ? <input autoFocus type="date" min={serviceDate} value={due[rule.key]} onBlur={() => setEditing((current) => ({ ...current, [rule.key]: false }))} onChange={(event) => setManual((current) => ({ ...current, [rule.key]: event.target.value }))} className="min-h-10 w-44 rounded-lg border border-line bg-paper px-2" /> : <button type="button" aria-label={`${rule.label} date edit karein`} onClick={() => setEditing((current) => ({ ...current, [rule.key]: true }))} className="flex shrink-0 items-center gap-2 rounded-lg px-2 py-2 font-bold tabular-nums hover:bg-paper">{formatDay(due[rule.key])}<PencilIcon width={16} /></button>}</div>)}</div><p className="mt-3 text-xs text-muted">Past tareekhein history mein rahengi; unke overdue alerts nahi banenge.</p></section>}
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      </form>}
      <footer className="flex flex-wrap justify-end gap-3 border-t border-line bg-paper px-5 py-4 sm:px-8"><button type="button" disabled={saving} onClick={onClose} className="min-h-12 rounded-xl border border-berseem px-5 font-bold text-berseem disabled:opacity-50">Cancel</button><button form="existing-status-form" type="submit" disabled={loading || saving || !animals.length} className="min-h-12 rounded-xl bg-berseem px-5 font-bold text-white disabled:opacity-50">{saving ? "Saving…" : "Save Status"}</button></footer>
    </section>
  </div>;
}
