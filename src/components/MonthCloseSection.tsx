"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { closeFarmMonth, getMonthCloseSummary, getMonthLockEvents, getMonthLocks, previousMonth, recentClosedMonths, reopenFarmMonth, sameMonthCloseSummary, validateMonthClose, type MonthCloseSummary } from "@/lib/month-close";
import { friendlyError } from "@/lib/errors";
import { formatMonth, todayPK } from "@/lib/dates";
import { litres, rs } from "@/lib/format";
import { DateFormatHint } from "./DateFormatHint";
import { CheckIcon, LockIcon, UnlockIcon } from "./icons";

const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3";

export function MonthCloseSection() {
  const client = useQueryClient();
  const [month, setMonth] = useState(() => previousMonth());
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [confirmMonth, setConfirmMonth] = useState("");
  const [reviewed, setReviewed] = useState<MonthCloseSummary | null>(null);
  const [message, setMessage] = useState("");
  const locks = useQuery({ queryKey: ["month-locks"], queryFn: getMonthLocks });
  const events = useQuery({ queryKey: ["month-lock-events"], queryFn: getMonthLockEvents });
  const selected = locks.data?.find((item) => item.month === `${month}-01`);
  const currentMonth = todayPK().slice(0, 7);
  const monthTiles = [currentMonth, ...recentClosedMonths().slice(0, 11)];
  const closeIssue = validateMonthClose(month, todayPK());
  const summary = useQuery({ queryKey: ["month-close-summary", month], queryFn: () => getMonthCloseSummary(month),
    enabled: !!locks.data && !selected && !closeIssue });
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
      setMessage(changed ? input.action === "reopen" ? "Maheena dobara khul gaya." : "Maheena band ho gaya." : "Maheene ki haalat pehle hi badal chuki thi; list refresh ho gayi.");
      setConfirmMonth(""); setReviewed(null); setReason(""); setNote("");
      void client.invalidateQueries({ queryKey: ["month-locks"] });
      void client.invalidateQueries({ queryKey: ["month-lock-events"] });
      void client.invalidateQueries({ queryKey: ["month-close-summary", input.month] });
      void client.invalidateQueries({ queryKey: ["farm-data"] });
    },
    onError: (_error, input) => {
      // The server may have committed before a connection dropped. Read it back.
      setReviewed(null);
      void client.invalidateQueries({ queryKey: ["month-locks"] });
      void client.invalidateQueries({ queryKey: ["month-lock-events"] });
      void client.invalidateQueries({ queryKey: ["month-close-summary", input.month] });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setMessage("");
    if (selected && confirmMonth !== formatMonth(`${month}-01`)) { setMessage("Dobara kholne se pehle wohi maheena likhein."); return; }
    if (!selected && note.trim().length < 5) { setMessage("Band karne ki wajah kam az kam 5 harf likhein."); return; }
    if (!selected && !canClose) { setMessage("Pehle naya hisaab dekh kar tasdeeq karein."); return; }
    mutation.mutate({ month, action: selected ? "reopen" : "close", note, reason, reviewed });
  };
  return <section className="w-full rounded-2xl border border-line bg-paper p-5">
    <h2 className="font-display text-xl font-bold">Maheena band karein</h2>
    <p className="mt-1 text-sm text-muted">Guzra hua maheena band karne se us ki doodh, payment, kharcha aur galla entries badal nahi sakti. Band ya dobara kholne ki wajah zaroor likhein; har faisla record hota hai.</p>
    <form onSubmit={submit} className="mt-4 grid gap-3">
      <label className="font-semibold">Maheena<input type="month" required max={previousMonth()} value={month} onChange={(event) => { setMonth(event.target.value); setReviewed(null); setMessage(""); mutation.reset(); }} className={`${field} block`} /><DateFormatHint kind="month" /></label>
      {locks.data && <div><p className="text-sm font-semibold">Yeh saal aur pichhlay maheenay</p><div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">{monthTiles.map((item) => {
        const isCurrent = item === currentMonth;
        const isLocked = locks.data.some((row) => row.month === `${item}-01`);
        const Icon = isCurrent ? CheckIcon : isLocked ? LockIcon : UnlockIcon;
        const status = isCurrent ? "Chal raha hai" : isLocked ? "Band" : "Khula";
        return <button type="button" key={item} onClick={() => { setMonth(item); setReviewed(null); setMessage(""); mutation.reset(); }} aria-pressed={item === month} className={`flex min-h-[4.5rem] items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm ${item === month ? "border-settings-month bg-settings-month-soft text-settings-month" : "border-line bg-paper hover:bg-ground"}`}>
          <Icon className="shrink-0" width={20} height={20} /><span className="min-w-0 flex-1"><span className="block whitespace-normal break-words font-bold leading-4">{formatMonth(`${item}-01`)}</span><span className="text-xs text-muted">{status}</span></span>
        </button>;
      })}</div></div>}
      {locks.isPending && <p role="status" className="text-muted">Band maheenay load ho rahe hain…</p>}
      {locks.isError && <p role="alert" className="text-udhaar">Haalat nahi mili: {friendlyError(locks.error)} <button type="button" onClick={() => void locks.refetch()} className="underline">Dobara koshish</button></p>}
      {locks.data && <p className="text-sm font-semibold">{month ? formatMonth(`${month}-01`) : "Maheena"}: {selected ? "Band" : "Khula"}{selected?.locked_at ? ` · ${new Date(selected.locked_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}` : ""}</p>}
      {locks.data && selected ? <>
        <label className="font-semibold">Dobara kholne ki wajah<input required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Misal: galat entry ki correction" className={field} /></label>
        <label className="font-semibold">Tasdeeq ke liye {formatMonth(`${month}-01`)} likhein<input required value={confirmMonth} onChange={(event) => setConfirmMonth(event.target.value)} placeholder={formatMonth(`${month}-01`)} className={field} /></label>
        <button disabled={mutation.isPending || confirmMonth !== formatMonth(`${month}-01`) || reason.trim().length < 5} className="min-h-11 rounded-xl border border-udhaar px-4 font-bold text-udhaar disabled:opacity-50">{mutation.isPending ? "Khol rahe hain…" : "Maheena dobara kholein"}</button>
      </> : locks.data && <>
        {summary.isPending && <p role="status" className="text-sm text-muted">Maheene ka hisaab load ho raha hai…</p>}
        {summary.isError && <p role="alert" className="text-sm text-udhaar">Hisaab nahi mila: {friendlyError(summary.error)} <button type="button" className="underline" onClick={() => void summary.refetch()}>Dobara koshish</button></p>}
        {summary.data && <div className="rounded-xl bg-ground p-4 text-sm"><p className="font-bold">Band karne se pehle hisaab dekhein</p><dl className="mt-2 grid grid-cols-2 gap-2"><dt>Paida hua doodh</dt><dd className="text-right">{litres(summary.data.produced)}</dd><dt>Doodh ki sale</dt><dd className="text-right">{rs(summary.data.sales)}</dd><dt>Farm kharcha</dt><dd className="text-right">{rs(summary.data.expenses)}</dd><dt>Munafa / nuqsaan</dt><dd className="text-right">{rs(summary.data.profit)}</dd><dt>Farm galla closing</dt><dd className="text-right">{summary.data.gallaClosing === null ? "Account nahi mila" : rs(summary.data.gallaClosing)}</dd></dl>{summary.data.missingShifts > 0 && <p role="alert" className="mt-3 font-semibold text-udhaar">{summary.data.missingShifts} subah, dopehr ya shaam ki entries nahi milin. Band karne se pehle jaanch lein.</p>}</div>}
        {summary.data && <label className="flex items-start gap-2 text-sm font-semibold"><input type="checkbox" checked={reviewedCurrent} onChange={(event) => setReviewed(event.target.checked ? summary.data ?? null : null)} className="mt-1" /> Maine is maheene ka hisaab dekh liya hai.</label>}
        <p className="rounded-xl bg-settings-month-soft p-3 text-sm font-semibold text-settings-month">Band hone ke baad is maheene ki entries tab tak nahi badalengi jab tak aap wajah de kar dobara na kholein.</p>
        <label className="font-semibold">Band karne ki wajah (zaroori)<input required minLength={5} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Misal: maheene ka hisaab milaya" className={field} /></label>
        <button disabled={mutation.isPending || !!closeIssue || !canClose || note.trim().length < 5} className="min-h-11 rounded-xl bg-settings-month px-4 font-bold text-white disabled:opacity-50">{mutation.isPending ? "Band ho raha hai…" : "Wajah ke sath maheena band karein"}</button>
      </>}
      {closeIssue && !selected && <p role="alert" className="text-udhaar">{closeIssue}</p>}
      {message && <p role="status" className="text-berseem-deep">{message}</p>}
      {mutation.isError && <p role="alert" className="text-udhaar">Save ki tasdeeq nahi hui: {friendlyError(mutation.error)} List refresh hui hai; dobara karne se pehle haalat dekhein.</p>}
    </form>
    <h3 className="mt-5 border-t border-line pt-4 font-semibold">Aakhri faislay</h3>
    {events.isError && <p role="alert" className="text-udhaar">History nahi mili: {friendlyError(events.error)} <button type="button" onClick={() => void events.refetch()} className="underline">Dobara koshish</button></p>}
    {events.isPending && <p role="status" className="text-muted">History load ho rahi hai…</p>}
    {events.data && <ul className="mt-2 divide-y divide-line text-sm">{events.data.map((item) => <li key={item.id} className="py-2">{formatMonth(item.month)} · {item.action === "close" ? "Band" : "Dobara khula"} · {new Date(item.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}{item.reason && <span className="block text-muted">{item.reason}</span>}</li>)}{!events.data.length && <li className="py-2 text-muted">Abhi koi faisla nahi.</li>}</ul>}
  </section>;
}
