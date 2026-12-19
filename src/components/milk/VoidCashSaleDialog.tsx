"use client";
import { useEffect, useRef, useState } from "react";
import { friendlyError } from "@/lib/errors";
import { saleNumber, voidCashSale, type CashSale } from "@/lib/milk-cash-sales";
import { litres, rs } from "@/lib/format";

const reasons = ["Ghalat litre", "Ghalat account", "Customer ne wapas kiya", "Do baar darj"];
export default function VoidCashSaleDialog({ sale, onClose, onSaved }: {
  sale: CashSale; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close(); }, []);
  async function save() {
    if (lock.current || reason.trim().length < 3) return;
    lock.current = true; setBusy(true); setError("");
    try { await voidCashSale(sale.id, sale.version, reason.trim()); }
    catch (problem) { setError(friendlyError(problem)); lock.current = false; setBusy(false); return; }
    onClose();
    await onSaved().catch(() => {});
  }
  return <dialog ref={dialog} aria-labelledby="void-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    className="m-auto w-[min(92vw,480px)] rounded-2xl border border-line bg-paper p-5 text-ink shadow-xl backdrop:bg-ink/70">
    <h2 id="void-title" className="font-display text-xl font-bold">Sale radd karein?</h2>
    <p className="mt-1 text-sm text-muted">{saleNumber(sale.sale_no)} · {litres(sale.litres)} · {rs(sale.final_amount)} · {sale.account_name}</p>
    <p className="my-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{litres(sale.litres)} wapas chiller stock mein aur {rs(sale.final_amount)} {sale.account_name} se nikal jayenge. Record mitaya nahi jata.</p>
    <p className="text-sm font-semibold">Wajah (zaroory)</p>
    <div className="my-2 flex flex-wrap gap-2">{reasons.map((item) => <button key={item} type="button" aria-pressed={reason === item} onClick={() => setReason(item)} className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${reason === item ? "border-berseem bg-berseem-soft" : "border-line"}`}>{item}</button>)}</div>
    <label className="sr-only" htmlFor="void-reason">Radd karne ki wajah</label>
    <input id="void-reason" value={reason} maxLength={200} onChange={(event) => setReason(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-white px-3" />
    {error && <p role="alert" className="mt-2 text-sm text-udhaar">{error}</p>}
    <div className="mt-4 flex justify-end gap-2"><button type="button" disabled={busy} onClick={onClose} className="min-h-11 rounded-xl border border-line px-4">Wapas</button>
    <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void save()} className="min-h-11 rounded-xl bg-udhaar px-4 font-bold text-white disabled:opacity-50">{busy ? "Radd ho rahi hai…" : "Radd karein"}</button></div>
  </dialog>;
}
