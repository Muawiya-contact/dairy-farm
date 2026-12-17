"use client";

import { useMemo, useRef, useState } from "react";
import { longDate, saveAnimalProfileMilk, saveAnimalProfileMilkBulk, deleteAnimalProfileMilk, type Animal, type AnimalProfileMilkEntry, type AnimalProfileMilkSaveResult } from "@/lib/farm-data";
import { addDays } from "@/lib/dates";
import type { MilkShiftConfig, MilkShiftName } from "@/lib/milk-shifts";
import { expectedShifts, SHIFT_LABELS, SHIFTS, visibleShifts } from "@/lib/milk-shifts";
import { isLateAnimalMilkEntry, parseAnimalProfileMilkLitres, profileMilkGroups, validateAnimalMilkRange, type AnimalMilkRecord } from "@/lib/animal-profile-milk";
import { friendlyError } from "@/lib/errors";

const button = "min-h-11 rounded-xl border border-line px-4 font-semibold text-berseem hover:bg-ground disabled:opacity-60";
const input = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";
type Mode = "single" | "multi";

export default function AnimalMilkTab({ animal, today, rows, shiftConfig, busy, run, initialDate, canCreate = true, canEdit = true, canDelete = true }: {
  animal: Animal; today: string; rows: AnimalMilkRecord[];
  shiftConfig: MilkShiftConfig[]; busy: boolean; run: (task: () => Promise<void>) => Promise<string>;
  initialDate?: string | null;
  canCreate?: boolean; canEdit?: boolean; canDelete?: boolean;
}) {
  const openButton = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const [retryTask, setRetryTask] = useState<(() => Promise<void>) | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [mode, setMode] = useState<Mode>("single");
  const [target, setTarget] = useState<AnimalMilkRecord | null>(null);
  const [date, setDate] = useState(today);
  const [shift, setShift] = useState<MilkShiftName>("morning");
  const [litres, setLitres] = useState("");
  const [notes, setNotes] = useState("");
  const [from, setFrom] = useState(initialDate ?? "");
  const [to, setTo] = useState(initialDate ?? "");
  const [rangeFrom, setRangeFrom] = useState(addDays(today, -5));
  const [rangeTo, setRangeTo] = useState(addDays(today, -1));
  const [multiValues, setMultiValues] = useState<Record<string,string>>({});
  const [singleWarningsConfirmed, setSingleWarningsConfirmed] = useState(false);
  const [bulkWarningsConfirmed, setBulkWarningsConfirmed] = useState(false);
  const [visibleDates, setVisibleDates] = useState(30);
  const [conflict, setConflict] = useState<AnimalProfileMilkSaveResult | null>(null);
  const [bulkConflict, setBulkConflict] = useState<AnimalProfileMilkSaveResult | null>(null);
  const [notice, setNotice] = useState("");
  const [localError, setLocalError] = useState("");
  const active = animal.life_status === "active";
  const dry = animal.milking_status === "dry";
  const allShiftsForDate = (day: string) => visibleShifts(day, shiftConfig, rows.map((row) => ({ milk_date: row.shift.milk_date, shift: row.shift.shift })));
  const shiftsForDate = allShiftsForDate(date);
  const allFilteredGroups = useMemo(() => profileMilkGroups(rows, from || "", to || ""), [rows, from, to]);
  const filteredGroups = allFilteredGroups.slice(0, visibleDates);
  const allDays = useMemo(() => {
    try { validateAnimalMilkRange(rangeFrom, rangeTo, today); }
    catch { return []; }
    return Array.from({ length: Math.min(31, Math.floor((Date.parse(`${rangeTo}T00:00:00Z`) - Date.parse(`${rangeFrom}T00:00:00Z`)) / 86_400_000) + 1) }, (_, index) => addDays(rangeTo, -index));
  }, [rangeFrom, rangeTo, today]);
  const rangeShifts = SHIFTS.filter((item) => allDays.some((day) => allShiftsForDate(day).includes(item)));
  const execute = (task: () => Promise<void>) => {
    void run(task).then((message) => {
      if (message) { console.error("Animal milk profile save failed", message); setLocalError(message); setRetryTask(() => task); }
      else { setLocalError(""); setRetryTask(null); }
    });
  };
  const close = () => { setDrawer(false); setConflict(null); setBulkConflict(null); setSingleWarningsConfirmed(false); setBulkWarningsConfirmed(false); setLocalError(""); requestAnimationFrame(() => openButton.current?.focus()); };
  const openNew = () => {
    setTarget(null); setMode("single"); setDate(today); setShift(expectedShifts(today, shiftConfig)[0] ?? "morning");
    setLitres(""); setNotes(""); setConflict(null); setBulkConflict(null); setSingleWarningsConfirmed(false); setBulkWarningsConfirmed(false); setNotice(""); setLocalError(""); setDrawer(true);
    requestAnimationFrame(() => drawerRef.current?.focus());
  };
  const openEdit = (row: AnimalMilkRecord) => {
    setTarget(row); setMode("single"); setDate(row.shift.milk_date); setShift(row.shift.shift);
    setLitres(String(row.litres)); setNotes(row.notes ?? ""); setConflict(null); setBulkConflict(null); setSingleWarningsConfirmed(false); setBulkWarningsConfirmed(false); setNotice(""); setLocalError(""); setDrawer(true);
    requestAnimationFrame(() => dateInput.current?.focus());
  };
  const warn = (value: number) => {
    if (value > 50 && !window.confirm("Zyada doodh hai, pakka?")) return false;
    if ((dry || !active) && !window.confirm("Yeh janwar khushk / inactive hai. Pakka?")) return false;
    return true;
  };
  const saveOne = (addAnother = false, confirmed = false) => {
    setLocalError(""); setNotice("");
    let value: number;
    try {
      if (date > today) throw new RangeError("Aane wali date nahi chun sakte.");
      value = parseAnimalProfileMilkLitres(litres);
    } catch (problem) { setLocalError(friendlyError(problem)); return; }
    if (!singleWarningsConfirmed) {
      if (!warn(value)) return;
      setSingleWarningsConfirmed(true);
    }
    execute(async () => {
      const result = await saveAnimalProfileMilk({ animalId: animal.id, entry: { milk_date: date, milk_shift: shift, litres: value, notes }, recordId: target?.id, confirmUpdate: confirmed });
      if (result.duplicate) { setConflict(result); return; }
      setTarget(null); setConflict(null); setLitres(""); setNotes(""); setSingleWarningsConfirmed(false);
      if (addAnother) {
        const options = expectedShifts(date, shiftConfig);
        const current = options.indexOf(shift);
        setShift(options[(current + 1) % options.length] ?? "morning");
        setNotice("Doodh entry save ho gayi."); requestAnimationFrame(() => dateInput.current?.focus());
      } else { close(); setNotice("Doodh entry save ho gayi."); }
    });
  };
  const saveMulti = (confirmed = false) => {
    setLocalError(""); setNotice("");
    let days: string[];
    try { validateAnimalMilkRange(rangeFrom,rangeTo,today); days = allDays; }
    catch (problem) { setLocalError(friendlyError(problem)); return; }
    const entries: AnimalProfileMilkEntry[] = [];
    try {
      for (const day of days) for (const session of allShiftsForDate(day)) {
        const raw = multiValues[`${day}:${session}`]?.trim();
        if (raw) entries.push({ milk_date: day, milk_shift: session, litres: parseAnimalProfileMilkLitres(raw) });
      }
      if (!entries.length) throw new RangeError("Kam az kam aik shift ki litres likhein.");
      if (!bulkWarningsConfirmed && entries.some((entry) => entry.litres > 50) && !window.confirm("Zyada doodh hai, pakka?")) return;
      if (!bulkWarningsConfirmed && (dry || !active) && !window.confirm("Yeh janwar khushk / inactive hai. Pakka?")) return;
    } catch (problem) { setLocalError(friendlyError(problem)); return; }
    setBulkWarningsConfirmed(true);
    execute(async () => {
      const result = await saveAnimalProfileMilkBulk({ animalId: animal.id, entries, confirmUpdates: confirmed });
      if (result.confirm_updates) { setBulkConflict(result); return; }
      close(); setMultiValues({}); setNotice(`${result.saved ?? 0} entries saved, ${result.updated ?? 0} updated.`);
    });
  };
  const remove = (row: AnimalMilkRecord) => {
    if (!window.confirm("Yeh doodh entry delete karein?")) return;
    execute(async () => { await deleteAnimalProfileMilk(row.id); setNotice("Doodh entry delete ho gayi."); });
  };

  return <section className="rounded-2xl border border-line bg-paper p-4 sm:p-5">
    <div className="mb-3 flex items-center justify-between gap-3"><h2 className="font-display text-[17px] font-bold">Milk</h2>{canCreate && <button ref={openButton} type="button" onClick={openNew} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white">+ Add Milk</button>}</div>
    <div className="mb-3 flex flex-wrap gap-2"><label className="grid gap-1 text-sm font-semibold">From<input aria-label="Milk from date" type="date" value={from} onChange={(event) => setFrom(event.target.value)} className={`${input} w-auto`} /></label><label className="grid gap-1 text-sm font-semibold">To<input aria-label="Milk to date" type="date" value={to} onChange={(event) => setTo(event.target.value)} className={`${input} w-auto`} /></label></div>
    {notice && <p role="status" className="mb-2 text-sm text-berseem-deep">{notice}</p>}
    <div className="overflow-x-auto"><table className="w-full min-w-[38rem] text-sm"><thead><tr className="border-b border-line text-left"><th className="p-2">Date</th><th className="p-2">Session</th><th className="p-2">Litres</th><th className="p-2 text-right">Actions</th></tr></thead><tbody>
      {filteredGroups.flatMap((group) => [...group.rows.map((row,index) => <tr key={row.id} className="border-t border-line"><td className="p-2">{index===0 ? longDate(group.date) : ""}</td><td className="p-2">{SHIFT_LABELS[row.shift.shift]} {isLateAnimalMilkEntry(row) && <span className="ml-1 rounded-full bg-ground px-2 py-0.5 text-xs text-muted">Purani entry</span>}</td><td className="p-2 font-semibold">{Number(row.litres).toFixed(1)} L</td><td className="p-2 text-right"><div className="flex justify-end gap-1">{canEdit && <button type="button" className={button} onClick={() => openEdit(row)}>Edit</button>}{canDelete && <button type="button" className="min-h-11 rounded-xl border border-line px-4 font-semibold text-red-700 hover:bg-red-50" onClick={() => remove(row)}>Delete</button>}</div></td></tr>), <tr key={`total-${group.date}`} className="bg-ground font-semibold"><td colSpan={2} className="p-2 text-right">Din ka total</td><td className="p-2">{group.total.toFixed(1)} L</td><td /></tr>])}
      {!filteredGroups.length && <tr><td colSpan={4} className="p-4 text-center text-muted">Is muddat mein koi doodh record nahi</td></tr>}
    </tbody></table></div>
    {allFilteredGroups.length > visibleDates && <button type="button" onClick={() => setVisibleDates((value) => value + 30)} className={`${button} mt-3 w-full`}>Load more</button>}

    {drawer && <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section ref={drawerRef} tabIndex={-1} onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); close(); return; }
        if (event.key !== "Tab") return;
        const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href]'));
        if (!focusable.length) return;
        const first = focusable[0]; const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === event.currentTarget)) { event.preventDefault(); first.focus(); }
      }} role="dialog" aria-modal="true" aria-labelledby="milk-drawer-title" className="flex h-full w-full flex-col bg-paper shadow-2xl outline-none sm:w-[min(56vw,46rem)]">
        <header className="shrink-0 border-b border-line p-5"><div className="flex items-center justify-between"><h2 id="milk-drawer-title" className="text-2xl font-bold">Add Milk · Tag {animal.tag}</h2><button type="button" aria-label="Close" onClick={close} className={button}>×</button></div></header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
            <div className="mb-5 grid grid-cols-2 rounded-2xl bg-ground p-1"><button type="button" aria-pressed={mode==="single"} className={`min-h-11 rounded-xl font-semibold ${mode==="single"?"bg-berseem text-white":""}`} onClick={() => {setMode("single");setConflict(null);setBulkConflict(null);setSingleWarningsConfirmed(false);setBulkWarningsConfirmed(false);}}>Ek entry</button><button type="button" aria-pressed={mode==="multi"} className={`min-h-11 rounded-xl font-semibold ${mode==="multi"?"bg-berseem text-white":""}`} onClick={() => {setMode("multi");setConflict(null);setBulkConflict(null);setSingleWarningsConfirmed(false);setBulkWarningsConfirmed(false);}}>Pichle kai din</button></div>
          {mode==="single" ? <form id="single-milk-form" onSubmit={(event) => {event.preventDefault();saveOne();}} className="grid gap-4">
            <label className="grid gap-1 font-semibold">Date *<input ref={dateInput} type="date" required max={today} value={date} onChange={(event) => { setDate(event.target.value); setSingleWarningsConfirmed(false); }} className={input} /><span className="text-sm font-normal text-muted">Purani date bhi chun sakte hain. Aane wali date nahi.</span></label>
            <fieldset><legend className="mb-2 font-semibold">Shift *</legend><div className="flex flex-wrap gap-2">{shiftsForDate.map((item) => <button key={item} type="button" aria-pressed={shift===item} onClick={() => { setShift(item); setSingleWarningsConfirmed(false); }} className={`min-h-11 rounded-full border border-line px-4 ${shift===item?"bg-berseem text-white":""}`}>{SHIFT_LABELS[item]}</button>)}</div></fieldset>
            <label className="grid gap-1 font-semibold">Doodh (Litres) *<input type="number" min="0.1" max="100" step="any" required value={litres} onChange={(event) => { setLitres(event.target.value); setSingleWarningsConfirmed(false); }} className={input} /></label>
            <label className="grid gap-1 font-semibold">Notes (optional)<textarea maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} className={`${input} min-h-24 py-2`} /></label>
            <p className="rounded-2xl bg-berseem-soft p-4 text-sm">Agar isi date aur shift ki entry pehle se hai to “Update karein?” ka sawal aayega. Save ke baad entry Milk list, Events aur “Today&apos;s milk” mein aa jayegi.</p>
          </form> : <div>
            <div className="mb-4 grid gap-3 sm:grid-cols-2"><label className="grid gap-1 font-semibold">Se (From)<input aria-label="From date" type="date" max={today} value={rangeFrom} onChange={(event) => { setRangeFrom(event.target.value); setBulkWarningsConfirmed(false); }} className={input} /></label><label className="grid gap-1 font-semibold">Tak (To)<input aria-label="To date" type="date" max={today} value={rangeTo} onChange={(event) => { setRangeTo(event.target.value); setBulkWarningsConfirmed(false); }} className={input} /></label></div>
            {allDays.length ? <div className="overflow-x-auto"><table className="w-full min-w-[32rem] text-sm"><thead><tr className="border-b border-line text-left"><th className="p-2">Date</th>{rangeShifts.map((item)=><th key={item} className="p-2">{SHIFT_LABELS[item]} (L)</th>)}<th className="p-2 text-right">Total</th></tr></thead><tbody>{allDays.map((day)=><tr key={day} className="border-b border-line"><th className="p-2 text-left">{longDate(day)}</th>{rangeShifts.map((item)=>{const allowed=allShiftsForDate(day).includes(item);const existing=rows.find((row)=>row.shift.milk_date===day&&row.shift.shift===item);const key=`${day}:${item}`;const value=multiValues[key]??(existing?String(existing.litres):"");return <td key={item} className="p-2">{allowed?<input aria-label={`${day} ${SHIFT_LABELS[item]} litres`} type="number" min="0.1" max="100" step="any" readOnly={!!existing&&!canEdit} disabled={!existing&&!canCreate} value={value} onChange={(event)=>{ setMultiValues((current)=>({...current,[key]:event.target.value})); setBulkWarningsConfirmed(false); }} className={`${input} ${existing?"bg-[#fff1bd]":""}`} />:<span aria-label="Shift not configured">—</span>}</td>})}<td className="p-2 text-right font-semibold">{(() => { const total=allShiftsForDate(day).reduce((sum,item)=>sum+(Number(multiValues[`${day}:${item}`]??rows.find((row)=>row.shift.milk_date===day&&row.shift.shift===item)?.litres)||0),0);return total?`${total.toFixed(1)} L`:"--"; })()}</td></tr>)}</tbody></table></div> : <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">Tareekhein durust chunein; aaj se aage nahi aur zyada se zyada 31 din.</p>}
            <p className="mt-4 rounded-2xl bg-berseem-soft p-4 text-sm">Khali khane save nahi hote. Peela khana: us date aur shift ki entry pehle se maujood hai; save par “Update karein?” ka sawal aayega. Ek baar mein zyada se zyada 31 din.</p>
          </div>}
          {conflict && <div role="alertdialog" aria-labelledby="milk-conflict-title" className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4"><h3 id="milk-conflict-title" className="font-bold">Update karein?</h3><p>Purani entry {conflict.old_litres} L thi; nayi {conflict.new_litres} L hogi.</p><div className="mt-3 flex justify-end gap-2"><button type="button" className={button} onClick={() => setConflict(null)}>Cancel</button>{canEdit && <button type="button" className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white" onClick={() => saveOne(false,true)}>Update karein</button>}{!canEdit && <p className="text-sm text-muted">Milk edit ki ijazat ke baghair yeh entry update nahi ho sakti.</p>}</div></div>}
          {bulkConflict && <div role="alertdialog" aria-labelledby="bulk-conflict-title" className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4"><h3 id="bulk-conflict-title" className="font-bold">Update karein?</h3><p>{bulkConflict.conflicts?.length ?? 0} peeli entries badli hain. Kya in sab ko update karein?</p><div className="mt-3 flex justify-end gap-2"><button type="button" className={button} onClick={() => setBulkConflict(null)}>Cancel</button><button type="button" className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white" onClick={() => saveMulti(true)}>Update karein</button></div></div>}
          {busy && <p role="status" className="mt-3 text-sm text-muted">Saving…</p>}
          {localError && <div role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800"><p>{localError}</p>{retryTask && <button type="button" onClick={() => execute(retryTask)} className="mt-2 min-h-11 rounded-xl border border-red-300 px-4 font-semibold">Dobara koshish</button>}</div>}
        </div>
        <footer className="shrink-0 flex flex-wrap justify-end gap-2 border-t border-line p-4"><button type="button" disabled={busy} onClick={close} className={button}>Cancel</button>{mode==="single" ? <><button type="button" disabled={busy} onClick={() => saveOne(true)} className={button}>Save &amp; add another</button><button type="submit" form="single-milk-form" disabled={busy} className="min-h-11 rounded-xl bg-berseem px-5 font-semibold text-white">Save</button></> : <button type="button" disabled={busy} onClick={() => saveMulti()} className="min-h-11 rounded-xl bg-berseem px-5 font-semibold text-white">Save all</button>}</footer>
      </section>
    </div>}
  </section>;
}
