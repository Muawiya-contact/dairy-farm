"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Body, PageHeader, Panel } from "./ui";
import { FarmLoading } from "./FarmDashboard";
import { friendlyError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import { todayPK } from "@/lib/dates";
import {
  BREEDING_DEFAULTS,
  BREEDING_SETTING_FIELDS,
  breedingDatePreview,
  validateBreedingSettings,
  type BreedingSpecies,
  type BreedingSpeciesSettings,
} from "@/lib/breeding-settings";

const inputClass = "mt-1 min-h-12 w-full rounded-xl border border-line bg-paper px-3 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-berseem";

async function loadSettings() {
  const { data, error } = await getSupabase()
    .from("breeding_species_settings")
    .select("*")
    .order("species");
  if (error) throw error;
  return (data ?? []) as BreedingSpeciesSettings[];
}

export default function BreedingSettings() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["breeding-species-settings"], queryFn: loadSettings });
  const [species, setSpecies] = useState<BreedingSpecies>("cow");
  const [drafts, setDrafts] = useState<Partial<Record<BreedingSpecies, BreedingSpeciesSettings>>>({});
  const [saveError, setSaveError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const stored = query.data?.find((row) => row.species === species);
  const values = drafts[species] ?? stored ?? BREEDING_DEFAULTS[species];

  const update = (key: keyof BreedingSpeciesSettings, raw: string) => {
    setSaveMessage("");
    setDrafts((current) => ({ ...current, [species]: { ...values, [key]: raw === "" ? 0 : Number(raw) } }));
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const issue = validateBreedingSettings(values);
    if (issue) { setSaveError(issue); setSaveMessage(""); return; }
    setSaving(true); setSaveError(""); setSaveMessage("");
    try {
      const { error } = await getSupabase()
        .from("breeding_species_settings")
        .upsert(values, { onConflict: "species" });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ["breeding-species-settings"] });
      setSaveMessage("Settings save ho gayi hain. Yeh sirf nayi entries par lagu hongi.");
    } catch (error) { setSaveError(friendlyError(error)); }
    finally { setSaving(false); }
  };

  if (!query.data) return <FarmLoading error={query.error} retry={() => void query.refetch()} />;

  const preview = breedingDatePreview(todayPK(), values);
  const dryOffWarning = values.dry_off_days > values.calving_days - 30;
  return <>
    <PageHeader title="Breeding ke Din / Breeding Farm Rules" sub="Tabdeeli sirf nayi entries par lagegi" />
    <Body className="pb-8">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(20rem,.7fr)]">
        <Panel>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Breeding species rules">
            {(["cow", "buffalo"] as const).map((value) => {
              const active = species === value;
              return <button key={value} role="tab" aria-selected={active} type="button" onClick={() => setSpecies(value)} className={`min-h-11 rounded-full border px-4 font-semibold ${active ? "border-berseem bg-berseem text-white" : "border-line bg-paper text-ink"}`}>
                {value === "cow" ? "Cow (Gaye) Rules" : "Buffalo (Bhains) Rules"}
              </button>;
            })}
          </div>
          <h2 className="mt-4 font-display text-xl font-bold">{species === "cow" ? "Gaye" : "Bhains"} ke liye Breeding Rules</h2>
          <form onSubmit={(event) => void save(event)}>
            <div className="mt-4 grid gap-x-5 gap-y-3 md:grid-cols-2">
              {BREEDING_SETTING_FIELDS.map((field) => <label key={field.key} className="block min-w-0 text-sm font-semibold">
                <span>{field.label}</span>
                <span className="relative block">
                  <input className={`${inputClass} pr-16`} type="number" inputMode="numeric" min={field.min} max={field.max} step="1" value={values[field.key]} onChange={(event) => update(field.key, event.target.value)} aria-label={field.label} />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-normal text-muted">days</span>
                </span>
                <span className="block min-h-5 text-xs font-normal text-muted">{field.help}</span>
              </label>)}
            </div>
            {dryOffWarning && <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">Khushk ki tareekh expected calving se 30 din pehle honi chahiye. Apne vet se schedule confirm karein.</p>}
            {saveError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{saveError}</p>}
            {saveMessage && <p role="status" className="mt-3 rounded-xl bg-berseem-soft p-3 text-sm text-berseem-deep">{saveMessage}</p>}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-sm text-muted">Note: Purane janwaron ke alerts par asar nahi hoga.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => { setDrafts((current) => ({ ...current, [species]: BREEDING_DEFAULTS[species] })); setSaveError(""); setSaveMessage(""); }} className="min-h-11 rounded-xl border border-berseem px-4 font-bold text-berseem">Reset Default</button>
                <button type="submit" disabled={saving} className="min-h-11 rounded-xl bg-berseem px-5 font-bold text-white disabled:opacity-60">{saving ? "Saving…" : "Save Settings"}</button>
              </div>
            </div>
          </form>
        </Panel>
        <Panel>
          <h2 className="font-display text-xl font-bold">Preview</h2>
          <p className="mt-1 text-muted">Agar AI aaj ({new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${todayPK()}T00:00:00Z`))}) ho:</p>
          <dl className="mt-3 divide-y divide-line">
            {preview.map((item) => <div key={item.label} className="flex min-h-14 items-center justify-between gap-3 py-2"><dt>{item.label}</dt><dd className="text-right font-bold tabular-nums">{item.date}</dd></div>)}
          </dl>
        </Panel>
      </div>
    </Body>
  </>;
}
