"use client";
import { useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { cashSaleKey, calculatedPaisa, decimalUnits, formatPaisa, recordCashSale, saleNumber } from "@/lib/milk-cash-sales";
import type { Account } from "@/lib/farm-data";
import { friendlyError } from "@/lib/errors";
import { SHIFT_LABELS, type MilkShiftName } from "@/lib/milk-shifts";
import { litres } from "@/lib/format";

const field = "min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm font-semibold text-ink shadow-sm outline-none focus:border-berseem focus:ring-2 focus:ring-berseem/20 max-sm:min-h-14 max-sm:text-lg";
function defaultAccount(accounts: Account[]) {
  try { const last = localStorage.getItem("milk-cash-last-account"); if (accounts.some((a) => a.id === last)) return last!; } catch { /* storage may be unavailable */ }
  return accounts.find((a) => a.is_farm_cash)?.id ?? accounts[0]?.id ?? "";
}
export default function CashSaleForm({ date, shift, available, shiftSaved = true, today, defaultRate, accounts, onSaved }: {
  date: string; shift: MilkShiftName; available: number; shiftSaved?: boolean; today: string; defaultRate: number;
  accounts: Account[]; onSaved: () => Promise<void>;
}) {
  const validAccounts = accounts.filter((a) => a.active && ["cash", "bank"].includes(a.kind) && a.opening_date <= date);
  const [account, setAccount] = useState(() => defaultAccount(validAccounts));
  const [quantity, setQuantity] = useState("");
  const [rate, setRate] = useState(String(defaultRate || ""));
  const [manual, setManual] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const q = decimalUnits(quantity), r = decimalUnits(rate);
  const calculated = q !== null && r !== null ? calculatedPaisa(q, r) : 0;
  const actual = manual === null ? calculated : decimalUnits(manual);
  const quantityError = !quantity ? "" : q === null ? "Litre 2 decimal tak (5.25)." : q <= 0 ? "Litre zero se zyada likhein."
    : q > 500000 ? "Ek sale 5000 L se zyada nahi." : shiftSaved && q > Math.round(available * 100)
      ? `Sirf ${litres(available)} bacha hai. Kam litre likhein ya pehle production darj karein.` : "";
  const rateError = !rate || r === 0 ? "Rate likhein." : r === null || r > 9999999999 ? "Rate 2 decimal tak likhein." : "";
  const amountError = manual !== null && (actual === null || actual <= 0 || actual > 999999999999) ? "Sahi amount 2 decimal tak likhein." : "";
  const accountValid = validAccounts.some((a) => a.id === account);
  const canSave = !!q && !!r && !!actual && !quantityError && !rateError && !amountError && accountValid && shiftSaved && date <= today && !busy;
  const change = () => { setWarning(""); setError(""); setSuccess(""); };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave || lock.current || q === null || r === null || actual === null) return;
    const key = JSON.stringify([date, shift, q, r, actual, account, note.trim()]);
    if (calculated > 0 && Math.abs(actual - calculated) > calculated * .3 && warning !== key) {
      setWarning(key); amountRef.current?.focus(); return;
    }
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    lock.current = true; setBusy(true); setError(""); setSuccess("");
    try {
      const saved = await recordCashSale({ requestId: attempt.current.id, date, shift, litres: q / 100,
        rate: r / 100, finalAmount: actual / 100, accountId: account, note: note.trim() || null });
      try { localStorage.setItem("milk-cash-last-account", account); } catch { /* storage may be unavailable */ }
      setSuccess(`${saleNumber(saved.sale_no)} save ho gayi · ${litres(q / 100)} · Rs ${formatPaisa(actual)} → ${validAccounts.find((a) => a.id === account)?.name}`);
      attempt.current = null; setQuantity(""); setManual(null); setNote(""); setNoteOpen(false); setWarning("");
      quantityRef.current?.focus();
      await Promise.allSettled([onSaved(), qc.invalidateQueries({ queryKey: cashSaleKey })]);
    } catch (problem) { setError(friendlyError(problem)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <form onSubmit={submit} noValidate aria-busy={busy} className="grid gap-3">
    <div aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[#cfe3cc] bg-[#eff6ea] px-3 py-2 text-sm">
      <span>Bechne ke liye doodh · {SHIFT_LABELS[shift]}</span><strong className="text-lg text-berseem-deep">{litres(available)}</strong>
      <span className="text-muted">Koi customer nahi chahiye · paisa seedha chune hue account mein</span>
    </div>
    {date > today && <p role="alert" className="text-sm text-udhaar">Aane wale din ki sale nahi.</p>}
    {!shiftSaved && date <= today && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">Pehle upar is shift ki production save karein (doodh na ho to 0 likhein), phir naqd sale darj karein.</p>}
    <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
      <div className="min-w-0"><label htmlFor="cash-litres" className="mb-1 block text-sm font-semibold">Quantity (Litres)</label>
        <input id="cash-litres" ref={quantityRef} inputMode="decimal" value={quantity} onChange={(e) => { setQuantity(e.target.value); setManual(null); change(); }} aria-invalid={!!quantityError} aria-describedby="cash-quantity-help" className={`${field} ${quantityError ? "border-udhaar" : ""}`} placeholder="0.00" />
        <div className="mt-1 grid grid-cols-4 gap-1">{[1,2,5,10].map((n) => <button key={n} type="button" onClick={() => { setQuantity(String(n)); setManual(null); change(); }} className="min-h-11 rounded-lg border border-line px-1 text-xs font-semibold">{n} L</button>)}</div>
        <p id="cash-quantity-help" className="mt-1 text-xs font-semibold text-udhaar">{quantityError || (!quantity ? "Litre likhein" : "")}</p>
      </div>
      <div className="min-w-0"><label htmlFor="cash-rate" className="mb-1 block text-sm font-semibold">Rate per Litre (Rs.)</label>
        <input id="cash-rate" inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value); setManual(null); change(); }} aria-invalid={!!rateError} aria-describedby="cash-rate-help" className={field} />
        <p id="cash-rate-help" className={`mt-1 text-xs ${rateError ? "text-udhaar" : "text-muted"}`}>{rateError || "Settings ka rate · sirf is sale ke liye"}</p>
      </div>
      <div className="min-w-0"><label htmlFor="cash-amount" className="mb-1 block text-sm font-semibold">Total Amount (Rs.)</label>
        <input id="cash-amount" ref={amountRef} inputMode="decimal" value={manual ?? (quantity ? formatPaisa(calculated) : "")} onChange={(e) => { setManual(e.target.value); change(); }} aria-invalid={!!amountError} aria-describedby="cash-amount-help" className={`${field} bg-[#eff6ea]`} placeholder="0.00" />
        <div id="cash-amount-help" className="mt-1 text-xs">{amountError ? <p className="text-udhaar">{amountError}</p> : warning ?
          <p role="alert" className="rounded-lg bg-amber-50 p-2 font-semibold text-amber-900">⚠ Hisaab Rs {formatPaisa(calculated)} hai, aap Rs {formatPaisa(actual ?? 0)} likh rahe hain — sahi hai? Dobara Save dabayein.</p>
          : manual !== null ? <><p className="text-amber-900">✎ Rs {formatPaisa(Math.abs((actual ?? 0) - calculated))} {(actual ?? 0) < calculated ? "kam" : "zyada"} · hisaab Rs {formatPaisa(calculated)}</p>
          <button type="button" className="min-h-11 text-berseem underline" onClick={() => { setManual(null); change(); }}>Hisaab wala amount wapas</button></> : <p className="text-muted">Litre × rate se khud banta hai</p>}</div>
      </div>
      <div className="min-w-0"><label htmlFor="cash-account" className="mb-1 block text-sm font-semibold">Receiving Account</label>
        <select id="cash-account" value={account} onChange={(e) => { setAccount(e.target.value); change(); }} className={field}><option value="">Account chunein</option>{validAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.is_farm_cash ? "Galla" : a.kind === "bank" ? "Bank" : "Cash"})</option>)}</select>
        <p className={`mt-1 text-xs ${accountValid ? "text-muted" : "text-udhaar"}`}>{accountValid ? "Paisa is account mein record hoga" : "Paisa kis account mein aaya? Chunein"}</p>
      </div>
      <div className="min-w-0 sm:col-span-2">
        <button disabled={!canSave} className="min-h-11 w-full break-words rounded-xl bg-berseem px-4 py-2 font-bold text-white shadow-sm disabled:opacity-50 max-sm:min-h-14">{busy ? "Saving…" : `▣ Save Cash Sale${actual ? ` · Rs ${formatPaisa(actual)}` : ""}`}</button>
      </div>
    </div>
    <button type="button" className="min-h-11 justify-self-start text-sm font-semibold text-berseem underline" onClick={() => setNoteOpen(!noteOpen)}>{noteOpen ? "− Note band karein" : "+ Note likhein (ikhtiyari)"}</button>
    {noteOpen && <label className="text-sm font-semibold">Note (ikhtiyari)<input value={note} maxLength={200} onChange={(e) => { setNote(e.target.value); change(); }} className={field} /><span className="text-xs text-muted">{note.length}/200</span></label>}
    <p className="text-xs text-muted">Har sale alag number ke saath save hoti hai · Enter se bhi save · aik click = aik sale</p>
    {error && <p role="alert" className="text-sm text-udhaar">{error} Dobara koshish karein.</p>}
    {success && <p role="status" className="rounded-xl bg-berseem-soft p-3 font-semibold text-berseem-deep">✓ {success}</p>}
  </form>;
}
