"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { closeFarmMonth, getMonthCloseSummary, getMonthLockEventsWithSignal, getMonthLocksWithSignal, previousMonth, recentClosedMonths, reopenFarmMonth, sameMonthCloseSummary, validateMonthClose, type MonthCloseSummary } from "@/lib/month-close";
import { friendlyError } from "@/lib/errors";
import { formatDay, formatMonth, todayPK } from "@/lib/dates";
import { litres, rs } from "@/lib/format";
import { CalendarIcon, CheckIcon, ChevronDownIcon, ClockIcon, HistoryIcon, LockIcon, UnlockIcon, WarningIcon } from "./icons";
import { InfoTip } from "./settings/InfoTip";
import { SettingsSelect } from "./settings/SettingsSelect";

const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3";

function ErrorCard({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return <div role="alert" className="flex min-w-0 items-start gap-3 rounded-2xl border border-udhaar bg-udhaar-soft p-4 text-udhaar">
    <WarningIcon className="mt-0.5 shrink-0" />
    <div className="min-w-0 flex-1"><p className="font-bold">{title}</p><p className="break-words text-sm">{message}</p><button type="button" onClick={onRetry} className="mt-2 min-h-11 rounded-xl border border-udhaar bg-paper px-3 font-semibold">Dobara koshish</button></div>
  </div>;
}

function monthTileList(year: string, currentMonth: string): string[] {
  return Array.from({ length: 12 }, (_, index) => `${year}-${String(12 - index).padStart(2, "0")}`).filter((month) => month <= currentMonth);
}

function pakistanDay(timestamp: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(timestamp));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function MonthCloseSection() {
  const client = useQueryClient();
  const [month, setMonth] = useState(() => previousMonth());
  const [yearChoice, setYearChoice] = useState("recent");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [confirmMonth, setConfirmMonth] = useState("");
  const [reviewed, setReviewed] = useState<MonthCloseSummary | null>(null);
  const [message, setMessage] = useState("");
  const locks = useQuery({ queryKey: ["month-locks"], queryFn: ({ signal }) => getMonthLocksWithSignal(signal), retry: false });
  const events = useQuery({ queryKey: ["month-lock-events"], queryFn: ({ signal }) => getMonthLockEventsWithSignal(signal), retry: 1, retryDelay: 750 });
  const selected = locks.data?.find((item) => item.month === `${month}-01`);
  const currentMonth = todayPK().slice(0, 7);
  const monthTiles = useMemo(() => yearChoice === "recent"
    ? [currentMonth, ...recentClosedMonths(todayPK()).slice(0, 11)]
    : monthTileList(yearChoice, currentMonth), [currentMonth, yearChoice]);
  const olderYears = Array.from({ length: 12 }, (_, index) => String(Number(currentMonth.slice(0, 4)) - index - 1));
  const closeIssue = validateMonthClose(month, todayPK());
  const summary = useQuery({ queryKey: ["month-close-summary", month], queryFn: ({ signal }) => getMonthCloseSummary(month, signal),
    enabled: !!locks.data && !selected && !closeIssue, retry: 1, retryDelay: 750 });
  const reviewedCurrent = !!reviewed && !!summary.data && sameMonthCloseSummary(reviewed, summary.data);
  const canClose = summary.isSuccess && !summary.isFetching && reviewedCurrent;
  const mutation = useMutation({
    mutationFn: async (input: { month: string; action: "close" | "reopen"; note: string; reason: string; reviewed: MonthCloseSummary | null }) => {
      if (input.action === "reopen") return reopenFarmMonth(input.month, input.reason);
      const fresh = await getMonthCloseSummary(input.month);
      if (!input.reviewed || !sameMonthCloseSummary(input.reviewed, fresh)) {
        throw new RangeError("Maheene ka hisaab badal gaya. Naya hisaab dekh kar dobara tasdeeq karein.");
      }
      return closeFarmMonth(input.month, input.note);
    },
    onSuccess: (changed, input) => {
      setMessage(changed ? input.action === "reopen" ? "Maheena dobara khul gaya." : "Maheena band ho gaya." : "Maheene ki haalat badal chuki thi; list refresh ho gayi.");
      setConfirmMonth(""); setReviewed(null); setReason(""); setNote("");
      void client.invalidateQueries({ queryKey: ["month-locks"] });
      void client.invalidateQueries({ queryKey: ["month-lock-events"] });
      void client.invalidateQueries({ queryKey: ["month-close-summary", input.month] });
      void client.invalidateQueries({ queryKey: ["farm-data"] });
    },
    onError: (_error, input) => {
      setReviewed(null);
      void client.invalidateQueries({ queryKey: ["month-locks"] });
      void client.invalidateQueries({ queryKey: ["month-lock-events"] });
      void client.invalidateQueries({ queryKey: ["month-close-summary", input.month] });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mutation.isPending) return;
    setMessage("");
    if (selected && confirmMonth !== formatMonth(`${month}-01`)) { setMessage("Dobara kholne se pehle maheena tasdeeq karein."); return; }
    if (selected && reason.trim().length < 5) { setMessage("Dobara kholne ki wajah likhein."); return; }
    if (!selected && note.trim().length < 5) { setMessage("Band karne ki wajah likhein."); return; }
    if (!selected && !canClose) { setMessage("Pehle naya hisaab dekh kar tasdeeq karein."); return; }
    mutation.mutate({ month, action: selected ? "reopen" : "close", note, reason, reviewed });
  };
  const selectMonth = (next: string) => {
    if (next >= currentMonth) return;
    setMonth(next); setReviewed(null); setMessage(""); setConfirmMonth(""); mutation.reset();
  };
  const monthTitle = formatMonth(`${month}-01`);

  return <section className="grid w-full min-w-0 gap-4 rounded-2xl border border-line bg-paper p-4 sm:p-5" aria-labelledby="month-close-heading">
    <header className="flex items-start gap-3"><span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-settings-month-soft text-settings-month"><LockIcon /></span><div className="min-w-0"><h2 id="month-close-heading" className="font-display text-xl font-bold">Maheena band</h2><p className="text-sm text-muted">Purane maheenay lock karein</p></div></header>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="flex items-center gap-2 font-semibold"><CalendarIcon className="text-settings-month" />Maheena chunein</p>
      <details className="relative">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl border border-line bg-paper px-3 font-semibold">Purane maheene <ChevronDownIcon aria-hidden="true" width={16} height={16} /></summary>
        <div className="absolute right-0 top-full z-20 mt-1 grid min-w-52 gap-1 rounded-xl border border-line bg-paper p-3 text-sm shadow-lg"><span className="font-semibold">Saal chunein</span><SettingsSelect label="Purane maheenon ka saal" value={yearChoice} options={[{ value: "recent", label: "Aakhri 12 maheene" }, ...olderYears.map((year) => ({ value: year, label: year }))]} onChange={(next) => { setYearChoice(next); if (next !== "recent") selectMonth(monthTileList(next, currentMonth)[0] ?? previousMonth(`${next}-01`)); }} /></div>
      </details>
    </div>
    {locks.isPending && <div role="status" aria-label="Maheene load ho rahe hain" className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-6">{Array.from({ length: 12 }, (_, index) => <div key={index} className="h-20 animate-pulse rounded-xl bg-ground motion-reduce:animate-none" />)}</div>}
    {locks.data && <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-6" aria-label="Maheene">
      {monthTiles.map((item) => {
        const isCurrent = item === currentMonth;
        const isLocked = locks.data?.some((row) => row.month === `${item}-01`) ?? false;
        const active = item === month;
        const Icon = isCurrent ? CalendarIcon : isLocked ? LockIcon : UnlockIcon;
        const status = isCurrent ? "Chal raha hai" : isLocked ? "Band" : "Khula";
        const tone = isCurrent ? "border-settings-accounts bg-settings-accounts-soft text-settings-accounts" : isLocked ? "border-udhaar/30 bg-udhaar-soft text-udhaar" : "border-settings-accounts/30 bg-settings-accounts-soft/50 text-settings-accounts";
        return <button type="button" key={item} onClick={() => selectMonth(item)} aria-pressed={active} aria-label={`${formatMonth(`${item}-01`)}: ${status}`} className={`flex min-h-[5rem] min-w-0 flex-col items-start justify-between gap-1 rounded-xl border p-2 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-haldi ${tone} ${active ? "border-2 border-ink shadow-sm" : ""}`}>
          <Icon width={19} height={19} /><span className="min-w-0"><span className="block break-words font-bold leading-4">{formatMonth(`${item}-01`)}</span><span className="mt-1 flex items-center gap-1 text-[11px] font-semibold">{isCurrent && <CalendarIcon width={13} height={13} />}{status}</span></span>
        </button>;
      })}
    </div>}

    {locks.isPending && <div aria-hidden="true" className="h-44 animate-pulse rounded-2xl bg-ground motion-reduce:animate-none" />}
    {locks.isError && <ErrorCard title="Maheenay nahi khulay" message={friendlyError(locks.error)} onRetry={() => void locks.refetch()} />}
    {locks.data && <article className={`grid min-w-0 gap-4 rounded-2xl border-2 p-4 ${selected ? "border-udhaar/40 bg-udhaar-soft/40" : "border-settings-accounts/40 bg-settings-accounts-soft/40"}`}>
      <header className="flex min-w-0 items-start gap-3"><span className={`grid size-11 shrink-0 place-items-center rounded-xl bg-paper ${selected ? "text-udhaar" : "text-settings-accounts"}`}>{selected ? <LockIcon /> : <UnlockIcon />}</span><div className="min-w-0 flex-1"><h3 className="font-display text-lg font-bold">{monthTitle} {selected ? "band hai" : "khula hai"}</h3><p className="text-sm text-muted">{selected ? "Entries band hain" : "Hisaab check karke band karein"}</p></div><InfoTip label="Month lock"><p>{selected ? "Dobara kholne se entries phir edit ho sakti hain. Har faisla history mein record hota hai." : "Band karne se is maheene ki entries lock hoti hain. History baqi rehti hai."}</p></InfoTip></header>
      {selected ? <>
        {selected.locked_at && <p className="flex items-center gap-2 text-sm text-muted"><ClockIcon width={17} height={17} />Band kiya: {formatDay(pakistanDay(selected.locked_at))}</p>}
        <label className="font-semibold">Wajah (zaroori)<input form="month-close-form" required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Misal: hisaab durust karna hai" className={field} /></label>
        <label className="font-semibold">{monthTitle} likh kar tasdeeq karein<input form="month-close-form" required value={confirmMonth} onChange={(event) => setConfirmMonth(event.target.value)} placeholder={monthTitle} className={field} /></label>
        <button type="submit" form="month-close-form" disabled={mutation.isPending || confirmMonth !== monthTitle || reason.trim().length < 5} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-settings-accounts px-4 font-bold text-white disabled:opacity-50"><UnlockIcon />{mutation.isPending ? "Khol rahe hain…" : "Kholein"}</button>
      </> : <>
        {summary.isPending && <div role="status" aria-label="Hisaab load ho raha hai" className="h-36 animate-pulse rounded-xl bg-ground motion-reduce:animate-none" />}
        {summary.isError && <ErrorCard title="Hisaab load nahi hua" message={friendlyError(summary.error)} onRetry={() => void summary.refetch()} />}
        {summary.data && <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-paper p-3 text-sm sm:grid-cols-3"><p><span className="block text-xs text-muted">Doodh</span><strong>{litres(summary.data.produced)}</strong></p><p><span className="block text-xs text-muted">Sale</span><strong>{rs(summary.data.sales)}</strong></p><p><span className="block text-xs text-muted">Kharcha</span><strong>{rs(summary.data.expenses)}</strong></p><p><span className="block text-xs text-muted">Munafa</span><strong>{rs(summary.data.profit)}</strong></p><p><span className="block text-xs text-muted">Galla</span><strong>{summary.data.gallaClosing === null ? "Account nahi mila" : rs(summary.data.gallaClosing)}</strong></p></div>
          {summary.data.missingShifts > 0 && <p role="alert" className="flex items-start gap-2 rounded-xl border border-haldi bg-haldi-soft p-3 text-sm font-semibold text-haldi-ink"><WarningIcon className="shrink-0" />{summary.data.missingShifts} doodh shifts ki entries nahi milin. Band karne se pehle jaanch karein.</p>}
          <label className="flex min-h-11 items-start gap-2 text-sm font-semibold"><input form="month-close-form" type="checkbox" checked={reviewedCurrent} onChange={(event) => setReviewed(event.target.checked ? summary.data ?? null : null)} className="mt-1 size-5 accent-settings-accounts" />Hisaab dekh liya</label>
          <label className="font-semibold">Wajah (zaroori)<input form="month-close-form" required minLength={5} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Misal: maheene ka hisaab milaya" className={field} /></label>
          <button type="submit" form="month-close-form" disabled={mutation.isPending || !!closeIssue || !canClose || note.trim().length < 5} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-udhaar px-4 font-bold text-white disabled:opacity-50"><LockIcon />{mutation.isPending ? "Band ho raha hai…" : "Band karein"}</button>
        </div>}
      </>}
    </article>}

    {closeIssue && !selected && <p role="alert" className="flex items-center gap-2 rounded-xl bg-haldi-soft p-3 text-sm font-semibold text-haldi-ink"><WarningIcon />{closeIssue}</p>}
    {message && <p role="status" className="flex items-center gap-2 text-sm font-semibold text-settings-accounts"><CheckIcon />{message}</p>}
    {mutation.isError && <ErrorCard title="Tabdeeli tasdeeq nahi hui" message={`${friendlyError(mutation.error)} List refresh hui; dobara se pehle haal dekhein.`} onRetry={() => { mutation.reset(); void client.invalidateQueries({ queryKey: ["month-locks"] }); }} />}

    <form id="month-close-form" onSubmit={submit} />
    <section className="grid gap-2 border-t border-line pt-4" aria-labelledby="month-history-heading">
      <h3 id="month-history-heading" className="flex items-center gap-2 font-semibold"><HistoryIcon />Aakhri faislay</h3>
      {events.isPending && <div role="status" className="h-12 animate-pulse rounded-xl bg-ground motion-reduce:animate-none" />}
      {events.isError && <ErrorCard title="History nahi mili" message={friendlyError(events.error)} onRetry={() => void events.refetch()} />}
      {events.data && <ul className="grid divide-y divide-line rounded-xl border border-line bg-paper px-3 text-sm">{events.data.map((item) => <li key={item.id} className="flex min-w-0 items-start gap-2 py-3"><span className={item.action === "close" ? "text-udhaar" : "text-settings-accounts"}>{item.action === "close" ? <LockIcon width={17} height={17} /> : <UnlockIcon width={17} height={17} />}</span><span className="min-w-0 flex-1"><strong>{formatMonth(item.month)}</strong> · {item.action === "close" ? "Band" : "Khula"}<span className="block text-xs text-muted">{formatDay(pakistanDay(item.created_at))}{item.reason ? ` · ${item.reason}` : ""}</span></span></li>)}{!events.data.length && <li className="flex items-center gap-2 py-3 text-muted"><HistoryIcon width={17} height={17} />Abhi koi faisla nahi</li>}</ul>}
    </section>
  </section>;
}
