"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Body, PageHeader, Panel } from "./ui";
import ReportPeriodPicker, { type ReportPeriodPreset } from "./ReportPeriodPicker";
import { cashSaleKey, cashSalesPage, cashSaleSummary, saleNumber } from "@/lib/milk-cash-sales";
import { getSettings } from "@/lib/settings";
import { todayPK, monthStart } from "@/lib/dates";
import { litres, rs } from "@/lib/format";
import { buildPdfReport, downloadBlob, downloadFile, toCsv } from "@/lib/export-data";
import { friendlyError } from "@/lib/errors";
import { SHIFT_LABELS, type MilkShiftName } from "@/lib/milk-shifts";

export default function CashSaleReport() {
  const today = todayPK();
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const [preset, setPreset] = useState<ReportPeriodPreset>("month");
  const [shift, setShift] = useState<MilkShiftName | "">("");
  const [account, setAccount] = useState("");
  const [voided, setVoided] = useState(false);
  const [offset, setOffset] = useState(0);
  const [exportError, setExportError] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const valid = !!from && !!to && from <= to && to <= today && (Date.parse(to) - Date.parse(from)) / 86400000 <= 365;
  const page = useQuery({ queryKey: [...cashSaleKey, "report", from, to, shift, account, voided, offset],
    enabled: valid, queryFn: () => cashSalesPage(from, to, shift || null, account || null, voided, 50, offset) });
  const summary = useQuery({ queryKey: [...cashSaleKey, "summary", from, to], enabled: valid, queryFn: () => cashSaleSummary(from, to) });
  const settings = useQuery({ queryKey: ["farm-settings"], queryFn: getSettings });
  const columns = ["Tareekh", "Shift", "Sale #", "Litre", "Rate", "Amount", "Account", "Status"];
  const exportReport = async (kind: "csv" | "pdf") => {
    if (!valid || exportBusy || !settings.data) return;
    setExportBusy(true); setExportError("");
    try {
      const rows: Record<string, unknown>[] = [];
      for (let start = 0; ; start += 500) {
        const result = await cashSalesPage(from, to, shift || null, account || null, voided, 500, start);
        if (result.total_count > 10000) throw new Error("Export ke liye chhoti tareekh chunein (10,000 sales tak).");
        rows.push(...result.rows.map((r) => ({ "Tareekh": r.sale_date, "Shift": SHIFT_LABELS[r.shift], "Sale #": saleNumber(r.sale_no),
          "Litre": r.litres, "Rate": r.rate, "Amount": r.final_amount, "Account": r.account_name,
          "Status": r.voided_at ? "Radd" : r.source === "legacy" ? "Purana" : r.amount_adjusted ? "Badla" : "Chalu" })));
        if (start + result.rows.length >= result.total_count || !result.rows.length) break;
      }
      if (kind === "csv") downloadFile(`cash-sales-${from}-${to}.csv`, toCsv(columns, rows, "Cash Sale Report"), "text/csv;charset=utf-8");
      else {
        const bytes = await buildPdfReport(`Cash Sale Report — ${from} se ${to}`, [{ title: "Har sale", columns, rows, orientation: "landscape" }], settings.data.farm_name);
        downloadBlob(`cash-sales-${from}-${to}.pdf`, new Blob([bytes], { type: "application/pdf" }));
      }
    } catch (e) { setExportError(friendlyError(e)); } finally { setExportBusy(false); }
  };
  return <><PageHeader title="Cash Sale Report" sub="Naqd doodh farokht — har sale, account aur radd" back="/reports/" />
    <Body className="space-y-4">
      <ReportPeriodPicker label="Cash Sale Report" today={today} allFrom={from} preset={preset} from={from} to={to}
        onPreset={setPreset} onRange={(a,b) => { setFrom(a); setTo(b); setOffset(0); }} allDisabled />
      <div className="flex flex-wrap gap-2">
        <label className="text-sm">Shift <select className="min-h-11 rounded-xl border border-line bg-white px-2" value={shift} onChange={(e) => { setShift(e.target.value as MilkShiftName | ""); setOffset(0); }}><option value="">Sab</option>{Object.entries(SHIFT_LABELS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-sm">Account <select className="min-h-11 rounded-xl border border-line bg-white px-2" value={account} onChange={(e) => { setAccount(e.target.value); setOffset(0); }}><option value="">Sab</option>{summary.data?.accounts.map((a) => <option key={a.account_id} value={a.account_id}>{a.account_name}</option>)}</select></label>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={voided} onChange={(e) => { setVoided(e.target.checked); setOffset(0); }} /> Radd bhi dikhaein</label>
        <button disabled={!valid || exportBusy || !settings.data} onClick={() => void exportReport("pdf")} className="min-h-11 rounded-xl border border-line px-4">PDF</button>
        <button disabled={!valid || exportBusy || !settings.data} onClick={() => void exportReport("csv")} className="min-h-11 rounded-xl border border-line px-4">CSV</button>
      </div>
      {!valid && <p role="alert">Tareekh ki muddat 366 din tak chunein.</p>}
      {exportError && <p role="alert" className="text-udhaar">{exportError}</p>}
      {summary.data && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[
        ["Kul naqd farokht", rs(summary.data.amount), litres(summary.data.litres)],
        ["Ausat rate", rs(summary.data.average_rate), "per litre"],
        ["Amount badla", `${summary.data.adjusted_count} sales`, rs(summary.data.adjustment)],
        ["Radd", `${summary.data.voided_count} sales`, rs(summary.data.voided_amount)],
      ].map(([label,value,sub]) => <div key={label} className="rounded-2xl border border-line bg-white p-4"><p className="text-sm text-muted">{label}</p><strong className="text-xl">{value}</strong><p className="text-xs text-muted">{sub}</p></div>)}</div>}
      {(page.isError || summary.isError) && <p role="alert" className="text-udhaar">{friendlyError(page.error || summary.error)}</p>}
      {valid && page.isPending && <p role="status">Naqd sales load ho rahi hain…</p>}
      <Panel><h2 className="mb-3 font-display text-lg font-bold">Har sale</h2>
        {page.isSuccess && !page.data.rows.length && <p>Is muddat mein koi sale nahi.</p>}
        <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm"><thead><tr>{columns.map((c) => <th key={c} className="border-b border-line px-2 py-2">{c}</th>)}</tr></thead>
          <tbody>{page.data?.rows.map((r) => <tr key={r.id} className={`border-b border-line ${r.voided_at ? "text-muted line-through" : ""}`}>
            {[r.sale_date, SHIFT_LABELS[r.shift], saleNumber(r.sale_no), litres(r.litres), rs(r.rate), rs(r.final_amount), r.account_name,
              r.voided_at ? "Radd" : r.source === "legacy" ? "Purana · Naqd customer" : r.amount_adjusted ? "Badla" : "—"].map((v,i) => <td key={i} className="px-2 py-2">{v}</td>)}
          </tr>)}</tbody></table></div>
        {page.data && page.data.total_count > 50 && <nav className="mt-3 flex gap-2"><button disabled={!offset} onClick={() => setOffset(Math.max(0, offset-50))}>Pichla</button><button disabled={offset+50 >= page.data.total_count} onClick={() => setOffset(offset+50)}>Agla</button></nav>}
      </Panel>
      {summary.data && <Panel><h2 className="font-bold">Account ke hisaab se</h2>{summary.data.accounts.map((a) => <p key={a.account_id}>{a.account_name} · {rs(a.amount)}</p>)}
        <p className="mt-3 text-sm text-muted">Purani customer-linked sales bhi report mein shamil hain.</p></Panel>}
    </Body></>;
}
