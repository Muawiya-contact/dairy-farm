"use client";

import { useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { addDays } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { correctMilkWithdrawal, shortDate, type MilkWithdrawalPeriod } from "@/lib/farm-data";
import { refreshFarmViews } from "@/lib/query-refresh";

const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";

export function WithdrawalPeriodControls({ period, eventDate, today }: { period: MilkWithdrawalPeriod; eventDate: string; today: string }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [startsOn, setStartsOn] = useState(period.starts_on);
  const [untilDate, setUntilDate] = useState(period.until_date);
  const [reason, setReason] = useState("");
  const [voidPeriod, setVoidPeriod] = useState(false);
  const [busy, setBusy] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) return;
    setError(""); setMessage("");
    if (reason.trim().length < 3) { setError("Wajah kam az kam 3 harf likhein."); return; }
    if (!voidPeriod && (!startsOn || !untilDate || startsOn < eventDate || untilDate < startsOn || startsOn > today)) {
      setError("Hold ki shuru ki tareekh health entry se pehle ya aaj se aage nahi ho sakti; dono tareekhein check karein."); return;
    }
    submittingRef.current = true;
    setBusy(true);
    try {
      await correctMilkWithdrawal({ withdrawalId: period.id, expectedVersion: period.version,
        startsOn: voidPeriod ? null : startsOn, untilDate: voidPeriod ? null : untilDate,
        void: voidPeriod, reason: reason.trim() });
      await refreshFarmViews(queryClient, "animal");
      setMessage(voidPeriod ? "Milk hold reason ke sath cancel ho gaya." : "Milk hold ki dates update ho gayin.");
      setEditing(false); setReason(""); setVoidPeriod(false);
    } catch (problem) { setError(friendlyError(problem)); }
    finally { submittingRef.current = false; setBusy(false); }
  };
  const cancelled = period.voided_at !== null;
  return <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
    <p className="font-semibold">{cancelled ? "Milk hold cancelled" : `Milk sale hold through ${shortDate(period.until_date)}`}</p>
    {!cancelled && <p className="mt-0.5">Milk sale hold expiry ke aglay din khud khatam hogi.</p>}
    {cancelled && period.void_reason && <p className="mt-0.5">Wajah: {period.void_reason}</p>}
    {message && <p role="status" className="mt-1 font-medium">{message}</p>}
    {!editing ? <button type="button" onClick={() => { setStartsOn(period.starts_on); setUntilDate(period.until_date); setEditing(true); setError(""); }} className="mt-2 min-h-10 rounded-lg border border-amber-800/40 px-3 font-semibold underline">
      {cancelled ? "Hold dobara kholein" : "Hold ki tareekh durust karein / cancel karein"}
    </button> : <form onSubmit={submit} className="mt-2 grid gap-2 sm:grid-cols-2">
      <label className="font-semibold">Hold shuru<input aria-label="Withdrawal start date" type="date" value={startsOn} min={eventDate} max={today} onChange={(e) => setStartsOn(e.target.value)} className={field} disabled={busy || voidPeriod} /></label>
      <label className="font-semibold">Milk sale hold aakhri din<input aria-label="Withdrawal until date" type="date" value={untilDate} min={startsOn || eventDate} max={addDays(today, 3650)} onChange={(e) => setUntilDate(e.target.value)} className={field} disabled={busy || voidPeriod} /></label>
      <label className="font-semibold sm:col-span-2">Tabdeeli ki wajah<input aria-label="Withdrawal correction reason" value={reason} minLength={3} maxLength={500} onChange={(e) => setReason(e.target.value)} className={field} disabled={busy} placeholder="Misal: label ki tareekh dobara check ki" /></label>
      {!cancelled && <label className="flex min-h-10 items-center gap-2 font-semibold sm:col-span-2"><input type="checkbox" checked={voidPeriod} onChange={(e) => setVoidPeriod(e.target.checked)} disabled={busy} />Is milk hold ko cancel karein</label>}
      {error && <p role="alert" className="text-sm font-semibold text-udhaar sm:col-span-2">{error}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button disabled={busy} className="min-h-10 rounded-lg bg-berseem-deep px-3 font-semibold text-white disabled:opacity-50">{busy ? "Save ho raha hai…" : cancelled ? "Hold dobara kholein" : voidPeriod ? "Hold cancel karein" : "Tareekhein save karein"}</button>
        <button type="button" disabled={busy} onClick={() => { setEditing(false); setVoidPeriod(false); setError(""); }} className="min-h-10 rounded-lg border border-line px-3 font-semibold">Wapas</button>
      </div>
    </form>}
  </div>;
}
