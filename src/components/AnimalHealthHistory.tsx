"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Droplets, Pill, Syringe } from "lucide-react";
import { canManageVeterinaryDetails, money, recordHealthEvent, shortDate, type Account, type ExpenseCategory, type HealthEvent, type HealthEventAttachment } from "@/lib/farm-data";
import { addDays } from "@/lib/dates";
import { parseAmount } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { signedHealthAttachmentUrl, uploadHealthAttachment, validateHealthAttachment } from "@/lib/animal-health-attachments";
import { can, useFarmAccess } from "@/lib/farm-access";
import { MastitisRegister } from "./MastitisRegister";
import { Panel } from "./ui";
import { WithdrawalPeriodControls } from "./MilkWithdrawalControls";
import { OwnerHealthDetailsFields } from "./OwnerHealthDetailsFields";

const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";
const kindLabel: Record<string, string> = { vaccine: "Vaccine", treatment: "Ilaj", deworming: "Deworming", checkup: "Vet check-up", other: "Doosra" };
type HealthFilter = "all" | "vaccine" | "deworming";
const milkWithdrawalKinds = new Set(["treatment", "vaccine", "deworming"]);
const milkWithdrawalQuickDays = [3, 5, 7, 14, 21, 28] as const;
type SehatTab = "ilaj" | "vaccination" | "mastitis";
const sehatTabIds: SehatTab[] = ["ilaj", "vaccination", "mastitis"];
const sehatTabStorageKey = "dairy-farm:sehat:last-tab";

function isSehatTab(value: string | null): value is SehatTab {
  return value !== null && sehatTabIds.includes(value as SehatTab);
}

function getRememberedSehatTab(): SehatTab | null {
  try {
    const value = window.localStorage.getItem(sehatTabStorageKey);
    return isSehatTab(value) ? value : null;
  } catch {
    return null;
  }
}

function rememberSehatTab(tab: SehatTab) {
  try {
    window.localStorage.setItem(sehatTabStorageKey, tab);
  } catch {
    // Tabs remain usable when browser storage is blocked or full.
  }
}

export function upcomingSehatEnabled(value = process.env.NEXT_PUBLIC_SHOW_UPCOMING_SEHAT) {
  return value === "true";
}

const sehatTabs = [
  { id: "ilaj", label: "Ilaj aur milk hold", Icon: Pill },
  { id: "vaccination", label: "Vaccination", Icon: Syringe },
  { id: "mastitis", label: "Mastitis", Icon: Droplets },
] as const;

function HealthAttachments({ event, attachments, busy, run }: {
  event: HealthEvent;
  attachments: HealthEventAttachment[];
  busy: boolean;
  run: (task: () => Promise<void>) => Promise<void>;
}) {
  const [links, setLinks] = useState<Record<string, string>>({});
  const [openingId, setOpeningId] = useState("");
  const [message, setMessage] = useState("");
  const ordered = [...attachments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const openAttachment = async (attachment: HealthEventAttachment) => {
    setOpeningId(attachment.id);
    setMessage("");
    try {
      const url = await signedHealthAttachmentUrl(attachment);
      setLinks((current) => ({ ...current, [attachment.id]: url }));
    } catch (error) { setMessage(`File khul nahi saki: ${friendlyError(error)}`); }
    finally { setOpeningId(""); }
  };
  const upload = (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    const form = formEvent.currentTarget;
    const input = form.elements.namedItem("health-attachment") as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    const validation = validateHealthAttachment(file);
    if (validation) { setMessage(validation); return; }
    setMessage("");
    if (input) input.value = "";
    void run(async () => {
      await uploadHealthAttachment(event.id, file);
      setMessage("Private file save ho gayi.");
    });
  };
  return <div className="mt-2 rounded-lg bg-ground p-3">
    <h4 className="text-sm font-semibold">Prescription ya report ({ordered.length})</h4>
    {ordered.length > 0 && <ul className="mt-1 grid gap-1 text-sm">{ordered.map((attachment) => <li key={attachment.id} className="flex flex-wrap items-center justify-between gap-2">
      <span>{attachment.file_name} · {Math.max(1, Math.ceil(attachment.size_bytes / 1024))} KB</span>
      {links[attachment.id] ? <div className="flex flex-wrap gap-2">
        <a href={links[attachment.id]} target="_blank" rel="noreferrer" className="min-h-11 rounded-lg border border-line px-3 py-1 font-semibold underline">File download karein</a>
        <button type="button" disabled={openingId === attachment.id || busy} onClick={() => void openAttachment(attachment)} className="min-h-11 rounded-lg border border-line px-3 py-1 font-semibold disabled:opacity-50">{openingId === attachment.id ? "Naya link ban raha hai" : "Naya private link"}</button>
      </div>
        : <button type="button" disabled={openingId === attachment.id || busy} onClick={() => void openAttachment(attachment)} className="min-h-11 rounded-lg border border-line px-3 py-1 font-semibold disabled:opacity-50">{openingId === attachment.id ? "File khul rahi hai" : "Private file dekhein"}</button>}
    </li>)}</ul>}
    <form onSubmit={upload} className="mt-2 flex flex-wrap items-center gap-2 print:hidden">
      <label className="text-sm">File jorein<input name="health-attachment" type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} className="ml-2 max-w-full text-sm" /></label>
      <button disabled={busy} className="min-h-11 rounded-lg border border-berseem px-3 text-sm font-semibold text-berseem disabled:opacity-50">Private file upload</button>
    </form>
    <p className="mt-1 text-xs text-muted">PDF, JPEG ya PNG · 10 MB tak · sirf farm ke authorized user</p>
    {message && <p role="status" className="mt-1 text-xs text-muted">{message}</p>}
  </div>;
}

export function AnimalHealthHistory({ animalId, tag, events, attachments, categories, accounts, today, active, busy, run }: {
  animalId: string;
  tag: string;
  events: HealthEvent[];
  attachments: HealthEventAttachment[];
  categories: ExpenseCategory[];
  accounts: Account[];
  today: string;
  active: boolean;
  busy: boolean;
  run: (task: () => Promise<void>) => Promise<void>;
}) {
  const showUpcomingTabs = upcomingSehatEnabled();
  const access = useFarmAccess();
  const [activeSehatTab, setActiveSehatTab] = useState<SehatTab>("ilaj");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [cost, setCost] = useState(0);
  const [kind, setKind] = useState("vaccine");
  const [milkWithdrawal, setMilkWithdrawal] = useState(false);
  const [eventDate, setEventDate] = useState(today);
  const [withdrawalStartsOn, setWithdrawalStartsOn] = useState(today);
  const [withdrawalUntil, setWithdrawalUntil] = useState("");
  const [validationMessage, setValidationMessage] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [filter, setFilter] = useState<HealthFilter>("all");
  const veterinaryDetailsAccess = useQuery({
    queryKey: ["veterinary-details-access"],
    queryFn: canManageVeterinaryDetails,
    refetchOnMount: "always",
    retry: false,
  });
  const canManagePrivateDetails = veterinaryDetailsAccess.data === true && !veterinaryDetailsAccess.isFetching;
  const showMastitis = access.role === "admin" && can(access, "animals.view") && canManagePrivateDetails;
  const showSehatTabs = showUpcomingTabs || showMastitis;
  const visibleTabs = sehatTabs.filter(({ id }) => id === "ilaj" || (id === "vaccination" && showUpcomingTabs) || (id === "mastitis" && showMastitis));
  const history = [...events].filter((event) => filter === "all" || event.kind === filter)
    .sort((a, b) => b.event_date.localeCompare(a.event_date) || b.created_at.localeCompare(a.created_at));
  const vaccineHistory = events.filter((event) => event.kind === "vaccine")
    .sort((a, b) => b.event_date.localeCompare(a.event_date) || b.created_at.localeCompare(a.created_at));
  const totalCost = events.reduce((sum, event) => sum + Number(event.cost || 0), 0);
  const farmCategories = categories.filter((category) => category.active && category.is_farm_cost);
  const activeAccounts = accounts.filter((account) => account.active);

  useEffect(() => {
    const syncFromUrl = () => {
      const url = new URL(window.location.href);
      const rawTab = url.searchParams.get("sehat");
      const requestedTab = isSehatTab(rawTab) ? rawTab : null;
      if (access.role === "admin" && veterinaryDetailsAccess.isFetching) return;
      const isVisible = (tab: SehatTab | null): tab is SehatTab => tab !== null
        && (tab === "ilaj" || (tab === "vaccination" && showUpcomingTabs) || (tab === "mastitis" && showMastitis));
      const rememberedTab = getRememberedSehatTab();
      const nextTab: SehatTab = isVisible(requestedTab) ? requestedTab
        : rawTab === null && isVisible(rememberedTab) ? rememberedTab
          : "ilaj";

      if ((rawTab !== null && rawTab !== nextTab) || (rawTab === null && nextTab !== "ilaj")) {
        url.searchParams.set("sehat", nextTab);
        window.history.replaceState(null, "", url);
      }

      setActiveSehatTab(nextTab);
      rememberSehatTab(nextTab);
    };

    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [animalId, showUpcomingTabs, showMastitis, access.role, veterinaryDetailsAccess.isFetching]);

  const selectSehatTab = (tab: SehatTab) => {
    if (!visibleTabs.some((item) => item.id === tab)) return;
    setActiveSehatTab(tab);
    rememberSehatTab(tab);
    const url = new URL(window.location.href);
    if (url.searchParams.get("sehat") !== tab) {
      url.searchParams.set("sehat", tab);
      window.history.pushState(null, "", url);
    }
  };

  const onSehatTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!showSehatTabs) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % visibleTabs.length;
    if (event.key === "ArrowLeft") nextIndex = (index + visibleTabs.length - 1) % visibleTabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = visibleTabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    tabRefs.current[nextIndex]?.focus();
    selectSehatTab(visibleTabs[nextIndex].id);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const title = String(values.get("title") ?? "").trim();
    const eventDate = String(values.get("date") ?? "");
    const start = String(values.get("treatment_start_date") ?? "") || null;
    const end = String(values.get("treatment_end_date") ?? "") || null;
    if (!title || !eventDate) return;
    if (start && end && end < start) {
      setValidationMessage("Treatment end tareekh, start tareekh se pehle nahi ho sakti.");
      (form.elements.namedItem("treatment_end_date") as HTMLInputElement | null)?.focus();
      return;
    }
    const withdrawalEnabled = values.get("milk_withdrawal") === "on";
    const withdrawalStart = String(values.get("withdrawal_starts_on") || eventDate);
    const withdrawalEnd = String(values.get("withdrawal_until") || "");
    if (withdrawalEnabled && !milkWithdrawalKinds.has(String(values.get("kind")))) {
      setValidationMessage("Milk hold sirf treatment, vaccine ya deworming entry ke saath record ho sakta hai."); return;
    }
    if (withdrawalEnabled && (!withdrawalEnd || withdrawalStart < eventDate || withdrawalStart > withdrawalEnd || withdrawalStart > today || withdrawalEnd > addDays(today, 3650))) {
      setValidationMessage("Hold ki shuru ki tareekh health entry se pehle ya aaj se aage nahi ho sakti; vet/label ki dates check karein.");
      const invalidStart = withdrawalStart < eventDate || withdrawalStart > today;
      (form.elements.namedItem(invalidStart ? "withdrawal_starts_on" : "withdrawal_until") as HTMLInputElement | null)?.focus();
      return;
    }
    const nextDueDate = String(values.get("next_due_date") || "") || null;
    if (nextDueDate && nextDueDate < eventDate) {
      setValidationMessage("Agli due tareekh, health entry ki tareekh se pehle nahi ho sakti.");
      (form.elements.namedItem("next_due_date") as HTMLInputElement | null)?.focus();
      return;
    }
    setValidationMessage(""); setSaveMessage("");
    const expense = Number(values.get("cost") || 0) > 0;
    void run(async () => {
      await recordHealthEvent({
        animalId, date: eventDate, kind: String(values.get("kind")), title,
        cost: expense ? parseAmount(String(values.get("cost"))) : 0,
        nextDueDate,
        categoryId: expense ? String(values.get("category_id") || "") || null : null,
        accountId: expense ? String(values.get("account_id") || "") || null : null,
        medicine: String(values.get("medicine") || "").trim() || null,
        veterinarian: String(values.get("vet") || "").trim() || null,
        notes: String(values.get("notes") || "").trim() || null,
        symptoms: canManagePrivateDetails ? String(values.get("symptoms") || "").trim() || null : null,
        diagnosis: canManagePrivateDetails ? String(values.get("diagnosis") || "").trim() || null : null,
        severity: canManagePrivateDetails ? String(values.get("severity") || "") || null : null,
        currentCondition: canManagePrivateDetails ? String(values.get("current_condition") || "").trim() || null : null,
        medicineType: canManagePrivateDetails ? String(values.get("medicine_type") || "").trim() || null : null,
        dosage: canManagePrivateDetails ? String(values.get("dosage") || "").trim() || null : null,
        route: canManagePrivateDetails ? String(values.get("route") || "").trim() || null : null,
        treatmentStartDate: canManagePrivateDetails ? start : null,
        treatmentEndDate: canManagePrivateDetails ? end : null,
        withdrawalStartsOn: withdrawalEnabled ? withdrawalStart : null,
        withdrawalUntil: withdrawalEnabled ? withdrawalEnd : null,
      });
      setSaveMessage(withdrawalEnabled ? "Health entry aur milk hold save ho gaye." : "Health entry save ho gayi.");
      form.reset();
      setCost(0); setKind("vaccine"); setMilkWithdrawal(false); setEventDate(today); setWithdrawalStartsOn(today); setWithdrawalUntil("");
      setValidationMessage("");
    });
  };

  const filters: { id: HealthFilter; label: string }[] = [
    { id: "all", label: "Tamam history" }, { id: "vaccine", label: "Vaccines" }, { id: "deworming", label: "Deworming" },
  ];

  return <Panel title="Sehat aur vet history" className="lg:col-span-2">
    {showSehatTabs && <div className="-mx-1 mb-3 overflow-x-auto px-1 pb-1">
      <div role="tablist" aria-label="Sehat ke sections" className="flex w-max min-w-full gap-2">
        {visibleTabs.map(({ id, label, Icon }, index) => <button
          key={id}
          ref={(element) => { tabRefs.current[index] = element; }}
          type="button"
          id={`sehat-tab-${id}`}
          role="tab"
          aria-selected={activeSehatTab === id}
          aria-controls={`sehat-panel-${id}`}
          tabIndex={activeSehatTab === id ? 0 : -1}
          onClick={() => selectSehatTab(id)}
          onKeyDown={(event) => onSehatTabKeyDown(event, index)}
          className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem ${activeSehatTab === id ? "border-berseem bg-berseem-soft text-berseem-deep" : "border-line bg-paper text-ink hover:bg-ground"}`}
        ><Icon aria-hidden="true" size={18} strokeWidth={2} />{label}</button>)}
      </div>
    </div>}
    <div
      id="sehat-panel-ilaj"
      role={showSehatTabs ? "tabpanel" : undefined}
      aria-labelledby={showSehatTabs ? "sehat-tab-ilaj" : undefined}
      hidden={showSehatTabs && activeSehatTab !== "ilaj"}
      className="min-w-0"
    >
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted">Health record par darj kharcha — farm expenses ke saath sirf aik dafa ledger mein jata hai.</p>
      <strong className="text-sm">Recorded medical total: {money(totalCost)}</strong>
    </div>
    <p className="mt-1 text-xs text-muted">Private tashkhees, dose aur prescription/report sirf farm malik dekh sakta hai; app medical advice nahi deti.</p>
    {active && <form onSubmit={submit} className="mt-3 grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2 lg:grid-cols-3 print:hidden">
      <h3 className="font-semibold sm:col-span-2 lg:col-span-3">Nayi health ya vaccine entry</h3>
      <label className="text-sm font-semibold">Entry ka naam<input name="title" required maxLength={180} placeholder="Misal: FMD vaccination" className={field} disabled={busy} /></label>
      <label className="text-sm font-semibold">Entry ki qism<select name="kind" aria-label="Health record type" value={kind} onChange={(e) => { setKind(e.target.value); if (!milkWithdrawalKinds.has(e.target.value)) setMilkWithdrawal(false); }} className={field} disabled={busy}>{Object.entries(kindLabel).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
      <label className="text-sm font-semibold">Tareekh<input name="date" type="date" required max={today} value={eventDate} onChange={(e) => { setEventDate(e.target.value); setWithdrawalStartsOn(e.target.value); }} className={field} disabled={busy} /></label>
      {milkWithdrawalKinds.has(kind) && (canManagePrivateDetails ? <fieldset className="grid gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 sm:col-span-2 lg:col-span-3">
        <legend className="px-1 text-sm font-semibold">Milk sale hold (sirf jab vet ya product label kahe)</legend>
        <label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input name="milk_withdrawal" type="checkbox" checked={milkWithdrawal} onChange={(e) => setMilkWithdrawal(e.target.checked)} disabled={busy} />Is janwar ka doodh kuch din bechne ke liye nahi</label>
        {milkWithdrawal && <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm font-semibold">Hold shuru<input name="withdrawal_starts_on" type="date" min={eventDate} max={today} value={withdrawalStartsOn} onChange={(e) => setWithdrawalStartsOn(e.target.value)} className={field} disabled={busy} /></label>
          <label className="text-sm font-semibold">Milk sale hold aakhri din<input name="withdrawal_until" type="date" min={withdrawalStartsOn || undefined} max={addDays(today, 3650)} required value={withdrawalUntil} onChange={(e) => setWithdrawalUntil(e.target.value)} className={field} disabled={busy} /></label>
          <div className="flex flex-wrap gap-2 sm:col-span-2" role="group" aria-label="Hold duration shortcuts">
            {milkWithdrawalQuickDays.map((days) => <button key={days} type="button" disabled={busy} onClick={() => setWithdrawalUntil(addDays(withdrawalStartsOn || eventDate, days))} className="min-h-9 rounded-full border border-amber-800/30 bg-white px-3 text-xs font-semibold disabled:opacity-50">+{days} din</button>)}
          </div>
          <p className="text-xs text-muted sm:col-span-2">Hold treatment, vaccine ya deworming ki tareekh ya us ke baad, aaj tak shuru ho sakta hai; future start allowed nahi. Aakhri tareekh tak doodh sale par held rahega. Yeh tareekh vet ya product label se darj karein; app duration ya medical mashwara nahi deti. Sale aglay farm day se khud resume hogi.</p>
        </div>}
      </fieldset> : <p role={veterinaryDetailsAccess.isPending || veterinaryDetailsAccess.isFetching ? "status" : undefined} className="text-sm text-muted sm:col-span-2 lg:col-span-3">
        {veterinaryDetailsAccess.isPending || veterinaryDetailsAccess.isFetching
          ? "Milk hold save karne ke liye owner access check ho raha hai…"
          : "Milk withdrawal sirf farm malik darj ya durust kar sakta hai."}
      </p>)}
      {canManagePrivateDetails ? <OwnerHealthDetailsFields disabled={busy} /> : <p className="text-xs text-muted sm:col-span-2 lg:col-span-3">
        {veterinaryDetailsAccess.isError
          ? "Private vet tafseel ka access nahi mila; aam health record save kar sakte hain."
          : veterinaryDetailsAccess.isPending || veterinaryDetailsAccess.isFetching
            ? "Private vet tafseel ka access check ho raha hai."
            : "Nishaniyan, tashkhees aur dose sirf farm malik darj kar sakta hai. Authorized editor aam health record save kar sakte hain."}
      </p>}
      <label className="text-sm font-semibold">Medicine / vaccine product<input name="medicine" maxLength={180} placeholder="Product ka naam" className={field} disabled={busy} /></label>
      <label className="text-sm font-semibold">Veterinarian<input name="vet" maxLength={180} className={field} disabled={busy} /></label>
      <label className="text-sm font-semibold">Agli due tareekh<input name="next_due_date" type="date" className={field} disabled={busy} /></label>
      <label className="text-sm font-semibold">Kharcha Rs<input name="cost" type="number" min="0" step="0.01" aria-label="Kharcha" className={field} onChange={(event) => setCost(Number(event.target.value) || 0)} disabled={busy} /></label>
      {cost > 0 && <>
        <label className="text-sm font-semibold">Kharcha category<select name="category_id" required className={field} disabled={busy}>{farmCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label className="text-sm font-semibold">Kharcha account<select name="account_id" required className={field} disabled={busy}>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
      </>}
      <label className="text-sm font-semibold sm:col-span-2 lg:col-span-3">Notes<textarea name="notes" maxLength={1000} rows={2} className={field} disabled={busy} /></label>
      {validationMessage && <p role="alert" className="text-sm text-udhaar sm:col-span-2 lg:col-span-3">{validationMessage}</p>}
      {saveMessage && <p role="status" className="text-sm font-semibold text-berseem-deep sm:col-span-2 lg:col-span-3">{saveMessage}</p>}
      <button disabled={busy || (cost > 0 && (!farmCategories.length || !activeAccounts.length))} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white disabled:opacity-50 sm:col-span-2 lg:col-span-3">Health entry save</button>
    </form>}
    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Health history filter">
      {filters.map((item) => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${filter === item.id ? "border-berseem bg-ground text-berseem" : "border-line"}`}>{item.label}</button>)}
    </div>
    {history.length ? <ol className="mt-2 divide-y divide-line">{history.map((event) => {
      const eventAttachments = attachments.filter((attachment) => attachment.health_event_id === event.id);
      return <li key={event.id} id={`health-event-${event.id}`} className="scroll-mt-24 py-3 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2"><div>
          {event.is_mastitis_case ? <>
            <strong>{showMastitis ? "Mastitis case" : "Health record"}</strong> · {shortDate(event.event_date)}
            {showMastitis && <a href={`/janwar/?id=${encodeURIComponent(animalId)}&sehat=mastitis`} onClick={(click) => { if (click.button === 0 && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey) { click.preventDefault(); selectSehatTab("mastitis"); } }} className="ml-2 font-semibold text-berseem underline">Detail: Mastitis tab mein (sirf malik)</a>}
          </> : <>
            <strong>{event.title}</strong> · {shortDate(event.event_date)} · {kindLabel[event.kind] ?? event.kind}
            {(event.medicine || event.medicine_type) && <p>Product: {[event.medicine, event.medicine_type].filter(Boolean).join(" · ")}</p>}
            {(event.symptoms || event.diagnosis) && <p>{event.symptoms ? `Symptoms: ${event.symptoms}` : ""}{event.symptoms && event.diagnosis ? " · " : ""}{event.diagnosis ? `Vet ki tashkhees: ${event.diagnosis}` : ""}</p>}
            {(event.severity || event.current_condition) && <p>Severity / haalat: {[event.severity, event.current_condition].filter(Boolean).join(" · ")}</p>}
            {(event.dosage || event.route) && <p>Vet ki treatment tafseel: {[event.dosage, event.route].filter(Boolean).join(" · ")}</p>}
            {(event.treatment_start_date || event.treatment_end_date) && <p>Treatment: {event.treatment_start_date ? shortDate(event.treatment_start_date) : "—"} – {event.treatment_end_date ? shortDate(event.treatment_end_date) : "—"}</p>}
            {event.milk_withdrawal && <WithdrawalPeriodControls period={event.milk_withdrawal} eventDate={event.event_date} today={today} />}
            {event.vet && <p>Vet: {event.vet}</p>}{event.notes && <p>Notes: {event.notes}</p>}
            {event.next_due_date && <p className="font-semibold text-berseem">Agli due tareekh: {shortDate(event.next_due_date)}</p>}
          </>}
        </div><div className="text-right">{Number(event.cost) > 0 ? <strong>{money(event.cost)}</strong> : null}{event.expense_id && <p className="text-xs text-muted">Expense ledger mein linked</p>}</div></div>
        {!event.is_mastitis_case && canManagePrivateDetails && <HealthAttachments event={event} attachments={eventAttachments} busy={busy} run={run} />}
      </li>;
    })}</ol> : <p className="mt-3 text-sm text-muted">Is filter mein health record nahi.</p>}
    </div>
    {showUpcomingTabs && <>
      <section
        id="sehat-panel-vaccination"
        role="tabpanel"
        aria-labelledby="sehat-tab-vaccination"
        hidden={activeSehatTab !== "vaccination"}
        className="min-w-0"
      >
        <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div className="flex min-w-0 items-center gap-4 rounded-2xl border border-line bg-ground p-4 sm:p-5">
            <div aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-berseem-soft text-berseem-deep sm:h-20 sm:w-20">
              <Syringe size={34} strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-lg font-bold">Vaccine ka schedule</h3>
              <p className="mt-1 whitespace-nowrap text-[11px] text-muted sm:text-sm">Vaccine aur booster plan jald.</p>
              <span role="status" className="mt-2 inline-flex rounded-full bg-paper px-2.5 py-1 text-xs font-semibold text-berseem-deep">Jald aa raha hai</span>
            </div>
          </div>
          {vaccineHistory.length > 0 && <div className="min-w-0 rounded-2xl border border-line p-4">
            <h3 className="font-display font-bold">Pehle darj vaccine entries</h3>
            <ol className="mt-2 divide-y divide-line">
              {vaccineHistory.map((event) => <li key={event.id} className="py-3 text-sm first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <strong className="min-w-0 break-words">{event.title}</strong>
                  <time className="shrink-0 text-muted">{shortDate(event.event_date)}</time>
                </div>
                {event.medicine && <p className="mt-1 text-muted">Product: {event.medicine}</p>}
                {event.next_due_date && <p className="mt-1 font-semibold text-berseem-deep">Agli due tareekh: {shortDate(event.next_due_date)}</p>}
              </li>)}
            </ol>
            <a
              href={`/janwar/?id=${encodeURIComponent(animalId)}&sehat=ilaj`}
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                selectSehatTab("ilaj");
              }}
              className="mt-4 inline-flex min-h-11 items-center font-semibold text-berseem-deep underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-berseem"
            >Nayi vaccine entry → Ilaj aur milk hold</a>
          </div>}
        </div>
      </section>
    </>}
    {showMastitis && <section
      id="sehat-panel-mastitis"
      role="tabpanel"
      aria-labelledby="sehat-tab-mastitis"
      hidden={activeSehatTab !== "mastitis"}
      className="min-w-0"
    >
      <MastitisRegister animalId={animalId} tag={tag} today={today} active={active} selected={activeSehatTab === "mastitis"} categories={categories} accounts={accounts} />
    </section>}
  </Panel>;
}
