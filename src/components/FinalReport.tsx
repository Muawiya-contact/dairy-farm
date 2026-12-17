"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Body, PageHeader, Panel } from "./ui";
import { formatDay, formatMonth, monthStart, todayPK } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { litres, rs } from "@/lib/format";
import { isReportDateRange } from "@/lib/reporting";
import {
  buildFinalReportAnalytics, finalReportExportSections, finalReportRange, loadFinalReport,
  milkReconciliationVariance, type FinalReportPreset,
} from "@/lib/final-report";
import { buildPdfReport, buildXlsx, downloadBlob, type PdfSection } from "@/lib/export-data";
import { flattenFinancialExport } from "@/lib/financial-report";
import { sharePdfFile } from "@/lib/pdf-share";

type ExportAction = "pdf" | "excel" | "print" | "share";
const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";
const presets: { id: FinalReportPreset; label: string }[] = [
  { id: "month", label: "Yeh maheena" }, { id: "previous", label: "Pichla maheena" },
  { id: "year", label: "Yeh saal" }, { id: "custom", label: "Apni muddat" },
];
const periodText = (from: string, to: string) => {
  try { return `${formatDay(from)} se ${formatDay(to)} tak`; }
  catch { return "Durust tareekh chunein"; }
};
const selectedPeriod = (from: string, to: string) => {
  if (!from || !to) return "Muddat chunein";
  try { return from.slice(0, 7) === to.slice(0, 7) ? formatMonth(from) : `${formatMonth(from)} – ${formatMonth(to)}`; }
  catch { return "Muddat chunein"; }
};

function exportStatus(action: ExportAction, outcome?: "shared" | "cancelled" | "downloaded" | "previewed") {
  if (action === "print") return "Print dialog khul gaya.";
  if (action === "excel") return "Excel report download ho gayi.";
  if (outcome === "shared") return "Share menu khul gaya hai. WhatsApp mein recipient aur file check karke Send karein.";
  if (outcome === "cancelled") return "Share cancel ho gaya.";
  if (outcome === "previewed") return "PDF preview khul gaya hai. Dekhne ke baad PDF download karein.";
  if (action === "share") return "Is device par PDF share nahi ho saki; file download ho gayi. WhatsApp mein khud attach karein.";
  return "PDF download ho gayi.";
}

function SummaryCard({ label, value, note, tone }: { label: string; value: string; note?: string; tone: string }) {
  return <div className={`min-w-0 rounded-xl border border-line border-l-4 bg-paper p-4 shadow-sm ${tone}`}>
    <dt className="text-sm font-semibold">{label}</dt><dd className="mt-1 break-words font-display text-2xl font-bold leading-tight">{value}</dd>
    {note && <p className="mt-1 text-sm text-muted">{note}</p>}
  </div>;
}

export default function FinalReport() {
  const today = todayPK();
  const [preset, setPreset] = useState<FinalReportPreset>("month");
  const [from, setFrom] = useState(() => monthStart(today));
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState<ExportAction | null>(null);
  const [status, setStatus] = useState("");
  const validRange = isReportDateRange(from, to, today);
  const report = useQuery({ queryKey: ["final-report", from, to], enabled: validRange, queryFn: () => loadFinalReport(from, to) });
  const data = validRange ? report.data : undefined;
  const analytics = data ? buildFinalReportAnalytics(data, from, to) : undefined;
  const financial = data?.financial;
  const summary = financial?.period.summary;
  const milk = data?.milk;
  const khataCustomers = data?.khata.filter((row) => !row.is_grand_total) ?? [];
  const customerTotals = data?.khata.find((row) => row.is_grand_total);
  const expenses = data?.expenses ?? [];
  const rankedExpenses = expenses.slice().sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
  const milkDetails = milk?.daily.flatMap((day) => [
    ...day.free_details.map((detail) => ({ ...detail, date: day.report_date, kind: "Free / khairat" })),
    ...day.farm_use_details.map((detail) => ({ ...detail, date: day.report_date, kind: "Farm / ghar use" })),
    ...day.waste_details.map((detail) => ({ ...detail, date: day.report_date, kind: "Zaya / kharab" })),
  ]) ?? [];
  const cashBankClosing = data?.cashPosition.closing_cash_bank_balance ?? null;
  const milkVariance = milk ? milkReconciliationVariance({
    opening_litres: milk.totals.opening_litres, produced_litres: milk.totals.produced_litres,
    khata_litres: milk.totals.khata_litres, cash_litres: milk.totals.cash_litres,
    free_litres: milk.totals.free_litres, farm_use_litres: milk.totals.farm_use_litres,
    wasted_litres: milk.totals.wasted_litres, remaining_litres: milk.totals.closing_litres,
  }) : 0;
  const dailyWarnings = milk?.daily.filter((row) => milkReconciliationVariance(row) !== 0) ?? [];
  const totalExpenses = (summary?.farm_expenses ?? 0) + (summary?.home_expenses ?? 0);
  const hasSavedActivity = Boolean(data && (
    milk!.daily.length || financial!.period.customers.length || financial!.period.expenses.length
    || khataCustomers.some((row) => row.litres || row.charges || row.balance_adjustments || row.payments || row.opening_balance || row.opening_added)
    || financial!.otherIncome.length || data.ownerTransfers.deposit_count || data.ownerTransfers.withdrawal_count
    || financial!.accounts.some((row) => row.opening_balance || row.money_received || row.money_paid || row.closing_balance)
  ));

  const choosePreset = (value: FinalReportPreset) => {
    setPreset(value); setStatus("");
    if (value !== "custom") {
      const [start, end] = finalReportRange(value, today);
      setFrom(start); setTo(end);
    }
  };

  const runExport = async (action: ExportAction) => {
    if (!data || busy) return;
    setBusy(action); setStatus("");
    try {
      if (action === "print") { window.print(); setStatus(exportStatus(action)); return; }
      const sections: PdfSection[] = finalReportExportSections(data, from, to, today);
      const title = `Master Monthly Report — ${periodText(from, to)}`;
      const filename = `master-monthly-report-${from}-to-${to}`;
      if (action === "excel") {
        const flat = flattenFinancialExport(sections);
        const workbook = await buildXlsx("Master Monthly Report", flat.columns, flat.rows);
        downloadBlob(`${filename}.xlsx`, new Blob([workbook], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
        setStatus(exportStatus(action)); return;
      }
      const bytes = await buildPdfReport(title, sections, data.financial.period.farmName);
      if (action === "pdf") {
        const previewed = downloadBlob(`${filename}.pdf`, new Blob([bytes], { type: "application/pdf" }));
        setStatus(exportStatus(action, previewed ? "previewed" : "downloaded"));
      } else {
        const outcome = await sharePdfFile(`${filename}.pdf`, bytes, title, `${data.financial.period.farmName} · ${periodText(from, to)}`);
        setStatus(exportStatus(action, outcome));
      }
    } catch (error) { setStatus(`Report file nahi bani: ${friendlyError(error)}`); }
    finally { setBusy(null); }
  };

  return <>
    <PageHeader title="Master Monthly Report (ماہانہ مکمل حساب)" sub={`Dairy farm ka hisaab, ${selectedPeriod(from, to)}`} back="/reports/" />
    <Body className="print-report final-report space-y-4 pb-8">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="final-report-period">Report ki muddat</label>
          <select id="final-report-period" aria-label="Report ki muddat" value={preset} onChange={(event) => choosePreset(event.target.value as FinalReportPreset)} className={`${field} min-w-44 w-auto font-semibold`}>
            {presets.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
          <span className="rounded-xl border border-line bg-ground px-3 py-2 text-sm font-semibold">{selectedPeriod(from, to)}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy !== null || !data} onClick={() => void runExport("share")} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white disabled:opacity-50">{busy === "share" ? "File tayyar ho rahi hai…" : "WhatsApp Share"}</button>
          <button type="button" disabled={busy !== null || !data} onClick={() => void runExport("pdf")} className="min-h-11 rounded-xl bg-blue-600 px-4 font-bold text-white disabled:opacity-50">{busy === "pdf" ? "PDF tayyar ho rahi hai…" : "Export PDF"}</button>
          <button type="button" disabled={busy !== null || !data} onClick={() => void runExport("excel")} className="min-h-11 rounded-xl border border-line px-3 font-semibold disabled:opacity-50">Excel</button>
          <button type="button" disabled={busy !== null || !data} onClick={() => void runExport("print")} className="min-h-11 rounded-xl border border-line px-3 font-semibold disabled:opacity-50">Print</button>
        </div>
      </div>

      <details className="no-print rounded-2xl border border-line bg-paper p-4">
        <summary className="min-h-8 cursor-pointer font-semibold">Report ki tareekh badlein</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Muddat shuru<input aria-label="Final Report shuru ki tareekh" type="date" value={from} max={to || today} onChange={(event) => { setPreset("custom"); setFrom(event.target.value); setStatus(""); }} className={`${field} mt-1`} /></label>
          <label className="text-sm font-semibold">Muddat khatam<input aria-label="Final Report aakhri tareekh" type="date" value={to} min={from || undefined} max={today} onChange={(event) => { setPreset("custom"); setTo(event.target.value); setStatus(""); }} className={`${field} mt-1`} /></label>
        </div>
        <p className="mt-2 text-sm text-muted">{periodText(from, to)}. Farm ki Pakistan tareekh istemal hoti hai.</p>
      </details>

      {!validRange && <p role="alert" className="text-sm text-udhaar">Aaj tak ki sahi muddat chunein. Report 10 saal tak ki ho sakti hai.</p>}
      {validRange && report.isPending && <p role="status" className="text-sm text-muted">Master Monthly Report load ho rahi hai…</p>}
      {validRange && report.isError && <p role="alert" className="text-sm text-udhaar">Report nahi khuli: {friendlyError(report.error)} <button type="button" onClick={() => void report.refetch()} className="min-h-11 underline">Dobara koshish</button></p>}
      {data && <>
        <div className="flex flex-wrap items-end justify-between gap-2"><div><h2 className="font-display text-lg font-bold">{data.financial.period.farmName}</h2><p className="text-sm text-muted">{periodText(from, to)} · Sirf saved records</p></div><p className="no-print text-xs text-muted">Yeh report koi farm record nahi badalti.</p></div>

        <dl className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard label="Total milk (kul doodh)" value={litres(milk!.totals.produced_litres)} note="Chuni hui muddat ki paidawar" tone="border-l-blue-600" />
          <SummaryCard label="Total sales (kul farokht)" value={rs(milk!.totals.total_sales_amount)} note={`${litres(milk!.totals.khata_litres + milk!.totals.cash_litres)} sold · Khata + local cash billing`} tone="border-l-berseem" />
          <SummaryCard label="Total expenses (kul akhrajaat)" value={rs(totalExpenses)} note={`Farm ${rs(summary!.farm_expenses)} + ghar ${rs(summary!.home_expenses)}`} tone="border-l-udhaar" />
          <SummaryCard label={summary!.profit < 0 ? "Net loss (nuqsan)" : "Net profit (munafa)"} value={rs(Math.abs(summary!.profit))} note="Financial Report ka farm P&L" tone="border-l-haldi" />
        </dl>

        <div className="grid gap-3 rounded-xl border border-berseem/40 bg-berseem-soft p-3 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:items-center">
          <div><span className="block text-xs font-semibold text-muted">Cash sale (naqad)</span><strong className="text-lg">Local milk customer</strong></div>
          <span className="hidden h-10 border-l border-berseem/40 sm:block" aria-hidden="true" />
          <div><span className="block text-xs font-semibold text-muted">Milk sale (doodh)</span><strong className="text-lg">{litres(milk!.totals.cash_litres)}</strong></div>
          <span className="hidden h-10 border-l border-berseem/40 sm:block" aria-hidden="true" />
          <div><span className="block text-xs font-semibold text-muted">Sale amount</span><strong className="text-lg">{rs(milk!.totals.cash_sale_amount)}</strong></div>
        </div>

        <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,2.15fr)_minmax(18rem,1fr)]">
          <div className="min-w-0 space-y-3">
            <Panel title="Customer khata aur doodh sales (khata aur doodh ki farokht)" className="min-w-0">
              <div className="max-h-[34rem] overflow-auto rounded-lg border border-line">
                <table className="w-full min-w-[900px] text-sm">
                  <thead className="sticky top-0 z-10 bg-berseem-soft"><tr>{["Naam", "Doodh L", "Rate", "Raqam", "Sabqa", "Total", "Ada", "Baqaya"].map((label, index) => <th key={label} className={`border-b border-line px-2 py-2 ${index ? "text-right" : "text-left"}`}>{label}</th>)}</tr></thead>
                  <tbody>{khataCustomers.map((row) => <tr key={row.customer_id} className="odd:bg-white even:bg-ground/60">
                    <td className="border-b border-line px-2 py-2"><Link className="font-semibold text-berseem-deep underline" href={`/reports/customer/?id=${encodeURIComponent(row.customer_id!)}&from=${from}&to=${to}`}>{row.name}</Link></td>
                    <td className="border-b border-line px-2 py-2 text-right">{litres(row.litres)}</td><td className="border-b border-line px-2 py-2 text-right" title="Average rate source nahin mila">—</td>
                    <td className="border-b border-line px-2 py-2 text-right">{rs(row.charges)}</td><td className="border-b border-line px-2 py-2 text-right">{rs(row.opening_balance + row.opening_added)}</td>
                    <td className="border-b border-line px-2 py-2 text-right">{rs(row.total_payable)}</td><td className="border-b border-line px-2 py-2 text-right">{rs(row.payments)}</td><td className="border-b border-line px-2 py-2 text-right font-semibold">{rs(row.closing_balance)}</td>
                  </tr>)}</tbody>
                  {customerTotals && <tfoot className="bg-berseem-soft font-bold"><tr><td className="px-2 py-2">Kul (کل)</td><td className="px-2 py-2 text-right">{litres(customerTotals.litres)}</td><td className="px-2 py-2 text-right">—</td><td className="px-2 py-2 text-right">{rs(customerTotals.charges)}</td><td className="px-2 py-2 text-right">{rs(customerTotals.opening_balance + customerTotals.opening_added)}</td><td className="px-2 py-2 text-right">{rs(customerTotals.total_payable)}</td><td className="px-2 py-2 text-right">{rs(customerTotals.payments)}</td><td className="px-2 py-2 text-right">{rs(customerTotals.closing_balance)}</td></tr></tfoot>}
                </table>
              </div>
              {!khataCustomers.length && <p className="mt-3 text-sm text-muted">Is muddat mein customer Khata ka record nahi mila.</p>}
              <p className="mt-2 text-xs text-muted">Rate database se available nahi; andaza nahi lagaya. Kul sales, local cash sale se alag total mein dikhayi gayi hain.</p>
              <Link href={`/reports/khata/?from=${from}&to=${to}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-berseem underline">Khata Report kholein →</Link>
            </Panel>

            <Panel title="Non-sale milk (ghair farokht doodh)">
              <div className="overflow-auto rounded-lg border border-line"><table className="w-full min-w-[620px] text-sm">
                <thead className="bg-berseem-soft"><tr>{["Naam / qism", "Tareekh", "Doodh (L)", "Remarks"].map((label, index) => <th key={label} className={`border-b border-line px-2 py-2 ${index > 1 ? "text-right" : "text-left"}`}>{label}</th>)}</tr></thead>
                <tbody>{milkDetails.map((row, index) => <tr key={`${row.date}-${row.kind}-${row.recipient}-${index}`} className="odd:bg-white even:bg-ground/60">
                  <td className="border-b border-line px-2 py-2">{row.recipient || row.category} <span className="block text-xs text-muted">{row.kind}{row.recipient ? ` · ${row.category}` : ""}</span></td><td className="border-b border-line px-2 py-2">{formatDay(row.date)}</td><td className="border-b border-line px-2 py-2 text-right">{litres(row.litres)}</td><td className="border-b border-line px-2 py-2 text-right">{row.note || "—"}</td>
                </tr>)}</tbody>
                <tfoot className="bg-berseem-soft font-bold"><tr><td className="px-2 py-2" colSpan={2}>Kul non-sale milk</td><td className="px-2 py-2 text-right">{litres(milk!.totals.free_litres + milk!.totals.farm_use_litres + milk!.totals.wasted_litres)}</td><td /></tr></tfoot>
              </table></div>
              {!milkDetails.length && <p className="mt-3 text-sm text-muted">Is muddat ka free, farm use ya waste detail record nahi mila.</p>}
              <p className="mt-2 text-xs text-muted">Non-sale doodh ko sales ya income mein shamil nahi kiya.</p>
            </Panel>
          </div>

          <aside className="min-w-0 space-y-3">
            <Panel title="Non-sale milk ka khulasa">
              <ul className="space-y-2 text-sm">
                {[["Free / khairat", milk!.totals.free_litres], ["Farm / ghar istemal", milk!.totals.farm_use_litres], ["Waste / zaya", milk!.totals.wasted_litres]].map(([label, quantity]) => <li key={String(label)} className="flex justify-between gap-3"><span>{label}</span><strong>{litres(Number(quantity))}</strong></li>)}
              </ul>
              <div className="mt-3 rounded-lg bg-berseem px-3 py-2 font-bold text-white"><div className="flex justify-between gap-2"><span>Sold + non-sale</span><span>{litres(milk!.totals.khata_litres + milk!.totals.cash_litres + milk!.totals.free_litres + milk!.totals.farm_use_litres + milk!.totals.wasted_litres)}</span></div><p className="mt-1 text-xs font-medium">Closing stock alag: {litres(milk!.totals.closing_litres)}</p></div>
              <Link href={`/reports/milk/?from=${from}&to=${to}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-berseem underline">Milk Report kholein →</Link>
            </Panel>

            <Panel title="Kharcha (akhrajaat)">
              <ul className="space-y-2 text-sm">{rankedExpenses.map((row) => <li key={`${row.category}-${row.is_farm_cost}`} className="flex items-start justify-between gap-3"><span className="min-w-0">{row.category}<small className="block text-muted">{row.is_farm_cost ? "Farm" : "Ghar / zaati"} · {row.entries} entries</small></span><strong className="shrink-0">{rs(row.amount)}</strong></li>)}</ul>
              {!rankedExpenses.length && <p className="text-sm text-muted">Is muddat mein expense record nahi mila.</p>}
              <div className="mt-3 rounded-lg bg-berseem px-3 py-2 font-bold text-white"><div className="flex justify-between gap-2"><span>Kul kharchay</span><span>{rs(totalExpenses)}</span></div><p className="mt-1 text-xs font-medium">Farm {rs(summary!.farm_expenses)} · ghar {rs(summary!.home_expenses)}</p></div>
              <Link href={`/reports/kharcha/?from=${from}&to=${to}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-berseem underline">Kharcha Report kholein →</Link>
            </Panel>

            <Panel title="Cash flow (naqad ki aamad o raft)">
              <ul className="space-y-2 text-sm">{financial!.accounts.map((row) => <li key={row.account_id} className="border-b border-line pb-2 last:border-0"><div className="flex justify-between gap-2 font-semibold"><span>{row.account_name}</span><span>{rs(row.closing_balance)}</span></div><div className="mt-1 flex justify-between gap-2 text-xs text-muted"><span>Wasool + {rs(row.money_received + row.transfers_in)}</span><span>Ada − {rs(row.money_paid + row.transfers_out)}</span></div></li>)}</ul>
              {!financial!.accounts.length && <p className="text-sm text-muted">Is muddat mein cash ya bank movement nahi mila.</p>}
              <div className="mt-3 rounded-lg bg-berseem px-3 py-2 font-bold text-white"><div className="flex justify-between gap-2"><span>Cash baqaya (cash + bank)</span><span>{cashBankClosing === null ? "—" : rs(cashBankClosing)}</span></div></div>
              <p className="mt-2 text-xs text-muted">Zaati account cash/bank balance mein shamil nahi. Transfer profit ya expense nahi.</p>
              <Link href={`/reports/accounts/?from=${from}&to=${to}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-berseem underline">Accounts Report kholein →</Link>
            </Panel>
          </aside>
        </div>

        <Panel title="Farm munafa / nuqsan">
          <p className="mb-3 text-sm text-muted">Yeh Financial Report ka saved database result hai. Cash sale receipts aur customer billing ko dobara income mein add nahi kiya; owner transfer operating income ya expense nahi.</p>
          <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[["Milk / company billed", rs(summary!.milk_income)], ["Doosri aamdani", rs(summary!.other_income)], ["Farm kharcha", `− ${rs(summary!.farm_expenses)}`], ["Net munafa / nuqsan", rs(summary!.profit)]].map(([label, value]) => <div key={label} className="rounded-xl bg-ground p-3"><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 font-bold">{value}</dd></div>)}
          </dl>
          <p className="mt-3 text-sm">Home / personal expenses: {rs(summary!.home_expenses)} · Customer collections: {rs(summary!.cash_collected)}.</p>
          <Link href={`/reports/financial/?from=${from}&to=${to}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-berseem underline">Financial Report kholein →</Link>
        </Panel>

        <Panel title="Doodh ka stock milan">
          <p className="mb-3 text-sm text-muted">Shuru ka stock + paidawar = destinations + closing stock. Missing data ko income ya munafa nahi maana gaya.</p>
          <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[["Shuru ka stock", litres(milk!.totals.opening_litres)], ["Paidawar", litres(milk!.totals.produced_litres)], ["Destinations", litres(milk!.totals.allocated_litres)], ["Aakhir ka stock", litres(milk!.totals.closing_litres)], ["Milan ka farq", litres(milkVariance)]].map(([label, value]) => <div key={label} className="rounded-xl bg-ground p-3"><dt className="text-sm text-muted">{label}</dt><dd className="font-bold">{value}</dd></div>)}
          </dl>
          {milkVariance !== 0 && <p role="alert" className="mt-3 rounded-xl border border-udhaar/40 bg-udhaar/5 p-3 text-sm text-udhaar">Milk balance mein {litres(milkVariance)} ka farq hai. Yeh missing entry ya correction ho sakti hai; ise misconduct na samjhein. <Link className="font-semibold underline" href={`/reports/milk/?from=${from}&to=${to}`}>Milk Report mein records dekhein</Link>.</p>}
          {milkVariance === 0 && <p role="status" className="mt-3 text-sm text-berseem-deep">Chuni hui muddat ka doodh balance mil raha hai.</p>}
          {dailyWarnings.length > 0 && <p className="mt-2 text-sm text-muted">{dailyWarnings.length} roz ka variance report mein maujood hai; tafseel Milk Report mein dekhein.</p>}
        </Panel>

        {analytics && <details className="rounded-2xl border border-line bg-paper p-4 sm:p-5">
          <summary className="min-h-11 cursor-pointer font-display text-lg font-bold">Farm Analytics: trend aur rankings</summary>
          <p className="mt-2 text-sm text-muted">{analytics.trendBucket === "month" ? "Maahwar" : "Rozana"} comparison, saved production aur financial database totals par mabni hai.</p>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <section><h3 className="font-semibold">{analytics.trendBucket === "month" ? "Maahwar trend" : "Rozana trend"}</h3>
              {analytics.trends.length ? <ul className="mt-2 space-y-2">{analytics.trends.map((row) => <li key={row.bucket_start} className="rounded-xl bg-ground p-3 text-sm"><strong>{analytics.trendBucket === "month" ? formatMonth(row.bucket_start) : formatDay(row.bucket_start)}</strong><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1"><span>Milk {litres(row.produced_litres)}</span><span>Sold {litres(row.sold_litres)}</span><span>Income {rs(row.total_income)}</span><span>Farm expense {rs(row.farm_expenses)}</span><span>Net {rs(row.net_profit)}</span></div></li>)}</ul> : <p className="mt-2 text-sm text-muted">Trend data nahi mila.</p>}
            </section>
            <div className="grid gap-4 sm:grid-cols-2">
              <section><h3 className="font-semibold">Top billed customers</h3>{analytics.topCustomers.length ? <ol className="mt-2 space-y-2 text-sm">{analytics.topCustomers.map((row) => <li key={row.customer_id} className="flex justify-between gap-2"><Link className="truncate text-berseem underline" href={`/reports/customer/?id=${encodeURIComponent(row.customer_id)}&from=${from}&to=${to}`}>{row.name}</Link><strong>{rs(row.charges)}</strong></li>)}</ol> : <p className="mt-2 text-sm text-muted">Customer billing nahi mili.</p>}</section>
              <section><h3 className="font-semibold">Top recorded animals</h3>{analytics.topAnimals.length ? <ol className="mt-2 space-y-2 text-sm">{analytics.topAnimals.map((row) => <li key={row.animal_id ?? row.tag} className="flex justify-between gap-2"><span className="truncate">{row.tag}{row.name ? ` · ${row.name}` : ""}</span><strong>{litres(row.total_litres)}</strong></li>)}</ol> : <p className="mt-2 text-sm text-muted">Animal-wise shifts nahi mile.</p>}{analytics.averageRecordedAnimalDayLitres !== null && <p className="mt-2 text-xs text-muted">Recorded animal-day average: {litres(analytics.averageRecordedAnimalDayLitres)} · {analytics.recordedAnimalDays} days</p>}</section>
            </div>
          </div>
          <p className="mt-4 text-sm text-muted">Cost aur profit per litre abhi available nahi: feed use ki cost auditable tareeqay se milk production se linked nahi. Total-only shifts ko animals ke naam nahi lagaya.</p>
        </details>}

        <Panel title="Owner deposits aur withdrawals">
          <div className="grid gap-2 sm:grid-cols-3"><div><span className="block text-sm text-muted">Deposits</span><strong>{rs(data.ownerTransfers.total_deposits)}</strong></div><div><span className="block text-sm text-muted">Withdrawals</span><strong>{rs(data.ownerTransfers.total_withdrawals)}</strong></div><div><span className="block text-sm text-muted">Net movement</span><strong>{rs(data.ownerTransfers.net_amount)}</strong></div></div>
          <Link href={`/reports/accounts/?from=${from}&to=${to}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-berseem underline">Accounts Report mein tafseel →</Link>
        </Panel>

        {status && <p role={status.startsWith("Report file nahi") ? "alert" : "status"} className="no-print text-sm text-berseem-deep">{status}</p>}
        {!hasSavedActivity && <Panel title="Is muddat mein koi record nahi"><p className="text-sm text-muted">Chuni hui muddat mein saved doodh, Khata, kharcha, income ya owner movement ka record nahi mila. Khali report export ki ja sakti hai.</p></Panel>}
      </>}
    </Body>
  </>;
}
