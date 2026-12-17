"use client";

import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LockKeyhole, Plus, X } from "lucide-react";
import { addDays } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { money, shortDate, type Account, type ExpenseCategory } from "@/lib/farm-data";
import { createMastitisRequestId, correctMastitisCase, loadMastitisCaseHistory, loadMastitisQuarterSummary, loadMastitisRepeatAlerts, recordMastitisCase, type MastitisCase, type MastitisCmt, type MastitisDetails, type MastitisQuarterCode, type MastitisQuarterInput, type MastitisScope, voidMastitisCase } from "@/lib/mastitis";
import { getSettings } from "@/lib/settings";
import { parseAmount } from "@/lib/format";
import { refreshFarmViews } from "@/lib/query-refresh";
import { OwnerHealthDetailsFields } from "./OwnerHealthDetailsFields";
import { WithdrawalPeriodControls } from "./MilkWithdrawalControls";

const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";
const quarters: { id: MastitisQuarterCode; label: string; position: string }[] = [
  { id: "AB", label: "Agla baayan", position: "left" },
  { id: "AD", label: "Agla daayan", position: "right" },
  { id: "PB", label: "Pichla baayan", position: "left" },
  { id: "PD", label: "Pichla daayan", position: "right" },
];
const cmtValues: { value: MastitisCmt; label: string }[] = [
  { value: "N", label: "N" }, { value: "T", label: "T" }, { value: "1", label: "1" },
  { value: "2", label: "2" }, { value: "3", label: "3" }, { value: null, label: "—" },
];
const cmtLabel = (value: MastitisCmt | string | null) => value ?? "Darj nahi";

type FormMode = { kind: "new"; requestId: string } | { kind: "edit"; value: MastitisCase };
type Props = {
  animalId: string;
  tag: string;
  today: string;
  active: boolean;
  selected: boolean;
  categories: ExpenseCategory[];
  accounts: Account[];
};

function detailsFromForm(form: HTMLFormElement): MastitisDetails {
  const values = new FormData(form);
  const keys = ["symptoms", "diagnosis", "severity", "current_condition", "medicine_type", "dosage", "route", "treatment_start_date", "treatment_end_date", "medicine", "vet", "notes"] as const;
  return Object.fromEntries(keys.map((key) => [key, String(values.get(key) ?? "").trim() || undefined])) as MastitisDetails;
}

function changedQuarterSummary(revision: MastitisCase["revisions"][number]) {
  const beforeRow = revision.before_row;
  const afterRow = revision.after_row;
  const before = Array.isArray(beforeRow.quarters) ? beforeRow.quarters as Array<Record<string, unknown>> : [];
  const after = Array.isArray(afterRow.quarters) ? afterRow.quarters as Array<Record<string, unknown>> : [];
  const labels = new Set([...before, ...after].map((row) => String(row.quarter ?? "")));
  const changes = [...labels].flatMap((label) => {
    const oldRow = before.find((row) => row.quarter === label);
    const newRow = after.find((row) => row.quarter === label);
    if (!oldRow) return [`${label} quarter shamil hua`];
    if (!newRow) return [`${label} quarter hataya gaya`];
    const quarterChanges: string[] = [];
    if (oldRow.cmt !== newRow.cmt) quarterChanges.push(`${label} CMT ${oldRow.cmt ?? "Darj nahi"} → ${newRow.cmt ?? "Darj nahi"}`);
    if (oldRow.condition !== newRow.condition) quarterChanges.push(`${label} haalat ${oldRow.condition ?? "—"} → ${newRow.condition ?? "—"}`);
    return quarterChanges;
  });
  const oldDetails = beforeRow.private_details && typeof beforeRow.private_details === "object"
    ? beforeRow.private_details as Record<string, unknown> : {};
  const newDetails = afterRow.private_details && typeof afterRow.private_details === "object"
    ? afterRow.private_details as Record<string, unknown> : {};
  if (beforeRow.scope !== afterRow.scope) changes.push(`Daira ${beforeRow.scope ?? "—"} → ${afterRow.scope ?? "—"}`);
  const privateLabels: Record<string, string> = {
    symptoms: "Nishaniyan", diagnosis: "Tashkhees", severity: "Shiddat", current_condition: "Maujooda haalat",
    medicine_type: "Medicine ki qisam", dosage: "Dose", route: "Dene ka tareeqa",
    treatment_start_date: "Treatment start", treatment_end_date: "Treatment end", medicine: "Medicine / product", vet: "Veterinarian",
  };
  for (const [key, label] of Object.entries(privateLabels)) {
    if (oldDetails[key] !== newDetails[key]) changes.push(`${label} mein tabdeeli`);
  }
  if (beforeRow.owner_notes !== afterRow.owner_notes) changes.push("Private notes mein tabdeeli");
  return changes.length ? changes.join(" · ") : "Case ki private tafseel durust hui.";
}

export function MastitisRegister({ animalId, tag, today, active, selected, categories, accounts }: Props) {
  const client = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [historyPage, setHistoryPage] = useState(0);
  const [newestFirst, setNewestFirst] = useState(true);
  const [hideVoided, setHideVoided] = useState(true);
  const historyPageSize = 50;
  const history = useQuery({
    queryKey: ["mastitis-case-history", animalId, historyPage, newestFirst, hideVoided],
    queryFn: () => loadMastitisCaseHistory({ animalId, page: historyPage, pageSize: historyPageSize, newestFirst, includeVoided: !hideVoided }),
    enabled: selected,
    retry: false,
  });
  const quarterSummary = useQuery({ queryKey: ["mastitis-quarter-summary", animalId, today], queryFn: () => loadMastitisQuarterSummary(animalId, today), enabled: selected, retry: false });
  const repeats = useQuery({ queryKey: ["mastitis-repeat-alerts", today], queryFn: () => loadMastitisRepeatAlerts(today), enabled: selected, retry: false });
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings, enabled: selected, retry: false });
  const [mode, setMode] = useState<FormMode | null>(null);
  const [scope, setScope] = useState<MastitisScope | "">("");
  const [selectedQuarters, setSelectedQuarters] = useState<MastitisQuarterInput[]>([]);
  const [caseDate, setCaseDate] = useState(today);
  const [cost, setCost] = useState(0);
  const [hold, setHold] = useState(false);
  const [holdStart, setHoldStart] = useState(today);
  const [holdUntil, setHoldUntil] = useState("");
  const [reason, setReason] = useState("");
  const [voidTarget, setVoidTarget] = useState<MastitisCase | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidHold, setVoidHold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const activeCategories = categories.filter((category) => category.active && category.is_farm_cost);
  const activeAccounts = accounts.filter((account) => account.active);
  const repeatWindow = settings.data?.mastitis_repeat_window_days ?? 30;
  const repeatAlert = repeats.data?.find((alert) => alert.animal_id === animalId);
  const currentCount = history.data?.windowCaseCount ?? 0;
  const shownCases = history.data?.items ?? [];
  const editingCase = mode?.kind === "edit" ? mode.value : null;
  const detailDefaults = editingCase ? { ...editingCase.private_details, notes: editingCase.owner_notes ?? undefined } : undefined;

  const closeForm = () => { setMode(null); setError(""); setReason(""); setNotice(""); };
  const openNew = () => {
    setScope(""); setSelectedQuarters([]); setCaseDate(today); setCost(0); setHold(false);
    setHoldStart(today); setHoldUntil(""); setReason(""); setError(""); setNotice("");
    setMode({ kind: "new", requestId: createMastitisRequestId() });
  };
  const openEdit = (item: MastitisCase) => {
    setScope(item.scope); setSelectedQuarters(item.quarters.map(({ quarter, cmt, condition }) => ({ quarter, cmt, condition })));
    setCaseDate(item.case_date); setReason(""); setError(""); setNotice(""); setMode({ kind: "edit", value: item });
  };
  const toggleQuarter = (quarter: MastitisQuarterCode) => {
    setError("");
    setSelectedQuarters((current) => current.some((item) => item.quarter === quarter)
      ? current.filter((item) => item.quarter !== quarter)
      : [...current, { quarter, cmt: null, condition: "clinical" }]);
  };
  const updateQuarter = (quarter: MastitisQuarterCode, update: Partial<MastitisQuarterInput>) => {
    setError("");
    setSelectedQuarters((current) => current.map((item) => item.quarter === quarter ? { ...item, ...update } : item));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    setError(""); setNotice("");
    const form = event.currentTarget;
    const isEditing = mode?.kind === "edit";
    if (!scope) { setError("Kaunsa hissa? lazmi chunein."); return; }
    if (scope === "quarters" && selectedQuarters.length === 0) { setError("Khaas quarter ke liye kam az kam aik quarter chunein."); return; }
    if (!caseDate) { setError("Case ki tareekh chunein."); return; }
    if (caseDate > today) { setError("Case ki tareekh aaj ya is se pehle chunein."); return; }
    if (isEditing && reason.trim().length < 3) { setError("Tabdeeli ki wajah kam az kam 3 harf ki likhein."); return; }
    const values = new FormData(form);
    let nextCost = 0;
    try {
      if (!isEditing) nextCost = parseAmount(String(values.get("cost") ?? "0"));
    } catch (problem) {
      setError(friendlyError(problem));
      return;
    }
    const categoryId = nextCost > 0 ? String(values.get("category_id") ?? "") || null : null;
    const accountId = nextCost > 0 ? String(values.get("account_id") ?? "") || null : null;
    if (nextCost > 0 && (!categoryId || !accountId)) { setError("Kharcha category aur account chunein."); return; }
    const details = detailsFromForm(form);
    const withdrawalStart = hold ? holdStart || caseDate : null;
    const withdrawalUntil = hold ? holdUntil : null;
    if (!isEditing && hold && (!withdrawalUntil || withdrawalStart! < caseDate || withdrawalStart! > today || withdrawalUntil < withdrawalStart!)) {
      setError("Milk hold ki shuru aur aakhri tareekh check karein. Hold poore janwar par lagega."); return;
    }

    submitting.current = true; setBusy(true);
    try {
      if (isEditing && mode?.kind === "edit") {
        const version = await correctMastitisCase({
          caseId: mode.value.id, expectedVersion: mode.value.version, reason: reason.trim(),
          scope, quarters: selectedQuarters, details,
        });
        setNotice(`Case durust hua · v${version}. Kharcha tabdeel nahi hua.`);
        setMode(null);
      } else if (mode?.kind === "new") {
        await recordMastitisCase({
          requestId: mode.requestId, animalId, caseDate, scope, quarters: selectedQuarters, details,
          cost: nextCost, categoryId, accountId, withdrawalStartsOn: withdrawalStart, withdrawalUntil,
        });
        setNotice(nextCost > 0
          ? "Mastitis case save ho gaya. Kharcha aik martaba darj hua."
          : "Mastitis case save ho gaya.");
        form.reset(); setScope(""); setSelectedQuarters([]); setCaseDate(today); setCost(0); setHold(false); setHoldUntil("");
        setMode(null);
      }
      setHistoryPage(0);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["mastitis-case-history", animalId] }),
        client.invalidateQueries({ queryKey: ["mastitis-quarter-summary", animalId] }),
        client.invalidateQueries({ queryKey: ["mastitis-repeat-alerts"] }),
        client.invalidateQueries({ queryKey: ["mastitis-repeat-top-alerts"] }),
        refreshFarmViews(client, "animal"),
      ]);
      setReason("");
    } catch (problem) {
      setError(friendlyError(problem));
    } finally {
      submitting.current = false; setBusy(false);
    }
  };

  const submitVoid = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!voidTarget || submitting.current) return;
    if (voidReason.trim().length < 3) { setError("Void ki wajah kam az kam 3 harf ki likhein."); return; }
    submitting.current = true; setBusy(true); setError("");
    try {
      await voidMastitisCase({ caseId: voidTarget.id, expectedVersion: voidTarget.version, reason: voidReason.trim(), voidHold });
      setNotice(voidTarget.health_event?.cost ? "Case void hua; kharcha baqi rahega." : "Mastitis case void ho gaya.");
      setVoidTarget(null); setVoidReason(""); setVoidHold(false);
      setHistoryPage(0);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["mastitis-case-history", animalId] }),
        client.invalidateQueries({ queryKey: ["mastitis-quarter-summary", animalId] }),
        client.invalidateQueries({ queryKey: ["mastitis-repeat-alerts"] }),
        client.invalidateQueries({ queryKey: ["mastitis-repeat-top-alerts"] }),
        refreshFarmViews(client, "animal"),
      ]);
    } catch (problem) { setError(friendlyError(problem)); }
    finally { submitting.current = false; setBusy(false); }
  };

  return <section className="min-w-0 space-y-4" aria-label="Mastitis register">
    {notice && !mode && !voidTarget && <p role="status" className="rounded-xl bg-berseem-soft p-3 text-sm font-semibold text-berseem-deep">{notice}</p>}
    {repeatAlert && <div role="status" className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-rose-950">
      <strong className="block">{tag} ko mastitis dobara hua</strong>
      <p className="mt-1 text-sm">Pichlay case se {repeatAlert.days_between} din baad · Aakhri {repeatWindow} din mein {currentCount} case{repeatAlert.same_quarter && repeatAlert.repeated_quarters.length ? ` · ${repeatAlert.repeated_quarters.join(", ")} dono baar` : ""}. Vet se mashwara karein.</p>
    </div>}

    <section className="rounded-2xl border border-line bg-paper p-3 sm:p-4" aria-labelledby="mastitis-quarter-map-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 id="mastitis-quarter-map-heading" className="font-display text-lg font-bold">Quarter history</h3><p className="text-sm text-muted">Aakhri {repeatWindow} din ke cases · CMT scale</p></div>
        <span className="rounded-full bg-ground px-3 py-1 text-xs font-semibold text-muted">AB · Agla baayan | AD · Agla daayan | PB · Pichla baayan | PD · Pichla daayan</span>
      </div>
      {quarterSummary.isPending && <p role="status" className="mt-3 text-sm text-muted">Quarter history load ho rahi hai…</p>}
      {quarterSummary.isError && <p role="alert" className="mt-3 text-sm text-udhaar">Quarter history nahi mili: {friendlyError(quarterSummary.error)} <button type="button" onClick={() => void quarterSummary.refetch()} className="underline">Dobara koshish</button></p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {quarters.map((quarter) => {
          const summary = quarterSummary.data?.find((row) => row.quarter === quarter.id);
          return <div key={quarter.id} className="min-h-24 rounded-xl border border-line bg-ground p-3">
            <div className="flex items-center justify-between gap-2"><strong>{quarter.id}</strong><span className="rounded-full bg-paper px-2 py-0.5 text-xs font-semibold">{summary?.cases_in_window ?? 0} case</span></div>
            <p className="mt-1 text-xs text-muted">{quarter.label}</p>
            <p className="mt-2 text-sm font-semibold">CMT {summary ? cmtLabel(summary.last_cmt) : "—"}</p>
            {summary?.last_case_date && <p className="text-xs text-muted">Aakhri: {shortDate(summary.last_case_date)}</p>}
          </div>;
        })}
      </div>
      <p className="mt-3 text-xs text-muted">CMT: N = negative · T = trace · 1–3 = darj scale · — = Darj nahi. App tashkhees ya ilaaj ka mashwara nahi deti.</p>
    </section>

    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="font-display text-lg font-bold">Mastitis cases</h3><p className="text-sm text-muted">History, correction aur void ka record malik ke liye private hai.</p></div>
      {active && <button type="button" onClick={openNew} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-berseem px-4 font-bold text-white"><Plus size={18} />Naya case</button>}
    </div>

    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-pressed={newestFirst} onClick={() => { setNewestFirst((value) => !value); setHistoryPage(0); }} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold">{newestFirst ? "Naya pehle" : "Purana pehle"}</button>
      <button type="button" aria-pressed={hideVoided} onClick={() => { setHideVoided((value) => !value); setHistoryPage(0); }} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold">{hideVoided ? "Void chhupayein" : "Void dikhayein"}</button>
      {!hideVoided && <span className="text-xs text-muted">Void case report mein sirf “Void bhi dikhayein” par shamil hota hai.</span>}
    </div>

    {history.isPending && <p role="status" className="rounded-xl bg-ground p-4 text-sm text-muted">Mastitis history load ho rahi hai…</p>}
    {history.isError && <div role="alert" className="rounded-xl border border-udhaar bg-udhaar-soft p-4 text-sm text-udhaar">Mastitis history nahi mili: {friendlyError(history.error)} <button type="button" onClick={() => void history.refetch()} className="ml-2 underline">Dobara koshish</button></div>}
    {!history.isPending && !history.isError && history.data?.totalRows === 0 && <div className="rounded-xl border border-dashed border-line p-5 text-center">
      <p className="font-semibold">Abhi koi mastitis case nahi</p><p className="mt-1 text-sm text-muted">Darj case owner-only history mein yahan nazar aayega.</p>
    </div>}
    <ol className="space-y-3">{shownCases.map((item) => {
      const latestRevision = item.revisions?.[0];
      const isRepeating = repeatAlert?.latest_case_id === item.id;
      return <li key={item.id} className={`rounded-2xl border p-4 ${item.voided_at ? "border-slate-300 bg-slate-100 text-slate-600" : "border-line bg-paper"}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><strong className={item.voided_at ? "line-through" : ""}>{item.scope === "quarters" ? "Khaas quarter" : item.scope === "whole_udder" ? "Poora thun" : "Quarter maloom nahi"}</strong><span>· {shortDate(item.case_date)}</span>
              {isRepeating && <span className="rounded-full bg-rose-100 px-2 py-1 text-xs font-bold text-rose-800">Dobara</span>}
              {item.version > 1 && <span className="rounded-full bg-haldi-soft px-2 py-1 text-xs font-bold text-haldi-ink">{item.voided_at ? "Void kiya" : "Durust kiya"} · v{item.version}</span>}
              {item.voided_at && <span className="rounded-full bg-slate-200 px-2 py-1 text-xs font-bold">Void</span>}
            </div>
            {item.quarters.length > 0 ? <div className="mt-2 flex flex-wrap gap-2">{item.quarters.map((entry) => <span key={entry.quarter} className="rounded-lg border border-line bg-ground px-2.5 py-1.5 text-sm"><strong>{entry.quarter}</strong> · CMT {cmtLabel(entry.cmt)} · {entry.condition === "clinical" ? "Clinical" : "Subclinical"}</span>)}</div>
              : <p className="mt-2 text-sm">{item.scope === "whole_udder" ? "Poora thun" : "Quarter maloom nahi"}</p>}
          </div>
          {item.health_event && Number(item.health_event.cost) > 0 && <div className="text-right text-sm"><strong>{money(item.health_event.cost)}</strong><p className="text-xs text-muted">Kharcha ledger mein linked</p>{item.voided_at && <p className="text-xs font-semibold">Case void, kharcha baqi</p>}</div>}
        </div>
        {item.withdrawal && <div className="mt-2 rounded-lg bg-amber-50 p-2 text-sm"><strong>Milk hold poore janwar par</strong><span> · {shortDate(item.withdrawal.starts_on)} se {shortDate(item.withdrawal.until_date)} tak</span><WithdrawalPeriodControls period={item.withdrawal} eventDate={item.case_date} today={today} /></div>}
        <div className="mt-3 rounded-lg bg-ground p-3 text-sm">
          <p className="flex items-center gap-2 font-semibold"><LockKeyhole size={15} /> Malik ki private vet tafseel</p>
          {item.private_details?.diagnosis && <p className="mt-1">Vet ki tashkhees: {item.private_details.diagnosis}</p>}
          {item.private_details?.symptoms && <p className="mt-1">Nishaniyan: {item.private_details.symptoms}</p>}
          {item.private_details?.severity && <p className="mt-1">Shiddat: {item.private_details.severity}</p>}
          {item.private_details?.current_condition && <p className="mt-1">Maujooda haalat: {item.private_details.current_condition}</p>}
          {(item.private_details?.medicine || item.private_details?.medicine_type || item.private_details?.dosage || item.private_details?.route) && <p className="mt-1">Medicine: {[item.private_details.medicine,item.private_details.medicine_type,item.private_details.dosage,item.private_details.route].filter(Boolean).join(" · ")}</p>}
          {item.private_details?.vet && <p className="mt-1">Vet: {item.private_details.vet}</p>}
          {(item.private_details?.treatment_start_date || item.private_details?.treatment_end_date) && <p className="mt-1">Treatment: {item.private_details.treatment_start_date || "—"} – {item.private_details.treatment_end_date || "—"}</p>}
          {item.owner_notes && <p className="mt-1">Notes: {item.owner_notes}</p>}
        </div>
        {latestRevision && <div className="mt-2 rounded-lg border border-haldi/30 bg-haldi-soft p-3 text-sm">
          <p className="font-semibold">{item.voided_at ? "Void:" : "Tabdeeli:"} {item.voided_at ? "Case void kiya gaya." : changedQuarterSummary(latestRevision)}</p>
          <p>Wajah: {latestRevision.reason} · {latestRevision.actor ? "Farm malik" : "Authorized demo"} · {new Date(latestRevision.at).toLocaleString()}</p>
        </div>}
        {!item.voided_at && <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => openEdit(item)} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-50">Durust karein</button>
          <button type="button" disabled={busy} onClick={() => { setVoidTarget(item); setVoidReason(""); setVoidHold(false); setError(""); }} className="min-h-11 rounded-xl border border-udhaar/40 px-3 text-sm font-semibold text-udhaar disabled:opacity-50">Void karein</button>
        </div>}
      </li>;
    })}</ol>
    {!history.isPending && !history.isError && (history.data?.totalRows ?? 0) > historyPageSize && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3 text-sm">
      <span className="text-muted">{history.data?.totalRows.toLocaleString("en-IN")} cases · Safha {historyPage + 1} / {Math.ceil((history.data?.totalRows ?? 0) / historyPageSize)}</span>
      <div className="flex gap-2"><button type="button" disabled={historyPage === 0 || history.isFetching} onClick={() => setHistoryPage((page) => Math.max(0, page - 1))} className="min-h-11 rounded-xl border border-line px-3 disabled:opacity-50">Pichla</button><button type="button" disabled={(historyPage + 1) * historyPageSize >= (history.data?.totalRows ?? 0) || history.isFetching} onClick={() => setHistoryPage((page) => page + 1)} className="min-h-11 rounded-xl border border-line px-3 disabled:opacity-50">Agla</button></div>
    </div>}

    {mode && <div role="dialog" aria-modal="true" aria-labelledby="mastitis-form-heading" className="fixed inset-0 z-[70] flex justify-end bg-ink/40" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) closeForm(); }}>
      <form ref={formRef} key={mode.kind === "edit" ? mode.value.id : mode.requestId} noValidate onChange={() => { if (error) setError(""); }} onSubmit={(event) => void submit(event)} className="flex h-full w-full max-w-2xl flex-col bg-paper shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line p-4 sm:p-5"><div><h2 id="mastitis-form-heading" className="font-display text-xl font-bold">{mode.kind === "edit" ? "Mastitis case durust karein" : "Naya mastitis case"}</h2><p className="text-sm text-muted">{tag} · Private record · App tashkhees nahi deti</p></div><button type="button" aria-label="Form band karein" disabled={busy} onClick={closeForm} className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line"><X size={18} /></button></header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <label className="block text-sm font-semibold">Case ki tareekh<input aria-label="Mastitis case date" type="date" required max={today} value={caseDate} onChange={(event) => setCaseDate(event.target.value)} className={`${field} mt-1`} disabled={busy || mode.kind === "edit"} /></label>
          <fieldset className="rounded-xl border border-line p-3"><legend className="px-1 font-semibold">Kaunsa hissa? <span className="text-udhaar">*</span></legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {([ ["quarters","Khaas quarter"], ["whole_udder","Poora thun"], ["unknown","Maloom nahi"] ] as const).map(([value,label]) => <label key={value} className={`flex min-h-12 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${scope===value?"border-berseem bg-berseem-soft":"border-line"}`}><input type="radio" name="scope-choice" checked={scope===value} onChange={() => { setScope(value); if(value!=="quarters") setSelectedQuarters([]); }} disabled={busy} />{label}</label>)}
            </div>
          </fieldset>
          {scope === "quarters" && <fieldset className="rounded-xl border border-line p-3"><legend className="px-1 font-semibold">Udder quarter chunein</legend>
            <div className="grid grid-cols-2 gap-2">
              {quarters.map((quarter) => {
                const chosen = selectedQuarters.some((item) => item.quarter === quarter.id);
                return <button key={quarter.id} type="button" aria-pressed={chosen} onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); toggleQuarter(quarter.id); }
                  if (event.code === "Space" || event.key === " " || event.key === "Space") event.preventDefault();
                }} onKeyUp={(event) => {
                  if (event.code === "Space" || event.key === " " || event.key === "Space") toggleQuarter(quarter.id);
                }} onClick={() => toggleQuarter(quarter.id)} disabled={busy} className={`min-h-12 rounded-xl border px-3 text-left text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-berseem ${chosen?"border-berseem bg-berseem-soft":"border-line bg-paper"}`}>
                  <span className="block">{quarter.id} · {quarter.label}</span><span className="text-xs font-normal text-muted">{chosen?"Chuna gaya":"Tap ya keyboard se chunein"}</span>
                </button>;
              })}
            </div>
            {selectedQuarters.map((entry) => <div key={entry.quarter} className="mt-3 grid gap-2 rounded-xl bg-ground p-3 sm:grid-cols-[auto_1fr_1fr] sm:items-center">
              <strong>{entry.quarter}</strong>
              <div><span className="mb-1 block text-xs font-semibold">CMT</span><div role="group" aria-label={`${entry.quarter} CMT`} className="flex flex-wrap gap-1">{cmtValues.map((value) => <button key={value.label} type="button" aria-pressed={entry.cmt===value.value} disabled={busy} onClick={() => updateQuarter(entry.quarter,{cmt:value.value})} className={`min-h-11 min-w-11 rounded-lg border px-2 font-bold ${entry.cmt===value.value?"border-berseem bg-berseem text-white":"border-line bg-paper"}`}>{value.label}</button>)}</div><span className="text-xs text-muted">{entry.cmt===null?"Darj nahi":`CMT ${entry.cmt}`}</span></div>
              <div><span className="mb-1 block text-xs font-semibold">Condition</span><div className="flex gap-1"><button type="button" aria-pressed={entry.condition==="clinical"} disabled={busy} onClick={() => updateQuarter(entry.quarter,{condition:"clinical"})} className={`min-h-11 flex-1 rounded-lg border px-2 text-xs font-semibold ${entry.condition==="clinical"?"border-berseem bg-berseem-soft":"border-line bg-paper"}`}>Clinical</button><button type="button" aria-pressed={entry.condition==="subclinical"} disabled={busy} onClick={() => updateQuarter(entry.quarter,{condition:"subclinical"})} className={`min-h-11 flex-1 rounded-lg border px-2 text-xs font-semibold ${entry.condition==="subclinical"?"border-berseem bg-berseem-soft":"border-line bg-paper"}`}>Subclinical</button></div></div>
            </div>)}
          </fieldset>}
          {mode.kind === "new" && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-950">Agar is janwar ka pichlay {repeatWindow} din mein case hai to save ke baad repeat alert nazar aayega.</p>}
          <OwnerHealthDetailsFields disabled={busy} defaults={detailDefaults} />
          <label className="block text-sm font-semibold">Malik ke private notes<textarea name="notes" maxLength={1000} defaultValue={detailDefaults?.notes ?? ""} rows={2} className={`${field} mt-1`} disabled={busy} /></label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm font-semibold">Medicine / product<input name="medicine" maxLength={180} defaultValue={detailDefaults?.medicine ?? ""} className={field} disabled={busy} /></label>
            <label className="text-sm font-semibold">Veterinarian<input name="vet" maxLength={180} defaultValue={detailDefaults?.vet ?? ""} className={field} disabled={busy} /></label>
          </div>
          {mode.kind === "new" ? <>
            <fieldset className="rounded-xl border border-amber-300 bg-amber-50 p-3"><legend className="px-1 font-semibold">Milk sale hold (agar vet ya product label kahe)</legend>
              <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={hold} onChange={(event) => setHold(event.target.checked)} disabled={busy} />Milk hold poore janwar par lagayega</label>
              {hold && <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm font-semibold">Hold shuru<input type="date" value={holdStart} min={caseDate} max={today} onChange={(event) => setHoldStart(event.target.value)} className={field} disabled={busy} /></label>
                <label className="text-sm font-semibold">Hold aakhri din<input type="date" value={holdUntil} min={holdStart || caseDate} max={addDays(today,3650)} onChange={(event) => setHoldUntil(event.target.value)} className={field} disabled={busy} /></label>
                <p className="text-xs text-muted sm:col-span-2">Vet ya label ki tareekh darj karein. App withdrawal muddat ya treatment ka mashwara nahi deti.</p>
              </div>}
            </fieldset>
            <fieldset className="rounded-xl border border-line p-3"><legend className="px-1 font-semibold">Kharcha · Rs</legend>
              <label className="text-sm font-semibold">Mastitis case ka kharcha<input name="cost" type="number" min="0" step="0.01" defaultValue="0" onChange={(event) => setCost(Number(event.target.value)||0)} className={field} disabled={busy} /></label>
              {cost>0 && <div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="text-sm font-semibold">Kharcha category<select name="category_id" required defaultValue={activeCategories[0]?.id??""} className={field} disabled={busy}>{activeCategories.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="text-sm font-semibold">Kharcha account<select name="account_id" required defaultValue={activeAccounts[0]?.id??""} className={field} disabled={busy}>{activeAccounts.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>}
              <p className="mt-2 text-xs text-muted">Kharcha save ke sath aik martaba Kharcha ledger mein jayega. Case correction raqam nahi badalti.</p>
            </fieldset>
          </> : <p className="rounded-xl bg-ground p-3 text-sm">Kharcha badalna ho to Kharcha se durust karein. Milk hold ki tareekh is case correction mein nahi badlegi.</p>}
          {mode.kind === "edit" && <label className="block text-sm font-semibold">Tabdeeli ki wajah<input value={reason} minLength={3} maxLength={500} onChange={(event)=>setReason(event.target.value)} className={`${field} mt-1`} disabled={busy} /></label>}
          {error && <p role="alert" className="rounded-xl bg-udhaar-soft p-3 text-sm font-semibold text-udhaar">{error}</p>}
          {notice && <p role="status" className="rounded-xl bg-berseem-soft p-3 text-sm font-semibold text-berseem-deep">{notice}</p>}
        </div>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-line p-3 sm:p-4"><button type="button" disabled={busy} onClick={closeForm} className="min-h-11 rounded-xl border border-line px-4 font-semibold">Wapas</button><button type="submit" disabled={busy || (cost > 0 && (!activeCategories.length || !activeAccounts.length))} className="min-h-11 rounded-xl bg-berseem px-5 font-bold text-white disabled:opacity-50">{busy?"Save ho raha hai…":mode.kind==="edit"?"Tabdeeli save karein":"Case save karein"}</button></footer>
      </form>
    </div>}

    {voidTarget && <div role="dialog" aria-modal="true" aria-labelledby="mastitis-void-heading" className="fixed inset-0 z-[80] grid place-items-center bg-ink/40 p-4">
      <form noValidate onSubmit={(event)=>void submitVoid(event)} className="w-full max-w-lg rounded-2xl bg-paper p-4 shadow-2xl sm:p-5">
        <div className="flex items-start justify-between gap-3"><div><h2 id="mastitis-void-heading" className="font-display text-xl font-bold">Case void karein</h2><p className="text-sm text-muted">Case history rahegi; linked kharcha baqi rahega.</p></div><button type="button" aria-label="Void band karein" disabled={busy} onClick={()=>setVoidTarget(null)} className="grid min-h-11 min-w-11 place-items-center rounded-full border border-line"><X size={18}/></button></div>
        <label className="mt-4 block text-sm font-semibold">Void ki wajah<input value={voidReason} minLength={3} maxLength={500} onChange={(event)=>setVoidReason(event.target.value)} className={`${field} mt-1`} disabled={busy}/></label>
        {voidTarget.withdrawal && !voidTarget.withdrawal.voided_at && <label className="mt-3 flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={voidHold} onChange={(event)=>setVoidHold(event.target.checked)} disabled={busy}/>Is case ka milk hold bhi cancel karein</label>}
        {error && <p role="alert" className="mt-3 text-sm font-semibold text-udhaar">{error}</p>}
        <div className="mt-4 flex justify-end gap-2"><button type="button" disabled={busy} onClick={()=>setVoidTarget(null)} className="min-h-11 rounded-xl border border-line px-4 font-semibold">Wapas</button><button disabled={busy} className="min-h-11 rounded-xl bg-udhaar px-4 font-bold text-white">{busy?"Void ho raha hai…":"Case void karein"}</button></div>
      </form>
    </div>}
  </section>;
}
