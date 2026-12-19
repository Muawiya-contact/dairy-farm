"use client";

import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFarmData } from "@/lib/farm-data";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import type { BreedingDashboardRow } from "@/lib/breeding-dashboard";

type Action = "ultrasound" | "checkup" | "dry_off" | "calving";
type Result = "pregnant" | "not_pregnant" | "doubtful";
type Calf = { sex: "female" | "male"; tag: string; farm_status: "on_farm" | "sold" | "dead" };
const field = "mt-1 min-h-12 w-full rounded-xl border border-line bg-paper px-3 text-ink outline-none focus-visible:ring-2 focus-visible:ring-berseem";
const chip = "min-h-11 rounded-full border px-4 font-semibold";

function errorText(error: unknown) {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const known: Record<string, string> = {
    BREEDING_CHECK_INVALID: "Check ki tareekh, nateeja ya details durust karein.",
    BREEDING_DOUBTFUL_FOLLOWUP_REQUIRED: "Doubtful result ke liye check date ke baad agli tareekh chunein.",
    BREEDING_CHECK_BEFORE_SERVICE: "Check ki tareekh breeding date se pehle nahi ho sakti.",
    BREEDING_CHECK_NOT_AVAILABLE: "Yeh check is animal ke current status mein available nahi.",
    BREEDING_DRY_OFF_INVALID: "Dry-off date aaj ya guzri hui tareekh honi chahiye.",
    BREEDING_DRY_OFF_NOT_AVAILABLE: "Dry-off ab is animal ke liye available nahi.",
    BREEDING_ANIMAL_NOT_ELIGIBLE: "Sirf active female janwar ke liye action record ho sakta hai.",
    CALVING_INVALID: "Calving date aur 1 ya 2 bachon ki details check karein.",
    CALVING_INVALID_CHILD: "Har bachay ka gender aur status chunein; tag 60 huroof tak ho.",
    CALVING_REQUEST_CHANGED: "Calving save ho chuki hai, lekin retry ki details badal gayi hain. History refresh karein.",
    CALVING_OUTSIDE_FARM_DATES: "Calving date animal ki paidaish aur farm aane ke baad honi chahiye.",
    CALVING_BEFORE_LAST_CALVING: "Calving date pichli calving se pehle nahi ho sakti.",
    CALVING_ALREADY_RECORDED: "Is breeding cycle ki calving pehle hi record hai.",
    BREEDING_NOT_OPEN: "Is animal ka active pregnant ya dry record nahi mila.",
  };
  const match = Object.entries(known).find(([code]) => raw.includes(code));
  return match?.[1] ?? friendlyError(error);
}

export default function BreedingActionDrawer({ row, action, onClose }: { row: BreedingDashboardRow; action: Action; onClose: () => void }) {
  const farm = useFarmData("breeding");
  const client = useQueryClient();
  const [result, setResult] = useState<Result>("pregnant");
  const [checkDate, setCheckDate] = useState("");
  const [nextCheckDate, setNextCheckDate] = useState("");
  const [checkedBy, setCheckedBy] = useState("");
  const [calvingDate, setCalvingDate] = useState("");
  const [calfCount, setCalfCount] = useState<1 | 2>(1);
  const [calves, setCalves] = useState<Calf[]>([{ sex: "female", tag: "", farm_status: "on_farm" }, { sex: "female", tag: "", farm_status: "on_farm" }]);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const today = farm.data?.today ?? "";
  const effectiveCheckDate = checkDate || today;
  const effectiveCalvingDate = calvingDate || today;
  const isCheck = action === "ultrasound" || action === "checkup";
  const title = action === "calving" ? "Log Calving" : action === "dry_off" ? "Khushk / Dry-off" : action === "checkup" ? "Ultrasound Result · Checkup" : "Ultrasound Result";
  const tag = row.name ? `${row.tag} · ${row.name}` : row.tag;

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!today) { setError("Farm date load nahi hui. Dobara koshish karein."); return; }
    if (notes.trim().length > 500 || checkedBy.trim().length > 100) { setError("Doctor ka naam 100 aur remarks 500 huroof tak likhein."); return; }
    if (isCheck && (!effectiveCheckDate || effectiveCheckDate > today || (result === "doubtful" && (!nextCheckDate || nextCheckDate <= effectiveCheckDate)) || (result !== "doubtful" && nextCheckDate))) {
      setError(result === "doubtful" ? "Doubtful ke liye aaj ya purani check date aur uske baad agli check date chunein." : "Aaj ya purani check date chunein."); return;
    }
    if (action === "dry_off" && (!effectiveCheckDate || effectiveCheckDate > today)) { setError("Dry-off ki tareekh aaj ya guzri hui honi chahiye."); return; }
    if (action === "calving" && (!effectiveCalvingDate || effectiveCalvingDate > today)) { setError("Calving ki tareekh aaj ya guzri hui honi chahiye."); return; }
    if (action === "calving" && calves.slice(0, calfCount).some((calf) => calf.tag.trim().length > 60 || !calf.sex || !calf.farm_status)) { setError("Har bachay ka gender aur status chunein; tag 60 huroof tak ho."); return; }

    setSaving(true);
    try {
      if (isCheck) {
        const { error: saveError } = await getSupabase().rpc("record_breeding_check" as never, {
          p_animal_id: row.animal_id, p_kind: action, p_result: result, p_check_date: effectiveCheckDate,
          p_checked_by: checkedBy.trim() || null, p_remarks: notes.trim() || null,
          p_next_check_date: result === "doubtful" ? nextCheckDate : null,
        } as never);
        if (saveError) throw saveError;
      } else if (action === "dry_off") {
        const { error: saveError } = await getSupabase().rpc("record_breeding_dry_off" as never, {
          p_animal_id: row.animal_id, p_dry_off_date: effectiveCheckDate, p_notes: notes.trim() || null,
        } as never);
        if (saveError) throw saveError;
      } else {
        const { error: saveError } = await getSupabase().rpc("record_breeding_calving" as never, {
          p_request_id: crypto.randomUUID(), p_animal_id: row.animal_id,
          p_insemination_id: row.existing_status ? null : row.breeding_id,
          p_calving_date: effectiveCalvingDate,
          p_offspring: calves.slice(0, calfCount).map((calf) => ({ sex: calf.sex, tag: calf.tag.trim() || null, farm_status: calf.farm_status })),
          p_notes: notes.trim() || null,
        } as never);
        if (saveError) throw saveError;
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ["breeding-dashboard"] }),
        client.invalidateQueries({ queryKey: ["farm-data"] }),
        client.invalidateQueries({ queryKey: ["animal-alerts"] }),
        client.invalidateQueries({ queryKey: ["herd-alerts"] }),
      ]);
      onClose();
    } catch (problem) {
      setError(errorText(problem));
    } finally { setSaving(false); }
  };

  const updateCalf = (index: number, next: Partial<Calf>) => setCalves((current) => current.map((calf, i) => i === index ? { ...calf, ...next } : calf));
  const resultOptions: { value: Result; label: string }[] = [
    { value: "pregnant", label: "Pregnant / Gabhan" },
    { value: "not_pregnant", label: "Not Pregnant" },
    { value: "doubtful", label: "Doubtful" },
  ];

  return <div className="fixed inset-0 z-[70] flex justify-end bg-ink/40" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="breeding-action-heading" className="flex h-full w-full max-w-none flex-col bg-paper shadow-2xl md:max-w-[min(920px,52vw)] xl:max-w-[min(920px,36vw)]">
      <header className="border-b border-line px-5 py-5 sm:px-8">
        <p className="text-sm text-muted">Dashboard se record karein</p>
        <h2 id="breeding-action-heading" className="mt-1 font-display text-2xl font-bold">{title} · Tag #{tag}</h2>
      </header>
      <form id="breeding-action-form" onSubmit={(event) => void save(event)} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-8">
        {isCheck && <>
          <fieldset><legend className="font-semibold">Natija *</legend><div className="mt-2 flex flex-wrap gap-2">{resultOptions.map((item) => <button key={item.value} type="button" aria-pressed={result === item.value} onClick={() => { setResult(item.value); if (item.value !== "doubtful") setNextCheckDate(""); }} className={`${chip} ${result === item.value ? "border-berseem bg-berseem text-white" : "border-line bg-paper"}`}>{item.label}</button>)}</div></fieldset>
          <label className="block font-semibold">Check Date *<input required type="date" max={today || undefined} value={checkDate || today} onChange={(event) => setCheckDate(event.target.value)} className={field} /></label>
          {result === "doubtful" && <label className="block font-semibold">Agli Check Date *<input required type="date" min={checkDate || today} value={nextCheckDate} onChange={(event) => setNextCheckDate(event.target.value)} className={field} /></label>}
          <label className="block font-semibold">Checked by (Doctor)<input maxLength={100} value={checkedBy} onChange={(event) => setCheckedBy(event.target.value)} placeholder="Doctor ka naam" className={field} /></label>
          <label className="block font-semibold">Remarks<input maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Misal: Healthy, 40 din" className={field} /></label>
          <p className="rounded-2xl bg-berseem-soft/60 p-4 text-sm text-ink">{result === "pregnant" ? `Pregnant: status Pregnant; agla event ${action === "checkup" ? "Dry-off" : "Checkup"}.` : result === "not_pregnant" ? "Not Pregnant: status Open; agla AI attempt number barhega." : `Doubtful: status ${action === "checkup" ? "Pregnant" : "AI Done"}; nayi ultrasound date par dobara check hoga.`}</p>
        </>}

        {action === "dry_off" && <>
          <label className="block font-semibold">Dry-off Date *<input required type="date" max={today || undefined} value={checkDate || today} onChange={(event) => setCheckDate(event.target.value)} className={field} /></label>
          <label className="block font-semibold">Remarks<input maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional" className={field} /></label>
          <p className="rounded-2xl bg-berseem-soft/60 p-4 text-sm">Save par status Dry / Khushk hoga aur doodh ki entry band hogi.</p>
        </>}

        {action === "calving" && <>
          <label className="block font-semibold">Calving Date *<input required type="date" max={today || undefined} value={calvingDate || today} onChange={(event) => setCalvingDate(event.target.value)} className={field} /></label>
          <label className="block font-semibold">Bachon ki tadaad<select value={calfCount} onChange={(event) => setCalfCount(Number(event.target.value) as 1 | 2)} className={field}><option value={1}>1</option><option value={2}>2</option></select></label>
          {calves.slice(0, calfCount).map((calf, index) => <fieldset key={index} className="space-y-4 rounded-2xl border border-line p-4"><legend className="px-1 font-semibold">{calfCount === 1 ? "Calf" : `Calf ${index + 1}`}</legend>
            <label className="block font-semibold">Calf Tag No.<input maxLength={60} value={calf.tag} onChange={(event) => updateCalf(index, { tag: event.target.value })} placeholder="#245" className={field} /></label>
            <div><p className="font-semibold">Gender *</p><div className="mt-2 flex flex-wrap gap-2">{([{ value: "female", label: "Female (Bachri/Katri)" }, { value: "male", label: "Male (Bachra/Katra)" }] as const).map((item) => <button key={item.value} type="button" aria-pressed={calf.sex === item.value} onClick={() => updateCalf(index, { sex: item.value })} className={`${chip} ${calf.sex === item.value ? "border-berseem bg-berseem text-white" : "border-line"}`}>{item.label}</button>)}</div></div>
            <div><p className="font-semibold">Calf Status *</p><div className="mt-2 flex flex-wrap gap-2">{([{ value: "on_farm", label: "Farm par" }, { value: "sold", label: "Sold" }, { value: "dead", label: "Expire" }] as const).map((item) => <button key={item.value} type="button" aria-pressed={calf.farm_status === item.value} onClick={() => updateCalf(index, { farm_status: item.value })} className={`${chip} ${calf.farm_status === item.value ? "border-berseem bg-berseem text-white" : "border-line"}`}>{item.label}</button>)}</div></div>
          </fieldset>)}
          <label className="block font-semibold">Remarks<input maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Normal delivery" className={field} /></label>
          <p className="rounded-2xl bg-berseem-soft/60 p-4 text-sm">Save par mother Fresh hogi, lactation +1, aur Farm par bachay ka record banega. Fresh countdown shuru hoga.</p>
        </>}
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      </form>
      <footer className="flex justify-end gap-3 border-t border-line bg-paper px-5 py-4 sm:px-8"><button type="button" disabled={saving} onClick={onClose} className="min-h-12 rounded-xl border border-berseem px-5 font-bold text-berseem disabled:opacity-50">Cancel</button><button form="breeding-action-form" type="submit" disabled={saving || !today} className="min-h-12 rounded-xl bg-berseem px-5 font-bold text-white disabled:opacity-50">{saving ? "Saving…" : action === "calving" ? "Save Calving" : action === "dry_off" ? "Save Dry-off" : "Save Result"}</button></footer>
    </section>
  </div>;
}
