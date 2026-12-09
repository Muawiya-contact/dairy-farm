"use client";

import { useRef, useState } from "react";
import LogoMark from "./LogoMark";
import { buildKhataMilkReceiptPdf } from "@/lib/customer-documents";
import { downloadBlobImmediately } from "@/lib/export-data";
import { friendlyError } from "@/lib/errors";
import { formatDay } from "@/lib/dates";
import { khataReceiptAmounts, khataSaleStatus, type KhataMilkReceipt } from "@/lib/khata-milk";
import { money } from "@/lib/farm-data";
import { litres } from "@/lib/format";
import type { FarmSettings } from "@/lib/settings";

export default function KhataReceipt({ receipt, farm, customerName }: {
  receipt: KhataMilkReceipt; farm: FarmSettings; customerName: string;
}) {
  const printArea = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const download = async () => {
    setBusy(true);
    setError("");
    try {
      const bytes = await buildKhataMilkReceiptPdf(farm, customerName, receipt);
      downloadBlobImmediately("khata-" + receipt.id + ".pdf", new Blob([bytes], { type: "application/pdf" }));
    } catch (issue) { setError(friendlyError(issue)); }
    finally { setBusy(false); }
  };
  const print = () => {
    const article = printArea.current;
    article?.classList.add("khata-receipt-print");
    try { window.print(); }
    finally { article?.classList.remove("khata-receipt-print"); }
  };
  return <article ref={printArea} aria-label="Khata sale receipt" className="mt-3 min-w-0 rounded-xl border border-line bg-paper p-4">
    <header className="flex items-center gap-3"><LogoMark size={36} /><div><h3 className="font-display font-bold">{farm.farm_name}</h3>{farm.contact_phone && <p className="text-sm">{farm.contact_phone}</p>}</div></header>
    <h4 className="mt-2 font-bold">Doodh ki Khata raseed</h4>
    <p className="break-all text-xs text-muted">{receipt.id}</p>
    <p className="text-sm">{customerName} · {formatDay(receipt.sale_date)} · {litres(receipt.litres)} · {money(receipt.rate)}/L</p>
    {receipt.payment_date && <p className="text-sm">Wusooli {formatDay(receipt.payment_date)} · {receipt.method === "bank" ? "Bank" : "Cash"}</p>}
    <p className="my-2 font-semibold text-berseem">{khataSaleStatus[receipt.status]}</p>
    <dl className="grid gap-1 text-sm sm:grid-cols-2">{khataReceiptAmounts(receipt).map(([label, value]) =>
      <div key={label} className="flex justify-between gap-2 border-b border-line py-1"><dt>{label}</dt><dd className="font-semibold">{money(value)}</dd></div>)}</dl>
    <div className="mt-3 flex flex-wrap gap-2 print:hidden">
      <button type="button" onClick={print} className="min-h-11 rounded-lg border border-line px-3 font-semibold">Raseed print karein</button>
      <button type="button" disabled={busy} onClick={() => void download()} className="min-h-11 rounded-lg bg-berseem px-3 font-semibold text-white">{busy ? "PDF tayyar ho raha hai" : "PDF download karein"}</button>
    </div>
    {error && <p role="alert" className="text-sm text-udhaar">{error}</p>}
  </article>;
}
