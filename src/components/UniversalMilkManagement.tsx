"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { FarmLoading } from "./FarmDashboard";
import { FarmObservances } from "./FarmObservances";
import { CanIcon, MinusIcon, PlusIcon } from "./icons";
import { Body } from "./ui";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { refreshFarmViews } from "@/lib/query-refresh";
import { amount, companyRateQuote, correctMilkEntry, customerRate, loadMilkDayDistribution, longDate, milkShiftAnimals, milkShiftCustomers, localMilkShiftCustomers, money, saveMilkEntry, shortDate, useFarmData, type FarmData, type MilkDayDistribution, type MilkDelivery, type MilkDisposition } from "@/lib/farm-data";
import { animalMilkRows, milkLitres, milkShiftOpeningStock, sumMilkLitres, type MilkDispositionInput } from "@/lib/milk-entry";
import { milkQualityDisplay, milkQualityLabel, milkQualityWarnings, parseMilkQuality, type MilkQualityField } from "@/lib/milk-quality";
import { friendlyError } from "@/lib/errors";
import { litres } from "@/lib/format";
import { SHIFT_LABELS, noonEnabledOn, visibleShifts, type MilkShiftName } from "@/lib/milk-shifts";
import { loadKhataBalance, loadKhataCollections, saveKhataMilkSale, type KhataMilkReceipt } from "@/lib/khata-milk";
import KhataReceipt from "./KhataReceipt";

type AllocationKind = "cash" | "khata" | "free" | "internal" | "wastage";
type EditTarget = { kind: "production" | "delivery" | "disposition"; id: string; category?: AllocationKind };
type SavedDelivery = Pick<MilkDelivery, "id" | "customer_id" | "litres" | "rate" | "amount" | "amount_override" | "receipt_account_id">;
type MilkActivity = {
  id: string; date: string; at: string | null; shift: MilkShiftName | null; category: string;
  details: string; quantity: number; amount: number | null; edit: EditTarget | null; readOnly?: boolean;
};

const control = "min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink shadow-sm outline-none focus:border-berseem focus:ring-2 focus:ring-berseem/15 disabled:cursor-not-allowed disabled:bg-ground";
const categories: { id: AllocationKind; label: string; icon: string }[] = [
  { id: "cash", label: "Cash Sale", icon: "▣" },
  { id: "khata", label: "Khata Sale", icon: "▤" },
  { id: "free", label: "Free / Khairat", icon: "✿" },
  { id: "internal", label: "Farm / Home Use", icon: "⌂" },
  { id: "wastage", label: "Wastage", icon: "×" },
];

function Section({ title, icon, children, className = "", bodyClassName = "" }: { title: string; icon: string; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  return <section className={`min-w-0 overflow-hidden rounded-2xl border border-[#d8e5d4] bg-white shadow-sm ${className}`}>
    <div className="flex min-h-9 items-center gap-2 bg-berseem-deep px-3 text-white sm:px-4">
      <span aria-hidden="true" className="text-lg leading-none">{icon}</span><h2 className="font-display text-base font-bold sm:text-[17px]">{title}</h2>
    </div>
    <div className={`p-3 sm:p-3.5 ${bodyClassName}`}>{children}</div>
  </section>;
}

function Labeled({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`block min-w-0 text-sm font-semibold leading-tight text-ink ${className}`}><span className="mb-1 block">{label}</span>{children}</label>;
}

function SummaryLoading({ error, retry }: { error?: unknown; retry: () => void }) {
  if (!error) return <p role="status" className="px-3 py-2 text-sm text-muted">Aaj ka saved doodh hisaab load ho raha hai…</p>;
  return <p role="alert" className="px-3 py-2 text-sm text-udhaar">Saved doodh ka hisaab nahi khula: {friendlyError(error)} <button type="button" onClick={retry} className="font-semibold underline">Dobara koshish</button></p>;
}

function MilkDaySummary({ query, date, data }: { query: UseQueryResult<MilkDayDistribution, Error>; date: string; data: FarmData }) {
  const collections = useQuery({ queryKey: ["khata-collections", date], queryFn: () => loadKhataCollections(date) });
  if (!query.data) return <Section title="Milk Stock Summary" icon="▥"><SummaryLoading error={query.error} retry={() => void query.refetch()} /></Section>;
  const row = query.data;
  return <div className="grid min-w-0 gap-2 lg:grid-cols-[1.06fr_.94fr]">
    <Section title="Milk Stock Summary" icon="▥" className="bg-berseem-deep text-white" bodyClassName="bg-berseem-deep">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-white sm:grid-cols-5 lg:gap-x-2">
        {[["Previous Chiller Closing", row.opening_litres], ["Today's Production", row.produced_litres], ["Total Available", row.available_litres], ["Total Allocated", row.allocated_litres], ["Milk hold", data.dispositions.filter((entry) => entry.milk_date === date && entry.disposition_type === "withheld").reduce((total, entry) => total + entry.litres, 0)]].map(([label, value]) => <div key={String(label)} className="min-w-0 border-r border-white/25 pr-1 last:border-0"><dt className="text-[11px] leading-tight text-white/80">{label}</dt><dd className="mt-1 font-display text-lg font-bold leading-none">{litres(Number(value))}</dd></div>)}
        <div className="col-span-2 flex items-center justify-between rounded-lg bg-emerald-50 px-2.5 py-1.5 text-berseem-deep sm:col-span-1 sm:flex-col sm:items-start sm:justify-center"><dt className="text-[11px] font-semibold leading-tight">Remaining Chiller Stock</dt><dd className="font-display text-lg font-bold leading-none">{litres(row.remaining_litres)}</dd></div>
      </dl>
    </Section>
    <Section title="Today's Sales Summary" icon="🛒" className="bg-[#f2f7ed]">
      <dl className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4 sm:gap-1">
        <div className="border-r border-line pr-1"><dt className="text-xs text-muted">Cash Sale</dt><dd className="mt-0.5 font-bold">{litres(row.cash_litres)}</dd><dd className="text-xs text-muted">{money(row.cash_sale_amount)}</dd></div>
        <div className="border-r border-line pr-1"><dt className="text-xs text-muted">Khata Sale</dt><dd className="mt-0.5 font-bold">{litres(row.khata_litres)}</dd><dd className="text-xs text-muted">{money(row.khata_amount)}</dd></div>
        <div className="border-r border-line pr-1"><dt className="text-xs text-muted">Total Milk Sold</dt><dd className="mt-0.5 font-display text-lg font-bold">{litres(row.cash_litres + row.khata_litres)}</dd></div>
        <div><dt className="text-xs text-muted">Total Sales Amount</dt><dd className="mt-0.5 font-display text-lg font-bold">{money(row.cash_sale_amount + row.khata_amount)}</dd></div>
      </dl>
      {collections.isPending && <p role="status" className="mt-2 text-xs text-muted">Wusooli load ho rahi hai…</p>}
      {collections.isError && <p role="alert" className="mt-2 text-xs text-udhaar">{friendlyError(collections.error)} <button type="button" className="min-h-11 underline" onClick={() => void collections.refetch()}>Dobara</button></p>}
      {collections.data && <p className="mt-2 text-center text-sm">Is din ki Khata wusooli <strong>{money(collections.data.received)}</strong></p>}
    </Section>
  </div>;
}

function AllocationBreakdown({ query, data, date }: { query: UseQueryResult<MilkDayDistribution, Error>; data: FarmData; date: string }) {
  if (!query.data) return null;
  const row = query.data;
  const heldLitres = data.dispositions.filter((entry) => entry.milk_date === date && entry.disposition_type === "withheld").reduce((total, entry) => total + entry.litres, 0);
  const items = [["Cash Sale", row.cash_litres], ["Khata Sale", row.khata_litres], ["Free / Khairat", row.free_litres], ["Farm / Home Use", row.farm_use_litres], ["Wastage", row.wasted_litres], ["Milk hold", heldLitres]] as const;
  return <section aria-labelledby="allocation-breakdown-title" className="rounded-xl border border-line bg-white px-3 py-2 shadow-sm">
    <h2 id="allocation-breakdown-title" className="mb-1.5 flex items-center gap-2 font-display text-sm font-bold"><span aria-hidden="true" className="text-berseem">◷</span>Today&apos;s Allocation Breakdown</h2>
    <dl className="grid grid-cols-2 gap-y-1 sm:grid-cols-3 lg:grid-cols-7">{items.map(([label, value]) => <div key={label} className="border-r border-line px-2 first:pl-0 last:border-0"><dt className="text-xs text-muted">{label}</dt><dd className="text-sm font-bold">{litres(value)}</dd></div>)}<div className="rounded-md bg-berseem-soft px-2 py-0.5"><dt className="text-xs text-berseem-deep">Total Allocated</dt><dd className="text-sm font-bold text-berseem-deep">{litres(row.allocated_litres)}</dd></div></dl>
  </section>;
}

function activityRows(data: FarmData, date: string): MilkActivity[] {
  const rows: MilkActivity[] = [];
  const shifts = new Map(data.shifts.map((row) => [row.id, row]));
  for (const row of data.shifts.filter((entry) => entry.milk_date === date)) rows.push({
    id: row.id, date, at: row.updated_at ?? row.created_at ?? null, shift: row.shift, category: "Production",
    details: row.mode === "per_animal" ? "Har janwar ki production" : "Kul milk production", quantity: row.total_litres, amount: null,
    edit: { kind: "production", id: row.id },
  });
  for (const row of data.deliveries.filter((entry) => entry.delivery_date === date)) {
    const customer = data.customers.find((entry) => entry.id === row.customer_id);
    const category: AllocationKind | null = customer?.kind === "cash" ? "cash" : customer?.kind === "free" ? "free" : "khata";
    rows.push({ id: row.id, date, at: row.created_at ?? null, shift: row.shift,
      category: customer?.kind === "cash" ? "Cash Sale" : customer?.kind === "free" ? "Purani Free Entry" : "Khata Sale",
      details: customer?.name ?? "Customer", quantity: -row.litres, amount: customer?.kind === "free" ? null : row.amount,
      edit: category && customer?.active !== false ? { kind: "delivery", id: row.id, category } : null,
      readOnly: customer?.active === false });
  }
  for (const row of data.dispositions.filter((entry) => entry.milk_date === date)) {
    const shift = row.shift_id ? shifts.get(row.shift_id)?.shift ?? null : null;
    const category: AllocationKind | undefined = row.disposition_type === "withheld" ? undefined : row.disposition_type;
    rows.push({ id: row.id, date, at: row.updated_at ?? row.created_at ?? null, shift,
      category: row.disposition_type === "withheld" ? "Milk withdrawal hold" : row.disposition_type === "free" ? "Free / Khairat" : row.disposition_type === "internal" ? "Farm / Home Use" : "Wastage",
      details: row.disposition_type === "withheld" ? "Sale roki hui milk · vet/label hold" : row.recipient || row.note || row.category, quantity: -row.litres, amount: null,
      edit: shift && category ? { kind: "disposition", id: row.id, category } : null });
  }
  return rows.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")).slice(0, 12);
}

function timeLabel(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? "—" : parsed.toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi" });
}

function RecentMilkActivity({ data, date, onEdit }: { data: FarmData; date: string; onEdit: (row: MilkActivity) => void }) {
  const [showMore, setShowMore] = useState(false);
  const rows = activityRows(data, date);
  return <section aria-labelledby="recent-milk-title" className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
    <div className="flex min-h-9 items-center justify-between gap-2 border-b border-line px-3">
      <h2 id="recent-milk-title" className="flex items-center gap-2 font-display text-base font-bold"><span aria-hidden="true" className="text-berseem">◷</span>Recent Milk Activity</h2>
      <button type="button" onClick={() => setShowMore((value) => !value)} className="min-h-8 rounded-lg border border-line px-2.5 text-xs font-semibold">{showMore ? "Kam dikhayein" : "View All →"}</button>
    </div>
    {!rows.length ? <p className="px-3 py-3 text-sm text-muted">Is tareekh ke liye abhi doodh activity nahi. Pehli entry save hone ke baad yahan dikhegi.</p> : <div className={`${showMore ? "max-h-64" : "max-h-[154px]"} overflow-auto`}>
      <table className="w-full min-w-[780px] border-collapse text-left text-xs sm:text-sm">
        <thead className="sticky top-0 z-[1] bg-ground text-[11px] font-semibold text-muted"><tr>{["Entry #", "Date & Time", "Shift", "Type", "Customer / Details", "Quantity", "Amount", ""].map((label) => <th key={label} className="whitespace-nowrap px-2 py-1.5">{label}</th>)}</tr></thead>
        <tbody>{rows.slice(0, showMore ? 12 : 4).map((row) => <tr key={`${row.category}-${row.id}`} className="border-t border-line/70 hover:bg-ground/60">
          <td className="whitespace-nowrap px-2 py-1 font-mono text-xs">ME-{row.id.replaceAll("-", "").slice(0, 4).toUpperCase()}</td>
          <td className="whitespace-nowrap px-2 py-1">{longDate(row.date)} {row.at ? `· ${timeLabel(row.at)}` : ""}</td>
          <td className="whitespace-nowrap px-2 py-1">{row.shift ? SHIFT_LABELS[row.shift] : "—"}</td>
          <td className="whitespace-nowrap px-2 py-1"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${row.category === "Production" ? "bg-berseem-soft text-berseem-deep" : row.category === "Wastage" ? "bg-red-50 text-red-700" : "bg-ground text-ink"}`}>{row.category}</span></td>
          <td className="max-w-48 truncate px-2 py-1" title={row.details}>{row.details}</td>
          <td className="whitespace-nowrap px-2 py-1 font-semibold">{row.quantity < 0 ? "−" : "+"}{litres(Math.abs(row.quantity))}</td>
          <td className="whitespace-nowrap px-2 py-1">{row.amount === null ? "—" : money(row.amount)}</td>
          <td className="px-2 py-1">{row.edit && <button type="button" onClick={() => onEdit(row)} className="min-h-8 rounded-md px-2 font-semibold text-berseem-deep underline">Edit</button>}{row.readOnly && <span className="whitespace-nowrap px-2 text-xs text-muted" title="Purani delivery history ke liye mehfooz hai">Band · history</span>}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

function ShiftProduction({ data, date, shift, summary, savedDeliveries, savedDispositions, version, message, onMessage, onVersion, onSaved }: {
  data: FarmData; date: string; shift: MilkShiftName; summary: MilkDayDistribution | undefined;
  savedDeliveries: SavedDelivery[]; savedDispositions: MilkDisposition[]; version: string | null;
  message: string; onMessage: (value: string) => void;
  onVersion: (value: string) => void; onSaved: () => Promise<void>;
}) {
  const existing = data.shifts.find((row) => row.milk_date === date && row.shift === shift);
  const animals = milkShiftAnimals(data, existing?.id, date, data.today);
  const activeWithdrawals = data.milkWithdrawals.filter((period) => period.starts_on <= date && period.until_date >= date && !period.voided_at);
  const [mode, setMode] = useState<"total" | "per_animal">(existing?.mode ?? "total");
  const [total, setTotal] = useState(existing ? String(existing.total_litres) : "");
  const [animalValues, setAnimalValues] = useState<Record<string, string>>(() => Object.fromEntries(animals.map((animal) => {
    const row = data.animalMilk.find((entry) => entry.shift_id === existing?.id && entry.animal_id === animal.id);
    return [animal.id, row ? String(row.litres) : ""];
  })));
  const [note, setNote] = useState(existing?.notes ?? "");
  const [quality, setQuality] = useState<Record<MilkQualityField, string>>(() => ({
    fat_percent: existing?.fat_percent == null ? "" : String(existing.fat_percent),
    snf_percent: existing?.snf_percent == null ? "" : String(existing.snf_percent),
    lr: existing?.lr == null ? "" : String(existing.lr),
    temperature_c: existing?.temperature_c == null ? "" : String(existing.temperature_c),
  }));
  const [qualityOpen, setQualityOpen] = useState(Boolean(existing && milkQualityDisplay(existing).length));
  const [reason, setReason] = useState("");
  const [needReason, setNeedReason] = useState(false);
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState("");
  const [qualityWarning, setQualityWarning] = useState<MilkQualityField[]>([]);
  const qualityConfirmed = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const qualityRefs = useRef<Partial<Record<MilkQualityField, HTMLInputElement | null>>>({});
  const parsedAnimals = useMemo(() => {
    try { if (mode === "total" && !total.trim()) return { rows: [], total: 0, error: "Kul doodh likhein. Production na hui ho to 0 likhein." }; const rows = mode === "per_animal" ? animalMilkRows(animals, animalValues) : []; return { rows, total: mode === "per_animal" ? sumMilkLitres(rows.map((row) => row.litres)) : milkLitres(total, 5000), error: "" }; }
    catch (problem) { return { rows: [], total: 0, error: friendlyError(problem) }; }
  }, [mode, animals, animalValues, total]);
  const opening = summary ? milkShiftOpeningStock(summary.opening_litres, summary.shifts, shift) : 0;
  const canSave = !!summary && !busy && !parsedAnimals.error && note.length <= 500;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(""); onMessage("");
    if (!summary) { setError("Doodh stock ka saved hisaab pehle load hone dein."); return; }
    if ((existing || version) && reason.trim().length < 3) { setNeedReason(true); setError("Is saved shift ki tabdeeli ke liye wajah likhein."); return; }
    if (parsedAnimals.error) { setError(parsedAnimals.error); return; }
    if (note.length > 500) { setError("Shift note 500 harf tak rakhein."); return; }
    let parsedQuality;
    try { parsedQuality = parseMilkQuality(quality); }
    catch (problem) {
      setError(friendlyError(problem));
      const message = problem instanceof Error ? problem.message : "";
      const invalidField = (Object.keys(quality) as MilkQualityField[]).find((field) => message.toLowerCase().includes(milkQualityLabel(field).toLowerCase()));
      qualityRefs.current[invalidField ?? "fat_percent"]?.focus();
      return;
    }
    const warnings = milkQualityWarnings(parsedQuality);
    if (warnings.length && !qualityConfirmed.current) { setQualityWarning(warnings); return; }
    qualityConfirmed.current = false;
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    try {
      const input = { date, shift, total: parsedAnimals.total, mode, animals: parsedAnimals.rows,
        deliveries: savedDeliveries.map(({ customer_id, litres: quantity }) => ({ customer_id, litres: quantity })),
        dispositions: savedDispositions.filter((row) => row.disposition_type !== "withheld").map(({ disposition_type, category, litres: quantity, recipient, note: detail }) => ({ disposition_type, category, litres: quantity, recipient, note: detail })),
        expectedUpdatedAt: version, notes: note.trim(), quality: parsedQuality,
        clearQuality: (Object.keys(quality) as MilkQualityField[]).filter((field) => existing?.[field] != null && !quality[field].trim()) };
      const updatedAt = existing || version
        ? await correctMilkEntry({ ...input, expectedUpdatedAt: version ?? existing?.updated_at ?? "", reason: reason.trim() })
        : await saveMilkEntry(input);
      onVersion(String(updatedAt));
      setTotal(String(parsedAnimals.total));
      setAnimalValues(Object.fromEntries(parsedAnimals.rows.map((row) => [row.animal_id, String(row.litres)])));
      setNote(note.trim()); setReason(""); setNeedReason(false);
      onMessage("Production save ho gayi; saved allocations aur chiller stock mehfooz hain.");
      await onSaved();
    } catch (problem) { setError(friendlyError(problem)); }
    finally { savingRef.current = false; setBusy(false); }
  };

  return <Section title="Milk Production Entry" icon="▣">
    <form ref={formRef} onSubmit={submit} className="grid min-w-0 gap-2">
      {activeWithdrawals.length > 0 && <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
        <strong>Milk sale hold is active through {shortDate(activeWithdrawals.reduce((latest, period) => period.until_date > latest ? period.until_date : latest, activeWithdrawals[0].until_date))}.</strong>
        {mode === "total"
          ? <><p className="mt-0.5">Total mode mein is shift ki poori nayi production hold hogi. Unaffected janwaron ka doodh sale karna ho to Per Animal mode chunein. Purana chiller stock alag se available reh sakta hai.</p><button type="button" onClick={() => setMode("per_animal")} className="mt-2 min-h-10 rounded-lg border border-amber-800/40 bg-white px-3 font-semibold text-amber-950 underline">Per Animal par jayein</button></>
          : <p className="mt-0.5">Held janwaron ka doodh sale, Khata, company aur Galla se alag rahega. In litres se koi aamdani ya customer baqaya nahi banega.</p>}
      </div>}
      <div className="grid min-w-0 items-end gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(118px,.8fr)_minmax(180px,1.35fr)_minmax(160px,1.1fr)_minmax(190px,1.35fr)_auto]">
        <div className="min-w-0"><p className="mb-1 block text-sm font-semibold leading-tight text-ink">Production Mode</p><div className="flex min-h-11 rounded-xl border border-line bg-ground p-1">
          <button type="button" aria-pressed={mode === "total"} onClick={() => setMode("total")} className={`flex-1 rounded-lg px-2 text-sm font-bold ${mode === "total" ? "bg-berseem-deep text-white shadow" : "text-muted"}`}>Total · Kul</button>
          <button type="button" aria-pressed={mode === "per_animal"} onClick={() => setMode("per_animal")} className={`flex-1 rounded-lg px-2 text-sm font-bold ${mode === "per_animal" ? "bg-berseem-deep text-white shadow" : "text-muted"}`}>Per Animal</button>
        </div></div>
        {mode === "total" ? <Labeled label="Total Milk Produced (Litres)"><input aria-label="Total Milk Produced (Litres)" type="number" min="0" max="5000" step="0.01" inputMode="decimal" value={total} onChange={(event) => setTotal(event.target.value)} className={control} placeholder="0.00" /></Labeled> : <div className="min-w-0"><p className="mb-1 text-sm font-semibold">Total from animals</p><div className="flex min-h-11 items-center rounded-xl border border-line bg-[#f2f7ed] px-3 font-bold">{parsedAnimals.error ? "—" : litres(parsedAnimals.total)}</div></div>}
        <Labeled label="Shift Note (Optional)"><input aria-label="Shift Note (Optional)" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} className={control} placeholder="Misal: normal production" /></Labeled>
        <div className={`self-end ${qualityOpen ? "hidden sm:block" : ""}`}><button type="submit" disabled={!canSave} className="min-h-11 w-full rounded-xl bg-berseem px-4 font-bold text-white shadow-sm hover:bg-berseem-deep disabled:opacity-50 sm:w-auto">{busy ? "Save ho raha hai…" : "▣  Save Production"}</button></div>
      </div>
      <details className="rounded-xl border border-line bg-ground px-3 py-2" open={qualityOpen} onToggle={(event) => setQualityOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer font-semibold text-ink">Doodh ki quality (optional){existing && milkQualityDisplay(existing).length ? ` · ${milkQualityDisplay(existing).join(" · ")}` : ""}</summary>
        <p className="mt-1 text-xs text-muted">Kul ya per-animal production ke liye aik hi reading. Khali chhorne par quality save nahi hogi.</p>
        <div className="mt-2 grid gap-2 min-[360px]:grid-cols-2 lg:grid-cols-4">
          <Labeled label="Fat %"><div className="relative"><input ref={(element) => { qualityRefs.current.fat_percent = element; }} aria-label="Fat percent" value={quality.fat_percent} inputMode="decimal" onChange={(event) => setQuality((current) => ({ ...current, fat_percent: event.target.value }))} className={`${control} pr-8`} placeholder="e.g. 4.2" /><span className="pointer-events-none absolute right-3 top-3 text-sm text-muted">%</span></div></Labeled>
          <Labeled label="SNF %"><div className="relative"><input ref={(element) => { qualityRefs.current.snf_percent = element; }} aria-label="SNF percent" value={quality.snf_percent} inputMode="decimal" onChange={(event) => setQuality((current) => ({ ...current, snf_percent: event.target.value }))} className={`${control} pr-8`} placeholder="e.g. 8.5" /><span className="pointer-events-none absolute right-3 top-3 text-sm text-muted">%</span></div></Labeled>
          <Labeled label="LR"><input ref={(element) => { qualityRefs.current.lr = element; }} aria-label="LR" value={quality.lr} inputMode="decimal" onChange={(event) => setQuality((current) => ({ ...current, lr: event.target.value }))} className={control} placeholder="e.g. 28" /></Labeled>
          <Labeled label="Temperature"><div className="relative"><input ref={(element) => { qualityRefs.current.temperature_c = element; }} aria-label="Temperature celsius" value={quality.temperature_c} inputMode="decimal" onChange={(event) => setQuality((current) => ({ ...current, temperature_c: event.target.value }))} className={`${control} pr-9`} placeholder="e.g. 4" /><span className="pointer-events-none absolute right-3 top-3 text-sm text-muted">°C</span></div></Labeled>
        </div>
      </details>
      {qualityOpen && <div className="sticky bottom-[76px] z-20 -mx-1 rounded-xl border border-line bg-white/95 p-2 shadow-lg backdrop-blur sm:hidden"><button type="submit" disabled={!canSave} className="min-h-11 w-full rounded-xl bg-berseem px-4 font-bold text-white shadow-sm disabled:opacity-50">{busy ? "Save ho raha hai…" : "▣  Save Production"}</button></div>}
      {mode === "per_animal" && <div className="max-h-48 overflow-auto rounded-xl border border-line bg-ground/60 p-2"><ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{animals.map((animal) => {
        const withdrawal = activeWithdrawals.filter((period) => period.animal_id === animal.id).sort((a, b) => b.until_date.localeCompare(a.until_date))[0];
        return <li key={animal.id} className="flex min-h-10 items-center gap-2 rounded-lg bg-white px-2"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{animal.tag} · {animal.name || animal.breed || "Janwar"}</span>{withdrawal && <span className="block text-[11px] font-semibold text-amber-800">Hold · {shortDate(withdrawal.until_date)} tak</span>}</span><button type="button" aria-label={`${animal.tag} kam`} onClick={() => setAnimalValues((current) => ({ ...current, [animal.id]: String(Math.max(0, Math.round(((Number(current[animal.id]) || 0) - 0.5) * 100) / 100)) }))} className="flex h-9 w-9 items-center justify-center rounded-lg border border-line"><MinusIcon width={16} height={16} /></button><input aria-label={`${animal.tag} litres`} type="number" min="0" max="60" step="0.01" inputMode="decimal" value={animalValues[animal.id] ?? ""} onChange={(event) => setAnimalValues((current) => ({ ...current, [animal.id]: event.target.value }))} className="h-9 w-20 rounded-lg border border-line px-1 text-center text-sm font-bold" placeholder="0.00" /><button type="button" aria-label={`${animal.tag} zyada`} onClick={() => setAnimalValues((current) => ({ ...current, [animal.id]: String(Math.min(60, Math.round(((Number(current[animal.id]) || 0) + 0.5) * 100) / 100)) }))} className="flex h-9 w-9 items-center justify-center rounded-lg border border-line"><PlusIcon width={16} height={16} /></button></li>;
      })}</ul>{!animals.length && <p className="text-sm text-muted">Is tareekh ke liye doodh dene walay janwar nahi mile.</p>}</div>}
      {parsedAnimals.error && <p role="alert" className="text-xs text-udhaar">{parsedAnimals.error}</p>}
      {needReason && <Labeled label="Tabdeeli ki wajah (audit ke liye zaroori)"><input aria-label="Tabdeeli ki wajah" value={reason} minLength={3} maxLength={500} onChange={(event) => setReason(event.target.value)} className={control} placeholder="Misal: dobara naap kar durust kiya" /></Labeled>}
      {error && <p role="alert" className="text-sm font-semibold text-udhaar">{error}</p>}{message && <p role="status" className="text-sm font-semibold text-berseem-deep">{message}</p>}
      {summary && <dl className="grid grid-cols-2 gap-2 rounded-xl bg-[#eff6ea] px-3 py-2 sm:grid-cols-4">
        {[["Previous Chiller Closing", opening], ["Today's Production", summary.produced_litres], ["Total Available Milk", summary.available_litres]].map(([label, value]) => <div key={String(label)} className="flex min-w-0 items-center gap-2 border-r border-[#b7cbb1] pr-2 last:border-0"><span aria-hidden="true" className="text-lg text-berseem">{label === "Previous Chiller Closing" ? "▣" : "●"}</span><div className="min-w-0"><dt className="truncate text-[11px] font-semibold text-muted">{label}</dt><dd className="font-display text-base font-bold leading-tight">{litres(Number(value))}</dd></div></div>)}
        <p className="col-span-2 flex items-center text-xs text-berseem-deep sm:col-span-1">Production Subah, Dopehr aur Shaam mein jama hoti hai.</p>
      </dl>}
    </form>
    {qualityWarning.length > 0 && <ConfirmActionDialog title="Kya yeh sahi hai?" message={`${qualityWarning.map(milkQualityLabel).join(", ")} ki reading aam range se bahar hai. Agar meter reading theek hai to save kar dein.`} confirmLabel="Haan, save karein" cancelLabel="Durust karein" onCancel={() => { const first = qualityWarning[0]; setQualityWarning([]); window.setTimeout(() => qualityRefs.current[first]?.focus(), 0); }} onConfirm={() => { qualityConfirmed.current = true; setQualityWarning([]); formRef.current?.requestSubmit(); }} />}
  </Section>;
}

function AllocationForm({ data, date, shift, summary, version, savedDeliveries, savedDispositions, onVersion, onSave, editTarget }: {
  data: FarmData; date: string; shift: MilkShiftName; summary: MilkDayDistribution | undefined; version: string | null;
  savedDeliveries: SavedDelivery[]; savedDispositions: MilkDisposition[]; onVersion: (value: string) => void;
  onSave: (deliveries: SavedDelivery[], dispositions: MilkDisposition[], version: string) => void; editTarget: EditTarget | null;
}) {
  const qc = useQueryClient();
  const existing = data.shifts.find((row) => row.milk_date === date && row.shift === shift);
  const currentDeliveries = data.deliveries.filter((row) => row.delivery_date === date && row.shift === shift);
  const cashCustomers = [...milkShiftCustomers(data, date, shift).filter((customer) => customer.kind === "cash"), ...localMilkShiftCustomers(data, date, shift)];
  const cashCustomerFromSaved = currentDeliveries.find((row) => data.customers.find((customer) => customer.id === row.customer_id)?.kind === "cash");
  const defaultCashCustomer = cashCustomers.find((customer) => customer.id === cashCustomerFromSaved?.customer_id) ?? cashCustomers[0];
  const creditCustomers = milkShiftCustomers(data, date, shift).filter((customer) => customer.kind !== "cash" && customer.kind !== "free");
  const receiptAccounts = data.accounts.filter((account) => ["cash", "bank"].includes(account.kind) && account.active && account.opening_date <= date);
  const farmCash = receiptAccounts.find((account) => account.is_farm_cash);
  const [category, setCategory] = useState<AllocationKind>(editTarget?.category ?? "cash");
  const deliveryTarget = editTarget?.kind === "delivery" ? data.deliveries.find((row) => row.id === editTarget.id) : undefined;
  const dispositionTarget = editTarget?.kind === "disposition" ? data.dispositions.find((row) => row.id === editTarget.id) : undefined;
  const isLegacyFreeDelivery = category === "free" && !!deliveryTarget && data.customers.find((customer) => customer.id === deliveryTarget.customer_id)?.kind === "free";
  const cashCustomerId = deliveryTarget && data.customers.find((customer) => customer.id === deliveryTarget.customer_id)?.kind === "cash" ? deliveryTarget.customer_id : defaultCashCustomer?.id ?? "";
  const cashCustomer = cashCustomers.find((customer) => customer.id === cashCustomerId) ?? defaultCashCustomer;
  const [cashQuantity, setCashQuantity] = useState(deliveryTarget && editTarget?.category === "cash" ? String(deliveryTarget.litres) : "");
  const initialCashRate = deliveryTarget && editTarget?.category === "cash" ? deliveryTarget.rate ?? customerRate(data, cashCustomer?.id ?? "", date) : customerRate(data, cashCustomer?.id ?? "", date);
  const [cashRateInput, setCashRateInput] = useState(initialCashRate ? String(initialCashRate) : "");
  const [cashAmountInput, setCashAmountInput] = useState(deliveryTarget && editTarget?.category === "cash" ? String(deliveryTarget.amount.toFixed(2)) : "");
  const [cashPriceMode, setCashPriceMode] = useState<"rate" | "amount">(deliveryTarget?.amount_override != null ? "amount" : "rate");
  const [cashReceiptAccountId, setCashReceiptAccountId] = useState(deliveryTarget?.receipt_account_id ?? farmCash?.id ?? receiptAccounts[0]?.id ?? "");
  const [search, setSearch] = useState("");
  const [customerId, setCustomerId] = useState(deliveryTarget && editTarget?.category === "khata" ? deliveryTarget.customer_id : "");
  const [khataQuantity, setKhataQuantity] = useState(deliveryTarget && editTarget?.category === "khata" ? String(deliveryTarget.litres) : "");
  const availableCreditCustomers = creditCustomers.filter((customer) => customer.active);
  const selectedCustomer = availableCreditCustomers.find((customer) => customer.id === customerId);
  const savedKhata = savedDeliveries.find((row) => row.customer_id === customerId);
  const closedDeliveryEdit = Boolean(deliveryTarget && editTarget?.category === "khata" && category === "khata"
    && customerId === deliveryTarget.customer_id && data.customers.find((customer) => customer.id === deliveryTarget.customer_id)?.active === false);
  const [khataRateInput, setKhataRateInput] = useState("");
  const companyRate = selectedCustomer?.kind === "company" ? companyRateQuote(data, customerId, date, existing) : 0;
  const companyHasRateChart = selectedCustomer?.kind === "company"
    && data.rates.some((item) => item.customer_id === selectedCustomer.id && item.effective_from <= date);
  const khataRate = savedKhata?.rate ?? (khataRateInput === "" ? (selectedCustomer?.kind === "company" ? companyRate : customerRate(data, customerId, date)) : Number(khataRateInput));
  const [received, setReceived] = useState("");
  const [advance, setAdvance] = useState("");
  const [paymentDate, setPaymentDate] = useState(date);
  const [accountId, setAccountId] = useState(farmCash?.id ?? "");
  const [receipt, setReceipt] = useState<KhataMilkReceipt | null>(null);
  const saleAttempt = useRef<{ key: string; id: string } | null>(null);
  const smartKhata = category === "khata" && !(editTarget?.category === "khata" && deliveryTarget?.id === savedKhata?.id)
    && (selectedCustomer?.kind === "regular" || selectedCustomer?.kind === "contractor");
  const balance = useQuery({ queryKey: ["khata-balance", customerId], queryFn: () => loadKhataBalance(customerId), enabled: smartKhata });
  const previous = balance.data ?? 0;
  const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
  const khataBill = roundMoney(roundMoney((savedKhata?.litres ?? 0) + (Number(khataQuantity) || 0)) * khataRate - (savedKhata?.amount ?? 0));
  const maxAdvance = Math.min(Math.max(0, -previous), Math.max(0, roundMoney(khataBill)));
  const advanceUsed = advance === "" ? maxAdvance : Number(advance);
  const paymentAccounts = data.accounts.filter((account) => account.active && ["cash", "bank"].includes(account.kind) && account.opening_date <= paymentDate);
  const [freeRecipient, setFreeRecipient] = useState(dispositionTarget?.disposition_type === "free" ? dispositionTarget.recipient ?? "" : isLegacyFreeDelivery ? data.customers.find((customer) => customer.id === deliveryTarget?.customer_id)?.name ?? "" : "");
  const [freeQuantity, setFreeQuantity] = useState(dispositionTarget?.disposition_type === "free" ? String(dispositionTarget.litres) : isLegacyFreeDelivery ? String(deliveryTarget?.litres ?? "") : "");
  const [freeNote, setFreeNote] = useState(dispositionTarget?.disposition_type === "free" ? dispositionTarget.note ?? "" : "");
  const [usageType, setUsageType] = useState<"owner_home" | "farm_use">(dispositionTarget?.disposition_type === "internal" ? dispositionTarget.category as "owner_home" | "farm_use" : "owner_home");
  const [usageQuantity, setUsageQuantity] = useState(dispositionTarget?.disposition_type === "internal" ? String(dispositionTarget.litres) : "");
  const [usageNote, setUsageNote] = useState(dispositionTarget?.disposition_type === "internal" ? dispositionTarget.note ?? "" : "");
  const [wasteReason, setWasteReason] = useState(dispositionTarget?.disposition_type === "wastage" ? dispositionTarget.note ?? "" : "");
  const [wasteQuantity, setWasteQuantity] = useState(dispositionTarget?.disposition_type === "wastage" ? String(dispositionTarget.litres) : "");
  const [wasteNote, setWasteNote] = useState("");
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editingDeliveryId, setEditingDeliveryId] = useState(deliveryTarget?.id ?? "");
  const [editingDispositionId, setEditingDispositionId] = useState(dispositionTarget?.id ?? "");
  const filteredCustomers = availableCreditCustomers.filter((customer) => `${customer.name} ${customer.phone ?? ""} ${customer.id}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).slice(0, 6);
  const dayRemaining = summary?.remaining_litres ?? 0;
  const allocated = summary?.allocated_litres ?? 0;
  const quantityFor = () => {
    if (category === "cash") return milkLitres(cashQuantity, 3000);
    if (category === "khata") return milkLitres(khataQuantity, 3000);
    if (category === "free") return milkLitres(freeQuantity, 5000);
    if (category === "internal") return milkLitres(usageQuantity, 5000);
    return milkLitres(wasteQuantity, 5000);
  };

  const cashRate = Number(cashRateInput) || 0;
  const cashQuantityNumber = Number(cashQuantity) || 0;
  const cashAmount = cashPriceMode === "amount" ? Number(cashAmountInput) || 0 : Math.round(cashQuantityNumber * cashRate * 100) / 100;
  const shownCashRate = cashPriceMode === "amount" && cashQuantityNumber > 0
    ? Number((cashAmount / cashQuantityNumber).toFixed(2)) : cashRate;
  const addDelivery = (rows: SavedDelivery[], customer: string, quantity: number, rate: number, editId: string, receiptAccountId: string | null = null, manualAmount: number | null = null): SavedDelivery[] => {
    const deliveryAmount = manualAmount ?? Math.round(quantity * rate * 100) / 100;
    if (editId) return rows.map((row) => row.id === editId ? { ...row, litres: quantity, amount: deliveryAmount, rate, amount_override: manualAmount, receipt_account_id: receiptAccountId ?? row.receipt_account_id } : row);
    const index = rows.findIndex((row) => row.customer_id === customer);
    if (index < 0) return [...rows, { id: `pending-delivery-${date}-${shift}-${rows.length}`, customer_id: customer, litres: quantity, rate, amount: deliveryAmount, amount_override: manualAmount, receipt_account_id: receiptAccountId }];
    return rows.map((row, i) => {
      if (i !== index) return row;
      const totalLitres = sumMilkLitres([row.litres, quantity]);
      const isCash = data.customers.find((entry) => entry.id === customer)?.kind === "cash";
      const totalAmount = isCash ? Math.round((row.amount + deliveryAmount) * 100) / 100 : manualAmount ?? Math.round(totalLitres * rate * 100) / 100;
      const blendedRate = isCash ? Number((totalAmount / totalLitres).toFixed(2)) : rate;
      return { ...row, litres: totalLitres, amount: totalAmount, rate: blendedRate, amount_override: isCash ? totalAmount : manualAmount, receipt_account_id: receiptAccountId ?? row.receipt_account_id };
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(""); setMessage("");
    if (!summary) { setError("Milk stock ka saved hisaab load hone dein."); return; }
    if (closedDeliveryEdit) { setError("Khata band hai. Purani delivery badalne se pehle Khata dobara Chalu karein."); return; }
    let quantity: number;
    try { quantity = quantityFor(); }
    catch (problem) { setError(friendlyError(problem)); return; }
    if (quantity <= 0) { setError("Doodh ki miktar 0 se zyada likhein."); return; }
    const editCredit = editTarget?.category === category ? deliveryTarget?.litres ?? dispositionTarget?.litres ?? 0 : 0;
    if (quantity > dayRemaining + editCredit) { setError("Dastiyab chiller stock se zyada doodh sell ya allocate nahi kar sakte."); return; }
    if (category === "cash" && (!cashCustomer || !cashRate || !Number.isFinite(cashRate) || cashRate > 1000000)) { setError("Naqd sale ka sahi rate darj karein."); return; }
    if (category === "cash" && (!cashAmount || !Number.isFinite(cashAmount) || cashAmount > 9999999999 || !cashReceiptAccountId)) { setError("Kul raqam aur receiving account check karein."); return; }
    if (category === "cash" && !receiptAccounts.some((account) => account.id === cashReceiptAccountId)) { setError("Chalu cash ya bank receiving account chunein."); return; }
    if (category === "khata" && (!selectedCustomer || !(khataRate > 0 && khataRate <= 1000000))) { setError("Khata customer aur sahi rate chunein."); return; }
    if (smartKhata && (balance.data === undefined || advanceUsed > maxAdvance || advanceUsed < 0
      || (Number(received) > 0 && (!paymentDate || !paymentAccounts.some((account) => account.id === accountId))))) {
      setError("Khata balance, advance, wusooli ki tareekh aur account check karein."); return;
    }
    if (category === "free" && freeRecipient.trim().length < 3 && freeNote.trim().length < 3) { setError("Recipient ya note mein kam az kam 3 harf likhein."); return; }
    if (category === "wastage" && wasteReason.trim().length < 3) { setError("Wastage ki wajah kam az kam 3 harf likhein."); return; }
    if (freeNote.length > 500 || usageNote.length > 500 || wasteNote.length > 500 || (category === "wastage" && wasteReason.trim().length + wasteNote.trim().length + 3 > 500)) { setError("Note 500 harf tak likhein."); return; }
    const nextDeliveries = [...savedDeliveries];
    const nextDispositions = savedDispositions.filter((row) => row.disposition_type !== "withheld");
    if (category === "cash") nextDeliveries.splice(0, nextDeliveries.length, ...addDelivery(nextDeliveries, cashCustomer!.id, quantity, cashRate, editingDeliveryId, cashReceiptAccountId, cashPriceMode === "amount" ? cashAmount : null));
    if (category === "khata") nextDeliveries.splice(0, nextDeliveries.length, ...addDelivery(nextDeliveries, selectedCustomer!.id, quantity, khataRate, editingDeliveryId));
    if (isLegacyFreeDelivery) nextDeliveries.splice(0, nextDeliveries.length, ...addDelivery(nextDeliveries, deliveryTarget!.customer_id, quantity, 0, editingDeliveryId));
    const newDisposition: MilkDispositionInput | null = category === "free" ? { disposition_type: "free", category: "charity", litres: quantity, recipient: freeRecipient.trim() || null, note: freeNote.trim() || null }
      : category === "internal" ? { disposition_type: "internal", category: usageType, litres: quantity, recipient: null, note: usageNote.trim() || null }
      : category === "wastage" ? { disposition_type: "wastage", category: "other", litres: quantity, recipient: null, note: [wasteReason.trim(), wasteNote.trim()].filter(Boolean).join(" — ") }
      : null;
    if (newDisposition && !isLegacyFreeDelivery) {
      const localId = `pending-${date}-${shift}-${nextDispositions.length}`;
      const row = { ...newDisposition, id: editingDispositionId || localId, milk_date: date, shift_id: existing?.id ?? null, created_by: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as MilkDisposition;
      const index = editingDispositionId ? nextDispositions.findIndex((entry) => entry.id === editingDispositionId) : -1;
      if (index >= 0) nextDispositions[index] = row; else nextDispositions.push(row);
    }
    const stockShift = data.shifts.find((row) => row.milk_date === date && row.shift === shift);
    const animalRows = data.animalMilk.filter((row) => row.shift_id === stockShift?.id).map((row) => ({ animal_id: row.animal_id, litres: row.litres }));
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    try {
      const payload = { date, shift, total: amount(stockShift?.total_litres), mode: stockShift?.mode ?? "total" as const,
        animals: stockShift?.mode === "per_animal" ? animalRows : [],
        deliveries: nextDeliveries.map(({ customer_id, litres: value, rate, amount_override, receipt_account_id }) => ({ customer_id, litres: value, rate, amount_override, receipt_account_id })),
        dispositions: nextDispositions.map(({ disposition_type, category: type, litres: value, recipient, note: detail }) => ({ disposition_type, category: type, litres: value, recipient, note: detail })),
        expectedUpdatedAt: version, notes: stockShift?.notes ?? "" };
      const expectedUpdatedAt = version ?? existing?.updated_at ?? null;
      const isExplicitCorrection = Boolean(editTarget && category === editTarget.category);
      const sale = { customer: customerId, date, shift, version: expectedUpdatedAt, litres: quantity, rate: khataRate,
        received: Number(received) || 0, account: Number(received) > 0 ? accountId : null,
        paymentDate: Number(received) > 0 ? paymentDate : null, advance: advance === "" ? null : advanceUsed };
      const key = JSON.stringify({ ...sale, version: undefined });
      if (smartKhata && saleAttempt.current?.key !== key) saleAttempt.current = { key, id: crypto.randomUUID() };
      const savedReceipt = smartKhata ? await saveKhataMilkSale({ ...sale, id: saleAttempt.current!.id }) : null;
      const updatedAt = savedReceipt?.updated_at ?? (isExplicitCorrection && expectedUpdatedAt
        ? await correctMilkEntry({ ...payload, expectedUpdatedAt, reason: "Milk allocation updated from Milk Entry" })
        : await saveMilkEntry({ ...payload, expectedUpdatedAt }));
      if (savedReceipt) {
        saleAttempt.current = null;
        setReceipt(savedReceipt);
        setReceived("");
        setAdvance("");
        const index = nextDeliveries.findIndex((row) => row.customer_id === customerId);
        nextDeliveries[index] = { ...nextDeliveries[index], id: savedReceipt.delivery_id,
          amount: roundMoney((savedKhata?.amount ?? 0) + savedReceipt.bill) };
      }
      onVersion(String(updatedAt));
      setCashQuantity(""); setKhataQuantity(""); setFreeRecipient(""); setFreeQuantity(""); setFreeNote(""); setUsageQuantity(""); setUsageNote(""); setWasteReason(""); setWasteQuantity(""); setWasteNote(""); setEditingDeliveryId(""); setEditingDispositionId("");
      setMessage("Allocation save ho gayi; stock aur sales summary refresh ho rahi hai.");
      onSave(nextDeliveries, nextDispositions, String(updatedAt));
      await Promise.all([refreshFarmViews(qc, "milk"), qc.invalidateQueries({ queryKey: ["milk-day-distribution", date] }, { throwOnError: true })]);
    } catch (problem) { setError(friendlyError(problem)); }
    finally { savingRef.current = false; setBusy(false); }
  };

  const heldLitres = savedDispositions.filter((row) => row.disposition_type === "withheld").reduce((total, row) => total + row.litres, 0);
  const fieldAmount = (value: number) => new Intl.NumberFormat("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  return <Section title="Milk Allocation / Usage" icon="◷" className="shadow-md">
    <div role="group" aria-label="Allocation category" className="mb-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
      {categories.map((item) => <button key={item.id} type="button" aria-pressed={category === item.id} onClick={() => { if (category !== item.id) { setEditingDeliveryId(""); setEditingDispositionId(""); } setCategory(item.id); setError(""); setMessage(""); }} className={`flex min-h-10 items-center justify-center gap-2 rounded-xl border px-2 text-sm font-bold transition-colors ${category === item.id ? "border-berseem-deep bg-berseem-deep text-white shadow-sm" : "border-line bg-white text-ink hover:bg-berseem-soft"}`}><span aria-hidden="true" className={`text-lg leading-none ${item.id === "wastage" ? "text-red-500" : ""}`}>{item.icon}</span>{item.label}</button>)}
    </div>
    {closedDeliveryEdit && <p role="status" className="mb-2 rounded-lg bg-ground px-3 py-2 text-sm text-muted">Yeh Khata band hai. Purani delivery mehfooz hai; tabdeeli se pehle Khata dobara Chalu karein.</p>}
    {heldLitres > 0 && <p role="status" className="mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">{litres(heldLitres)} L hold mein hai, bech nahi sakte. Yeh doodh Khata ya Galla ki aamdani nahi banata.</p>}
    <form onSubmit={submit} className="grid min-w-0 items-end gap-2">
      {category === "cash" && <div className="grid min-w-0 items-end gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1.35fr_auto]">
        <Labeled label="Quantity (Litres)"><input aria-label="Cash sale quantity" type="number" min="0.01" max="3000" step="0.01" inputMode="decimal" value={cashQuantity} onChange={(event) => { const nextQuantity = event.target.value; setCashQuantity(nextQuantity); if (cashPriceMode === "amount" && Number(nextQuantity) > 0) setCashRateInput(String(Number((cashAmount / Number(nextQuantity)).toFixed(6)))); }} className={control} placeholder="0.00" /></Labeled>
        <Labeled label="Rate per Litre (Rs.)"><input aria-label="Cash sale rate" type="number" min="0.01" max="1000000" step="0.01" inputMode="decimal" value={cashPriceMode === "amount" ? (cashQuantityNumber > 0 ? shownCashRate : cashRateInput) : cashRateInput} onChange={(event) => { setCashPriceMode("rate"); setCashRateInput(event.target.value); }} className={control} placeholder="Rate darj karein" /></Labeled>
        <Labeled label="Total Amount (Rs.)"><input aria-label="Cash sale total amount" type="number" min="0.01" max="9999999999" step="0.01" inputMode="decimal" value={cashPriceMode === "amount" ? cashAmountInput : cashQuantity ? cashAmount.toFixed(2) : ""} onChange={(event) => { const nextAmount = event.target.value; setCashAmountInput(nextAmount); setCashPriceMode("amount"); if (cashQuantityNumber > 0 && Number(nextAmount) > 0) setCashRateInput(String(Number((Number(nextAmount) / cashQuantityNumber).toFixed(6)))); }} className={`${control} bg-[#eff6ea] font-bold`} placeholder="0.00" /></Labeled>
        <Labeled label="Receiving Account"><select aria-label="Receiving Account" value={cashReceiptAccountId} onChange={(event) => setCashReceiptAccountId(event.target.value)} className={control}><option value="">Account chunein</option>{receiptAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}{account.is_farm_cash ? " (Galla)" : ""}</option>)}</select></Labeled>
        <button type="submit" disabled={busy || !summary} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white shadow-sm hover:bg-berseem-deep disabled:opacity-50">{busy ? "Saving…" : "▣  Save Allocation"}</button>
        <p className="text-xs text-muted lg:col-span-4">Rate badlein to amount khud update hoga. Amount khud darj karne par wohi total receipt mein save hoga; account bhi yahan chunein.</p>
      </div>}
      {category === "khata" && <div className="grid min-w-0 items-end gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(240px,2fr)_1fr_1fr_1fr_auto]">
        <div className="min-w-0">
          <Labeled label="Customer Search"><input aria-label="Khata customer search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} className={control} placeholder="Naam, phone ya customer number" /></Labeled>
          <div role="listbox" aria-label="Khata customers" className="mt-1 max-h-[92px] overflow-y-auto rounded-lg border border-line bg-white">
            {filteredCustomers.map((customer) => <button key={customer.id} type="button" role="option" aria-selected={customer.id === customerId} onClick={() => { setCustomerId(customer.id); setEditingDeliveryId(""); setKhataRateInput(""); setAdvance(""); setReceived(""); }} className={`flex min-h-11 w-full items-center justify-between gap-2 border-b border-line px-2 text-left last:border-0 ${customer.id === customerId ? "bg-berseem-soft" : "hover:bg-ground"}`}><span className="truncate text-sm font-semibold">{customer.name}</span><span className="shrink-0 text-xs text-muted">{customer.phone || customer.id.slice(0, 8)}</span></button>)}
            {!filteredCustomers.length && <p className="px-2 py-1.5 text-sm text-muted">Customer nahi mila.</p>}
          </div>
        </div>
        <Labeled label="Quantity (Litres)"><input aria-label="Khata quantity" type="number" min="0.01" max="3000" step="0.01" inputMode="decimal" value={khataQuantity} onChange={(event) => setKhataQuantity(event.target.value)} className={control} placeholder="0.00" /></Labeled>
        <Labeled label="Customer Rate (Rs/L)"><input aria-label="Customer Rate" type="number" min="0.01" max="1000000" step="0.01" value={khataRateInput || (khataRate ? String(khataRate) : "")} readOnly={!smartKhata || !!savedKhata} onChange={(event) => setKhataRateInput(event.target.value)} className={control} placeholder="Rate set nahi" /></Labeled>
        <Labeled label="Total Amount (Rs.)"><input aria-label="Khata total amount" value={fieldAmount(smartKhata ? roundMoney(khataBill) : roundMoney((Number(khataQuantity) || 0) * khataRate))} readOnly className={`${control} bg-[#eff6ea] font-bold`} placeholder="0.00" /></Labeled>
        {selectedCustomer?.kind === "company" && (companyHasRateChart
          ? <p className="text-xs text-muted sm:col-span-full">Company ki andaaza qeemat: <strong>{money(roundMoney((Number(khataQuantity) || 0) * khataRate))}</strong>. Yeh rate sirf hisaab ke liye save hota hai; Khata charge sirf company parchi se banta hai.</p>
          : <p role="status" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-950 sm:col-span-full">Is company ka rate chart set nahi — hisaab (reconciliation) nahi hoga.</p>)}
        {smartKhata && <div className="grid min-w-0 gap-2 rounded-xl bg-ground p-3 sm:col-span-full sm:grid-cols-2 lg:grid-cols-4">
          {balance.isPending && <p role="status" className="col-span-full">Khata load ho raha hai…</p>}
          {balance.isError && <p role="alert" className="col-span-full text-udhaar">{friendlyError(balance.error)} <button type="button" className="min-h-11 underline" onClick={() => void balance.refetch()}>Dobara</button></p>}
          {balance.data !== undefined && <p className="col-span-full flex flex-wrap gap-x-5 text-sm"><span>Purana baqi: <strong>{money(Math.max(previous, 0))}</strong></span><span>Mojooda advance: <strong>{money(Math.max(-previous, 0))}</strong></span></p>}
          {maxAdvance > 0 && <Labeled label="Advance istemal"><input aria-label="Advance adjustment" className={control} type="number" inputMode="decimal" min="0" max={maxAdvance} step="0.01" value={advance || String(maxAdvance)} onChange={(event) => setAdvance(event.target.value)} /></Labeled>}
          <Labeled label="Mili hui raqam (Rs.)"><input aria-label="Amount received" className={control} type="number" inputMode="decimal" min="0" max="9999999999.99" step="0.01" placeholder="0.00" value={received} onChange={(event) => setReceived(event.target.value)} /></Labeled>
          {Number(received) > 0 && <>
            <Labeled label="Wusooli ki tareekh"><input aria-label="Payment date" className={control} type="date" min={date} max={data.today} required value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} /></Labeled>
            <Labeled label="Receiving Account"><select aria-label="Khata receiving account" required className={control} value={accountId} onChange={(event) => setAccountId(event.target.value)}><option value="">Cash ya bank chunein</option>{paymentAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} ({account.kind === "cash" ? "Cash" : "Bank"})</option>)}</select></Labeled>
          </>}
          {khataBill > 0 && <p className="col-span-full flex flex-wrap gap-x-5 text-sm"><span>Is bill par baqi: <strong>{money(Math.max(0, khataBill - advanceUsed - Number(received)))}</strong></span><span>Naya Khata baqi: <strong>{money(Math.max(0, previous + khataBill - Number(received)))}</strong></span><span>Naya advance: <strong>{money(Math.max(0, Number(received) - previous - khataBill))}</strong></span></p>}
        </div>}
        <button type="submit" disabled={busy || !summary || closedDeliveryEdit || (smartKhata && balance.data === undefined)} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white shadow-sm hover:bg-berseem-deep disabled:opacity-50">{busy ? "Saving…" : "▣  Save Allocation"}</button>
      </div>}
      {category === "free" && <div className="grid min-w-0 items-end gap-2 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1.5fr_auto]">
        <Labeled label="Recipient / Relevant Details"><input aria-label="Free recipient" value={freeRecipient} onChange={(event) => setFreeRecipient(event.target.value)} maxLength={200} readOnly={!!isLegacyFreeDelivery} className={`${control} ${isLegacyFreeDelivery ? "bg-ground" : ""}`} placeholder="Kis ko doodh diya?" /></Labeled>
        <Labeled label="Quantity (Litres)"><input aria-label="Free quantity" type="number" min="0.01" max="5000" step="0.01" inputMode="decimal" value={freeQuantity} onChange={(event) => setFreeQuantity(event.target.value)} className={control} placeholder="0.00" /></Labeled>
        <Labeled label="Optional Note"><input aria-label="Free note" value={freeNote} onChange={(event) => setFreeNote(event.target.value)} maxLength={500} readOnly={!!isLegacyFreeDelivery} className={`${control} ${isLegacyFreeDelivery ? "bg-ground" : ""}`} placeholder="Mukhtasar tafseel" /></Labeled>
        <button type="submit" disabled={busy || !summary} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white shadow-sm hover:bg-berseem-deep disabled:opacity-50">{busy ? "Saving…" : "▣  Save Allocation"}</button>
      </div>}
      {category === "internal" && <div className="grid min-w-0 items-end gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.5fr_auto]">
        <Labeled label="Usage Type"><select aria-label="Usage Type" value={usageType} onChange={(event) => setUsageType(event.target.value as "owner_home" | "farm_use")} className={control}><option value="owner_home">Ghar / Khandan</option><option value="farm_use">Farm ka istemal</option></select></Labeled>
        <Labeled label="Quantity (Litres)"><input aria-label="Home use quantity" type="number" min="0.01" max="5000" step="0.01" inputMode="decimal" value={usageQuantity} onChange={(event) => setUsageQuantity(event.target.value)} className={control} placeholder="0.00" /></Labeled>
        <Labeled label="Optional Note"><input aria-label="Home use note" value={usageNote} onChange={(event) => setUsageNote(event.target.value)} maxLength={500} className={control} placeholder="Mukhtasar tafseel" /></Labeled>
        <button type="submit" disabled={busy || !summary} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white shadow-sm hover:bg-berseem-deep disabled:opacity-50">{busy ? "Saving…" : "▣  Save Allocation"}</button>
      </div>}
      {category === "wastage" && <div className="grid min-w-0 items-end gap-2 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1.5fr_auto]">
        <Labeled label="Wastage Reason"><input aria-label="Wastage Reason" value={wasteReason} onChange={(event) => setWasteReason(event.target.value)} maxLength={300} className={control} placeholder="Doodh zaya hone ki wajah" /></Labeled>
        <Labeled label="Quantity (Litres)"><input aria-label="Wastage quantity" type="number" min="0.01" max="5000" step="0.01" inputMode="decimal" value={wasteQuantity} onChange={(event) => setWasteQuantity(event.target.value)} className={control} placeholder="0.00" /></Labeled>
        <Labeled label="Optional Note"><input aria-label="Wastage note" value={wasteNote} onChange={(event) => setWasteNote(event.target.value)} maxLength={200} className={control} placeholder="Mazeed tafseel" /></Labeled>
        <button type="submit" disabled={busy || !summary} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white shadow-sm hover:bg-berseem-deep disabled:opacity-50">{busy ? "Saving…" : "▣  Save Allocation"}</button>
      </div>}
      {error && <p role="alert" className="text-sm font-semibold text-udhaar">{error}</p>}{message && <p role="status" className="text-sm font-semibold text-berseem-deep">{message}</p>}
      <p className="flex items-center gap-1.5 text-xs text-muted"><span aria-hidden="true" className="text-berseem">●</span>Saved allocation total: <strong className="text-ink">{summary ? litres(allocated) : "—"}</strong> · Chiller mein baqi: <strong className="text-ink">{summary ? litres(dayRemaining) : "—"}</strong></p>
    </form>
    {receipt && <KhataReceipt receipt={receipt} farm={data.settings} customerName={creditCustomers.find((customer) => customer.id === receipt.customer_id)?.name ?? ""} />}
  </Section>;
}

function ShiftManagement({ data, date, shift, summary, editTarget, onSaved }: {
  data: FarmData; date: string; shift: MilkShiftName; summary: MilkDayDistribution | undefined;
  editTarget: EditTarget | null; onSaved: () => Promise<void>;
}) {
  const existing = data.shifts.find((row) => row.milk_date === date && row.shift === shift);
  const existingVersion = existing?.updated_at ?? null;
  const [productionMessage, setProductionMessage] = useState("");
  const dataDeliveries = data.deliveries.filter((row) => row.delivery_date === date && row.shift === shift);
  const dataDispositions = data.dispositions.filter((row) => row.shift_id === existing?.id && row.disposition_type !== "withheld");
  const [localSnapshot, setLocalSnapshot] = useState<{
    versions: (string | null)[]; latestVersion: string;
    deliveries: SavedDelivery[]; dispositions: MilkDisposition[];
  } | null>(null);
  const activeLocalSnapshot = localSnapshot?.versions.includes(existingVersion) ? localSnapshot : null;
  const deliveries = activeLocalSnapshot ? activeLocalSnapshot.deliveries : dataDeliveries;
  const dispositions = activeLocalSnapshot ? activeLocalSnapshot.dispositions : dataDispositions;
  const version = activeLocalSnapshot ? activeLocalSnapshot.latestVersion : existingVersion;
  const rememberLocalVersion = (updatedAt: string, nextDeliveries = deliveries, nextDispositions = dispositions) => {
    setLocalSnapshot((current) => {
      const currentMatches = current?.versions.includes(existingVersion) ?? false;
      const base = currentMatches && current ? current : {
        versions: [existingVersion], latestVersion: existingVersion,
        deliveries: dataDeliveries, dispositions: dataDispositions,
      };
      return {
        ...base,
        versions: base.versions.includes(updatedAt) ? base.versions : [...base.versions, updatedAt],
        latestVersion: updatedAt,
        deliveries: nextDeliveries,
        dispositions: nextDispositions,
      };
    });
  };
  const setLatestVersion = (value: string) => rememberLocalVersion(value);
  return <div className="grid min-w-0 gap-2">
    <ShiftProduction key={existing?.updated_at ?? "new-shift"} data={data} date={date} shift={shift} summary={summary} savedDeliveries={deliveries} savedDispositions={dispositions} version={version} message={productionMessage} onMessage={setProductionMessage} onVersion={setLatestVersion} onSaved={onSaved} />
    <AllocationForm key={editTarget?.id ?? "allocation"} data={data} date={date} shift={shift} summary={summary} version={version} onVersion={setLatestVersion} savedDeliveries={deliveries} savedDispositions={dispositions}
      onSave={(nextDeliveries, nextDispositions, updatedAt) => rememberLocalVersion(updatedAt, nextDeliveries, nextDispositions)} editTarget={editTarget} />
  </div>;
}

export default function UniversalMilkManagement() {
  const [date, setDate] = useState("");
  const query = useFarmData("milk", "", date);
  const qc = useQueryClient();
  const [shift, setShift] = useState<MilkShiftName>("morning");
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const chosen = date || query.data?.today || "";
  const summaryQuery = useQuery({ queryKey: ["milk-day-distribution", chosen], queryFn: () => loadMilkDayDistribution(chosen), enabled: !!chosen, staleTime: 15_000, retry: false });
  if (!query.data) return <FarmLoading error={query.error} retry={() => void query.refetch()} />;
  const data = query.data;
  const shifts = visibleShifts(chosen, data.milkShiftConfig, data.shifts);
  const selectedShift = shifts.includes(shift) ? shift : "morning";
  const retainedNoon = !noonEnabledOn(chosen, data.milkShiftConfig) && data.shifts.some((row) => row.milk_date === chosen && row.shift === "noon");
  const totalAllocated = summaryQuery.data?.allocated_litres ?? 0;
  const savedQualityShifts = data.shifts.filter((row) => row.milk_date === chosen && milkQualityDisplay(row).length > 0);
  const onEdit = (row: MilkActivity) => {
    if (!row.edit || !row.shift) return;
    setShift(row.shift);
    setEditTarget(row.edit);
  };
  const refreshSummary = async () => {
    await Promise.all([refreshFarmViews(qc, "milk"), qc.invalidateQueries({ queryKey: ["milk-day-distribution", chosen] }, { throwOnError: true })]);
  };
  return <>
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 pb-2 pt-2 sm:px-4 lg:px-5 lg:pt-3">
      <div className="flex min-w-0 items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-berseem-deep text-white shadow-sm"><CanIcon width={25} height={25} /></span><div className="min-w-0"><h1 className="font-display text-2xl font-bold leading-tight">Milk Entry</h1><p className="truncate text-sm text-muted">Doodh production aur taqseem ka aik rozana hisaab</p></div></div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-end">
        <Labeled label="Date"><input aria-label="Date" type="date" value={chosen} max={data.today} onChange={(event) => { setDate(event.target.value); setEditTarget(null); }} className={`${control} min-w-36`} /></Labeled>
        <Labeled label="Shift"><select aria-label="Shift" value={selectedShift} onChange={(event) => { setShift(event.target.value as MilkShiftName); setEditTarget(null); }} className={`${control} min-w-32`}>
          {shifts.map((item) => <option key={item} value={item}>{SHIFT_LABELS[item]}{item === "noon" && retainedNoon ? " *" : ""}</option>)}
        </select></Labeled>
      </div>
    </header>
    <Body className="pb-3 lg:px-5">
      <FarmObservances today={data.today} settings={data.settings} className="mb-2" />
      {retainedNoon && <p className="mb-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-950">Dopehr shift band hai; purani entry edit ho sakti hai, nayi entry nahi.</p>}
      {savedQualityShifts.length > 0 && <nav aria-label="Saved shift quality readings" className="mb-2 flex flex-wrap gap-2">{savedQualityShifts.map((row) => <button key={row.id} type="button" onClick={() => { setShift(row.shift); setEditTarget(null); }} aria-current={selectedShift === row.shift ? "true" : undefined} className={`min-h-11 rounded-xl border px-3 py-1.5 text-left ${selectedShift === row.shift ? "border-berseem bg-berseem-soft" : "border-line bg-white"}`}><span className="block text-xs font-bold">{SHIFT_LABELS[row.shift]}</span><span className="block text-xs text-muted">{milkQualityDisplay(row).join(" · ")}</span></button>)}</nav>}
      <div className="grid min-w-0 gap-2">
        <ShiftManagement key={`${chosen}-${selectedShift}-${editTarget?.id ?? "new-entry"}`} data={data} date={chosen} shift={selectedShift} summary={summaryQuery.data} editTarget={editTarget} onSaved={refreshSummary} />
        <MilkDaySummary query={summaryQuery} date={chosen} data={data} />
        <AllocationBreakdown query={summaryQuery} data={data} date={chosen} />
        <RecentMilkActivity data={data} date={chosen} onEdit={onEdit} />
        {summaryQuery.data && <p className="sr-only">Total allocated {litres(totalAllocated)}</p>}
      </div>
    </Body>
  </>;
}
