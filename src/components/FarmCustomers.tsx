"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { friendlyError } from "@/lib/errors";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { UI_TEXT } from "@/lib/text";
import { noonEnabledOn } from "@/lib/milk-shifts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  amount, createCustomer, customerMonthReport, customerRate, finalizeCustomerKhata, getCustomerClosureHistory, insertRow, money, recordCustomerBalanceAdjustment, recordCustomerPayment,
  reopenCustomerKhata, saveCustomerRate, updateCustomerProfile,
  shortDate, useFarmData, compareCustomers, type Customer, type FarmData,
} from "@/lib/farm-data";
import {
  parseCompanyBill, parseCustomerBalanceAdjustment, parseCustomerPayment, parseCustomerProfile, parseCustomerRate, parseCustomerSettlement, parseNewCustomer,
  type CustomerKind,
} from "@/lib/customer-forms";
import {
  buildCustomerStatementPdf, buildPaymentReceiptPdf, documentFilename, receiptMessage,
  prepareCustomerPdf, shareCustomerPdf, statementLines, statementMessage,
} from "@/lib/customer-documents";
import { whatsappChatUrl, whatsappNumber } from "@/lib/phone";
import { buildPdf, downloadBlob } from "@/lib/export-data";
import { addDays, formatMonth } from "@/lib/dates";
import { isReportDateRange, loadCustomerPeriodLedger, loadCustomerPeriodLedgerSummary } from "@/lib/reporting";
import { correctPayment, getCustomerPaymentAudit, recordDiscount, voidPayment } from "@/lib/galla";
import { parseDiscount, parsePaymentCorrection, parseVoidReason } from "@/lib/galla-forms";
import { Body, PageHeader, Panel } from "./ui";
import { FarmLoading } from "./FarmDashboard";
import { PlusIcon } from "./icons";
import { DateFormatHint } from "./DateFormatHint";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { SaveErrorDialog } from "./SaveErrorDialog";

const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";
const freeReasons = {
  owner: "Ghar / malik", staff: "Mulazim", charity: "Khairat", calves: "Bachhre", other: "Dusri wajah",
} as const;
type Save = (action: () => Promise<void>, message: string) => Promise<boolean>;
type PdfAction = "download" | "share";

function CustomerDetail({ data, customer, save, busy, success, initialFrom, initialTo }: {
  data: FarmData; customer: Customer; save: Save; busy: boolean; success: string;
  initialFrom?: string; initialTo?: string;
}) {
  const c = customer;
  const [month, setMonth] = useState(data.today.slice(0, 7));
  const safeInitialRange = initialFrom && initialTo && isReportDateRange(initialFrom, initialTo, data.today);
  const [periodFrom, setPeriodFrom] = useState(safeInitialRange ? initialFrom! : `${data.today.slice(0, 7)}-01`);
  const [periodTo, setPeriodTo] = useState(safeInitialRange ? initialTo! : data.today);
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= data.today.slice(0, 7);
  const validPeriod = isReportDateRange(periodFrom, periodTo, data.today);
  const [editing, setEditing] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfStatus, setPdfStatus] = useState("");
  const [pdfTarget, setPdfTarget] = useState("");
  const pdfBusyRef = useRef(false);
  const pendingShare = useRef<{ key: string; bytes: Uint8Array<ArrayBuffer> } | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [voidPaymentId, setVoidPaymentId] = useState<string | null>(null);
  const [adjustingBalance, setAdjustingBalance] = useState(false);
  const [periodLedgerSyncWarning, setPeriodLedgerSyncWarning] = useState("");
  const [closePending, setClosePending] = useState(false);
  const [pendingSettlement, setPendingSettlement] = useState<ReturnType<typeof parseCustomerSettlement> | null>(null);
  const [settlementAction, setSettlementAction] = useState<"payment" | "discount">("payment");
  const paymentPending = useRef<{ id: string; signature: string } | null>(null);
  const balanceAdjustmentPending = useRef<{ id: string; signature: string } | null>(null);
  const queryClient = useQueryClient();
  const discountPending = useRef<{ id: string; signature: string } | null>(null);
  useEffect(() => { void prepareCustomerPdf().catch(() => {}); }, []);
  const reportQuery = useQuery({
    queryKey: ["customer-report", c.id, month],
    queryFn: () => customerMonthReport(c.id, month),
    enabled: validMonth,
  });
  const periodLedgerQuery = useQuery({
    queryKey: ["customer-period-ledger", c.id, periodFrom, periodTo],
    queryFn: () => loadCustomerPeriodLedger(c.id, periodFrom, periodTo),
    enabled: validPeriod,
  });
  const periodSummaryQuery = useQuery({
    queryKey: ["customer-period-ledger-summary", c.id, periodFrom, periodTo],
    queryFn: () => loadCustomerPeriodLedgerSummary(c.id, periodFrom, periodTo),
    enabled: validPeriod,
  });
  const auditQuery = useQuery({ queryKey: ["payment-audit", c.id], queryFn: () => getCustomerPaymentAudit(c.id) });
  const closureQuery = useQuery({ queryKey: ["customer-closures", c.id], queryFn: () => getCustomerClosureHistory(c.id) });
  const balance = amount(data.balances.find((x) => x.customer_id === c.id)?.balance);
  const report = reportQuery.data;
  useEffect(() => { pendingShare.current = null; }, [data, month, report]);
  const rate = customerRate(data, c.id);
  const ledger = statementLines(data, c.id, month);
  const noonLitres = ledger.filter((line) => line.detail === "Dopehr doodh").reduce((sum, line) => sum + (line.litres ?? 0), 0);
  const phone = whatsappNumber(c.phone);
  const wa = report ? whatsappChatUrl(c.phone, statementMessage(data.settings, c, month, report, noonLitres)) : null;
  const activeAccounts = data.accounts.filter((account) => account.active);
  const choosePeriod = (preset: "day" | "week" | "month" | "year" | "all") => {
    const today = data.today;
    if (preset === "day") { setPeriodFrom(today); setPeriodTo(today); }
    if (preset === "week") { setPeriodFrom(addDays(today, -6)); setPeriodTo(today); }
    if (preset === "month") { setPeriodFrom(`${today.slice(0, 7)}-01`); setPeriodTo(today); }
    if (preset === "year") { setPeriodFrom(`${today.slice(0, 4)}-01-01`); setPeriodTo(today); }
    if (preset === "all") { setPeriodFrom(c.opening_date); setPeriodTo(today); }
  };
  const onProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void save(() => updateCustomerProfile(c.id, parseCustomerProfile(values, c.kind)), "Customer ki maloomat save ho gayi.")
      .then((saved) => { if (saved) setEditing(false); });
  };
  const closeKhata = () => {
    if (!pendingSettlement) return;
    void save(() => finalizeCustomerKhata({ customerId: c.id, ...pendingSettlement }),
      pendingSettlement.action === "refund" ? "Advance wapas kar ke Khata band ho gaya." : "Aakhri hisaab record ho gaya aur Khata band ho gaya.")
      .then((saved) => { if (saved) { setClosePending(false); setPendingSettlement(null); void closureQuery.refetch(); } });
  };
  const reopenKhata = () => {
    void save(() => reopenCustomerKhata(c.id), "Khata dobara Chalu ho gaya. Ab aakhri settlement bhi zarurat par durust ho sakta hai.")
      .then((saved) => { if (saved) void closureQuery.refetch(); });
  };
  const onCloseKhata = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try { setPendingSettlement(parseCustomerSettlement(new FormData(event.currentTarget), data.today, c.opening_date, balance)); setClosePending(true); }
    catch (issue) { void save(async () => { throw issue; }, ""); }
  };
  const onPayment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void save(async () => {
      const input = parseCustomerPayment(values, data.today, c.opening_date);
      const signature = JSON.stringify(input);
      if (paymentPending.current?.signature !== signature) paymentPending.current = { id: crypto.randomUUID(), signature };
      await recordCustomerPayment(c.id, input, paymentPending.current.id);
      paymentPending.current = null; form.reset();
    }, "Wusooli save ho gayi. Neeche register se receipt share karein.");
  };
  const onBalanceAdjustment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setPeriodLedgerSyncWarning("");
    void save(async () => {
      const input = parseCustomerBalanceAdjustment(new FormData(form), data.today, c.opening_date);
      const signature = JSON.stringify(input);
      if (balanceAdjustmentPending.current?.signature !== signature) {
        balanceAdjustmentPending.current = { id: crypto.randomUUID(), signature };
      }
      const adjustmentId = balanceAdjustmentPending.current.id;
      await recordCustomerBalanceAdjustment(c.id, input, balanceAdjustmentPending.current.id);
      const ledgerKey = ["customer-period-ledger", c.id, periodFrom, periodTo] as const;
      let refreshedLedger: Awaited<ReturnType<typeof loadCustomerPeriodLedger>> | null = null;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        try {
          const rows = await loadCustomerPeriodLedger(c.id, periodFrom, periodTo);
          if (rows.some((row) => row.reference_id === adjustmentId)) {
            refreshedLedger = rows;
            break;
          }
        } catch {
          // Keep the saved adjustment intact; a later read may succeed if the reporting replica is catching up.
        }
        if (attempt < 5) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
      if (refreshedLedger) {
        queryClient.setQueryData(ledgerKey, refreshedLedger);
        let summaryRefreshed = true;
        try {
          const summary = await loadCustomerPeriodLedgerSummary(c.id, periodFrom, periodTo);
          queryClient.setQueryData(["customer-period-ledger-summary", c.id, periodFrom, periodTo], summary);
        } catch {
          await periodSummaryQuery.refetch();
          summaryRefreshed = false;
        }
        setPeriodLedgerSyncWarning(summaryRefreshed ? "" : "Purana Khata save ho gaya. Summary abhi sync ho rahi hai; zarurat par dobara load karein.");
      } else {
        setPeriodLedgerSyncWarning("Purana Khata save ho gaya, lekin record abhi sync ho raha hai. Thori dair baad dobara load karein.");
      }
      balanceAdjustmentPending.current = null;
      form.reset();
    }, "Purana Khata save ho gaya. Galla ya aamdani mein nayi raqam shamil nahi hui.")
      .then((saved) => { if (saved) setAdjustingBalance(false); });
  };
  const onDiscount = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void save(async () => {
      const input = parseDiscount(new FormData(form), data.today, c.opening_date);
      const signature = JSON.stringify(input);
      if (discountPending.current?.signature !== signature) discountPending.current = { id: crypto.randomUUID(), signature };
      await recordDiscount(discountPending.current.id, c.id, input);
      discountPending.current = null; form.reset();
    }, "Riayat save ho gayi. Customer ka baqaya kam hua; galla mein paisa nahi aaya.");
  };
  const onCorrection = (event: FormEvent<HTMLFormElement>, paymentId: string) => {
    event.preventDefault();
    const payment = data.payments.find((item) => item.id === paymentId && item.customer_id === c.id);
    if (!payment) return;
    const values = new FormData(event.currentTarget);
    void save(() => correctPayment(payment.id, payment.revision,
      parsePaymentCorrection(values, data.today, payment.kind, data.accounts, c.opening_date)),
    "Entry durust ho gayi. Purani raqam audit mein mehfooz hai.").then((saved) => { if (saved) setEditingPaymentId(null); });
  };
  const onVoid = (event: FormEvent<HTMLFormElement>, paymentId: string) => {
    event.preventDefault();
    const payment = data.payments.find((item) => item.id === paymentId && item.customer_id === c.id);
    if (!payment) return;
    let reason: string;
    try { reason = parseVoidReason(new FormData(event.currentTarget)); }
    catch (issue) { void save(async () => { throw issue; }, ""); return; }
    if (!window.confirm(`${payment.kind === "discount" ? "Riayat" : "Wusooli"} ${money(payment.amount)} radd karein? Customer ka baqaya badlega.`)) return;
    void save(() => voidPayment(payment.id, payment.revision, reason), "Entry radd ho gayi. Wajah audit mein mehfooz hai.")
      .then((saved) => { if (saved) setVoidPaymentId(null); });
  };
  const onRate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void save(() => {
      const input = parseCustomerRate(values, data.today, c.opening_date);
      return saveCustomerRate(c.id, input.rate, input.date);
    }, "Naya rate save ho gaya.");
  };
  const onCompanyBill = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void save(async () => {
      const input = parseCompanyBill(values, data.today, c.opening_date);
      await insertRow("company_bills", {
        customer_id: c.id, from_date: input.from, to_date: input.to,
        litres: input.litres, amount: input.amount,
      });
      form.reset();
    }, "Company bill save ho gaya.");
  };

  const document = async (kind: "bill" | "receipt", paymentId: string | null, action: PdfAction) => {
    if (pdfBusyRef.current) return;
    pdfBusyRef.current = true;
    const key = kind === "bill" ? `bill:${month}` : `receipt:${paymentId}`;
    setPdfTarget(key);
    setPdfBusy(true); setPdfStatus("PDF tayyar ho raha hai…");
    try {
      const payment = data.payments.find((item) => item.id === paymentId && item.customer_id === c.id);
      if (kind === "bill" && !report) throw new RangeError("Is maheene ka bill abhi load nahi hua.");
      if (kind === "receipt" && (!payment || payment.kind !== "payment")) throw new RangeError("Wusooli ka record nahi mila.");
      const cached = pendingShare.current?.key === key ? pendingShare.current : null;
      const bytes = cached?.bytes ?? (kind === "bill"
        ? await buildCustomerStatementPdf({ farm: data.settings, customer: c, month, report: report!, lines: ledger })
        : await buildPaymentReceiptPdf({ farm: data.settings, customer: c, payment: payment! }));
      const filename = documentFilename(c, kind, kind === "bill" ? month : payment!.id);
      if (action === "share") {
        const message = kind === "bill" ? statementMessage(data.settings, c, month, report!, noonLitres) : receiptMessage(data.settings, c, payment!);
        const outcome = await shareCustomerPdf(filename, bytes, `${data.settings.farm_name} - ${c.name}`, message);
        if (outcome === "retry" && !cached) {
          pendingShare.current = { key, bytes };
          setPdfStatus("Share sheet nahi khuli. Isi Share button ko dobara dabayein; PDF tayyar hai.");
        } else if (outcome === "retry") {
          pendingShare.current = null;
          const previewed = downloadBlob(filename, new Blob([bytes], { type: "application/pdf" }));
          setPdfStatus(previewed ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : "Is browser mein file share nahi hui. PDF download ho gaya; WhatsApp mein attach karein.");
        } else {
          pendingShare.current = null;
          setPdfStatus(outcome === "previewed" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : outcome === "downloaded" ? "File share available nahi. PDF download ho gaya; WhatsApp mein attach karein." : outcome === "shared" ? "Share sheet band hui. WhatsApp mein file aur recipient check karein." : "Share cancel ho gaya.");
        }
      } else {
        pendingShare.current = null;
        const previewed = downloadBlob(filename, new Blob([bytes], { type: "application/pdf" }));
        setPdfStatus(previewed ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : "PDF download ho gaya.");
      }
    } catch (issue) { setPdfStatus(`PDF nahi bana: ${friendlyError(issue)}`); }
    finally { pdfBusyRef.current = false; setPdfBusy(false); }
  };
  const exportPeriodLedger = async (action: "download" | "share") => {
    if (pdfBusyRef.current || !periodLedgerQuery.data) return;
    pdfBusyRef.current = true; setPdfTarget("period"); setPdfBusy(true); setPdfStatus("PDF tayyar ho raha hai…");
    try {
      const rows = periodLedgerQuery.data.map((line) => ({
        entry_date: line.entry_date, detail: line.detail, litres: line.litres == null ? "" : line.litres,
        charge: line.charge ? money(line.charge) : "", payment: line.payment ? money(line.payment) : "",
        discount: line.discount ? money(line.discount) : "", refund: line.refund ? money(line.refund) : "", balance_adjustment: line.balance_adjustment ? money(line.balance_adjustment) : "",
        running_balance: money(line.running_balance),
      }));
      const bytes = await buildPdf(`${c.name} ka khata — ${periodFrom} se ${periodTo}`, ["entry_date", "detail", "litres", "charge", "payment", "discount", "refund", "balance_adjustment", "running_balance"], rows, data.settings.farm_name);
      const filename = `khata-${c.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "customer"}-${periodFrom}-to-${periodTo}.pdf`;
      if (action === "download") {
        const previewed = downloadBlob(filename, new Blob([bytes], { type: "application/pdf" }));
        setPdfStatus(previewed ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : "Khata ki PDF download ho gayi.");
      } else {
        const outcome = await shareCustomerPdf(filename, bytes, `${data.settings.farm_name} — ${c.name} ka khata`, `${periodFrom} se ${periodTo} ka khata.`);
        setPdfStatus(outcome === "shared" ? "Share sheet khul gayi. File aur recipient check karke Send karein." : outcome === "cancelled" ? "Share cancel ho gaya." : outcome === "previewed" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : "Is browser mein file share available nahi; PDF download ho gayi.");
      }
    } catch (issue) { setPdfStatus(`PDF nahi bana: ${friendlyError(issue)}`); }
    finally { pdfBusyRef.current = false; setPdfBusy(false); }
  };

  return <>
    <PageHeader title={c.name} sub={`${c.active ? UI_TEXT.active : "Band"} · ${c.kind === "free" ? `Muft: ${freeReasons[c.free_reason ?? "other"]} · ` : ""}${c.phone || "Phone darj nahi"} · Subah ${amount(c.default_morning)} L · Dopehr ${amount(c.default_noon)} L · Shaam ${amount(c.default_evening)} L${rate ? ` · ${money(rate)}/L` : ""}`} back="/khata/" />
    <Body className="grid gap-4 lg:grid-cols-2">
      <section className={`rounded-2xl p-5 text-white ${balance > 0 ? "bg-udhaar" : "bg-berseem"}`}>
        <p className="text-white/80">{balance > 0 ? "Baqi raqam" : balance < 0 ? "Customer ka advance" : "Hisaab saaf"}</p>
        <p className="font-display text-[44px] font-extrabold">{money(Math.abs(balance))}</p>
      </section>
      <Panel title="Customer ki maloomat">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing(!editing)} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem">{editing ? "Form band karein" : "Maloomat badlein"}</button>
          <Link href={`/history/?customer=${c.id}`} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 font-semibold">Purana record dekhein</Link>
          {c.active ? <a href="#aakhri-hisaab" className="inline-flex min-h-11 items-center rounded-xl border border-udhaar px-4 font-semibold text-udhaar">Khata band karein</a>
            : <button type="button" disabled={busy} onClick={reopenKhata} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem disabled:opacity-50">Khata dobara Chalu karein</button>}
        </div>
        {editing && <form onSubmit={onProfile} className="mt-3 grid gap-2">
          <label className="text-sm font-semibold">Naam<input name="name" required defaultValue={c.name} className={field} /></label>
          <label className="text-sm font-semibold">Phone<input name="phone" type="tel" defaultValue={c.phone ?? ""} placeholder="03xxxxxxxxx (optional)" className={field} /></label>
          <div className="grid gap-2 sm:grid-cols-2"><label className="text-sm font-semibold">Subah (L)<input name="morning" type="number" min="0" max="5000" step="0.01" defaultValue={c.default_morning || ""} placeholder="Khali = 0" className={field} /></label>{noonEnabledOn(data.today, data.milkShiftConfig) ? <label className="text-sm font-semibold">Dopehr (L)<input name="noon" type="number" min="0" max="5000" step="0.01" defaultValue={c.default_noon || ""} placeholder="Khali = 0" className={field} /></label> : <input type="hidden" name="noon" value={c.default_noon} />}<label className="text-sm font-semibold">Shaam (L)<input name="evening" type="number" min="0" max="5000" step="0.01" defaultValue={c.default_evening || ""} placeholder="Khali = 0" className={field} /></label></div>
          {c.kind === "free" && <label className="text-sm font-semibold">Muft doodh ki wajah<select name="freeReason" defaultValue={c.free_reason ?? "other"} required className={field}>{Object.entries(freeReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
          <input name="active" type="hidden" value={c.active ? "on" : ""} />
          <p className="text-xs text-muted">Qism aur pichla baqaya badalne se purana hisaab badal sakta hai; yahan sirf rozmarra maloomat badlein. Khata band karne ka alag button upar hai.</p>
          <button disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">Maloomat save karein</button>
        </form>}
      </Panel>
      {c.active && <div id="aakhri-hisaab" className="lg:col-span-2"><Panel title="Khata ka aakhri hisaab">
        <p className="mb-3 text-sm text-muted">Khata band karne se pehle poora baqaya isi entry mein record hoga. Purani doodh aur wusooli entries mehfooz rehti hain.</p>
        <form onSubmit={onCloseKhata} className="grid gap-3 sm:grid-cols-2">
          {balance > 0 && <label className="text-sm font-semibold">Aakhri tareeqa<select name="action" value={settlementAction} onChange={(event) => setSettlementAction(event.target.value as "payment" | "discount")} className={`${field} mt-1`}><option value="payment">Wusooli le kar band karein</option><option value="discount">Riayat likh kar band karein</option></select></label>}
          {balance < 0 && <p className="rounded-xl bg-ground p-3 text-sm sm:col-span-2">Customer ka {money(-balance)} advance hai. Khata band karne se pehle yeh raqam wapas record hogi.</p>}
          {balance === 0 && <p className="rounded-xl bg-ground p-3 text-sm sm:col-span-2">Hisaab saaf hai; sirf band karne ki wajah likhein.</p>}
          {(balance !== 0) && <p className="rounded-xl bg-ground p-3 text-sm font-semibold sm:col-span-2">Aakhri raqam: {money(Math.abs(balance))}</p>}
          {(balance < 0 || (balance > 0 && settlementAction === "payment")) && <><label className="text-sm font-semibold">Tareeqa<select name="method" aria-label="Aakhri tareeqa account" defaultValue="cash" className={`${field} mt-1`}><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="cheque">Cheque</option></select></label><label className="text-sm font-semibold">Account<select name="account" aria-label="Aakhri account" required defaultValue="" className={`${field} mt-1`}><option value="" disabled>Account chunein</option>{activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label></>}
          <label className="text-sm font-semibold">Band karne ki tareekh<input name="date" type="date" min={c.opening_date} max={data.today} defaultValue={data.today} required className={`${field} mt-1`} /></label>
          <label className="text-sm font-semibold">Wajah<input name="reason" required minLength={3} maxLength={500} placeholder="Misal: customer ka Khata mukammal ho gaya" className={`${field} mt-1`} /></label>
          <button disabled={busy || ((balance < 0 || (balance > 0 && settlementAction === "payment")) && !activeAccounts.length)} className="min-h-11 rounded-xl bg-udhaar px-4 font-bold text-white disabled:opacity-50 sm:col-span-2">Aakhri hisaab check karke Khata band karein</button>
        </form>
        {closureQuery.data?.length ? <ul className="mt-4 divide-y divide-line border-t border-line text-sm"><li className="py-2 font-semibold">Pichle band Khata records</li>{closureQuery.data.map((closure) => <li key={closure.id} className="py-2">{shortDate(closure.closed_date)} · {closure.settlement_kind === "payment" ? "Wusooli" : closure.settlement_kind === "discount" ? "Riayat" : closure.settlement_kind === "refund" ? "Advance wapas" : "Hisaab saaf"}{closure.amount ? ` · ${money(closure.amount)}` : ""} · {closure.reason}{closure.reopened_at ? " · dobara chalu" : ""}</li>)}</ul> : null}
      </Panel></div>}
      <Panel title="Maheene ka bill" className="lg:col-span-2">
        <label className="mb-3 block max-w-xs text-sm font-semibold">Maheena<input type="month" max={data.today.slice(0, 7)} value={month} onChange={(event) => { setMonth(event.target.value); setPdfStatus(""); }} className={`${field} mt-1 block`} /><DateFormatHint kind="month" /></label>
        {!validMonth && <p role="alert" className="text-udhaar">Aaj tak ka sahi maheena chunein.</p>}
        {validMonth && reportQuery.isPending && <p role="status" className="text-muted">Bill load ho raha hai…</p>}
        {reportQuery.isError && <p role="alert" className="text-udhaar">Bill nahi khula: {friendlyError(reportQuery.error)} <button type="button" onClick={() => void reportQuery.refetch()} className="underline">Dobara koshish</button></p>}
        {reportQuery.isSuccess && !report && <p className="text-muted">Is maheene ka hisaab nahi mila.</p>}
        {report && <dl className="divide-y divide-line">
          {[["Pichla baqaya", report.previous_balance], ["Doodh / parchi ki raqam", report.amount], ["Is maheene ka Purana Khata", report.balance_adjustment],
            ["Wusooli", report.paid], ["Riayat", report.discount], ["Advance wapas", report.refund], ["Maheene ke aakhir mein baqi", report.balance]]
            .map(([label, value]) => <div key={String(label)} className="flex justify-between gap-3 py-2"><dt>{label}</dt><dd className="font-bold">{money(amount(value as number))}</dd></div>)}
        </dl>}
        {report && <p className="mt-2 text-sm text-muted">Doodh delivery: {amount(report.litres)} L. Company parchi ki litres neeche register aur PDF mein hain.</p>}
        {report && <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={pdfBusy} onClick={() => void document("bill", null, "download")} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem disabled:opacity-50">Tafseeli PDF download</button>
          <button type="button" disabled={pdfBusy} onClick={() => void document("bill", null, "download")} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">View report</button>
          <button type="button" disabled={pdfBusy} onClick={() => void document("bill", null, "share")} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white disabled:opacity-50">Bill PDF share karein</button>
          {wa && <a href={wa} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 font-semibold">WhatsApp chat kholein</a>}
        </div>}
        {!phone && <p className="mt-2 text-sm text-muted">WhatsApp matn ke liye customer ka phone number likhein. PDF phir bhi download/share ho sakta hai.</p>}
        <p className="mt-2 text-xs text-muted">{phone ? "WhatsApp chat kholein se tayyar paigham WhatsApp mein khulega. PDF bhejne ke liye alag se Bill PDF share karein dabayein." : "WhatsApp chat kholne ke liye customer ka phone darj karein. PDF alag se download ya share kar sakte hain."}</p>
        {pdfTarget === `bill:${month}` && pdfStatus && <p role={pdfStatus.startsWith("PDF nahi") ? "alert" : "status"} className="mt-2 text-sm text-berseem-deep">{pdfStatus}</p>}
      </Panel>
      <Panel title="Khata ka apni tareekh wala record" className="lg:col-span-2"><p className="mb-3 text-sm text-muted">Is record mein opening balance, har entry ke baad baqi aur aakhir ka hisaab sirf saved records se banta hai.</p>
        <div className="mb-3 flex flex-wrap gap-2">{(["day", "week", "month", "year", "all"] as const).map((preset) => <button type="button" key={preset} onClick={() => choosePeriod(preset)} className="min-h-10 rounded-xl border border-line px-3 font-semibold">{preset === "day" ? "Aaj" : preset === "week" ? "Hafta" : preset === "month" ? "Maheena" : preset === "year" ? "Saal" : "Sab record"}</button>)}</div>
        <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Shuru ki tareekh<input aria-label="Khata shuru ki tareekh" type="date" value={periodFrom} max={periodTo || data.today} onChange={(event) => setPeriodFrom(event.target.value)} className={`${field} mt-1`} /></label><label className="text-sm font-semibold">Aakhir ki tareekh<input aria-label="Khata aakhir ki tareekh" type="date" value={periodTo} min={periodFrom} max={data.today} onChange={(event) => setPeriodTo(event.target.value)} className={`${field} mt-1`} /></label></div>
        {!validPeriod && <p role="alert" className="mt-2 text-sm text-udhaar">Aaj tak ki sahi shuru aur aakhir ki tareekh chunein.</p>}
        {periodLedgerQuery.isPending && <p role="status" className="mt-2 text-sm text-muted">Khata record load ho raha hai…</p>}
        {periodLedgerSyncWarning && <p role="status" className="mt-2 text-sm text-udhaar">{periodLedgerSyncWarning} <button type="button" onClick={() => void periodLedgerQuery.refetch()} className="underline">Dobara load karein</button></p>}
        {periodLedgerQuery.isError && <p role="alert" className="mt-2 text-sm text-udhaar">Khata record nahi khula: {friendlyError(periodLedgerQuery.error)} <button type="button" onClick={() => void periodLedgerQuery.refetch()} className="underline">Dobara koshish</button></p>}
        {periodSummaryQuery.data && <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">{[["Shuru ka baqaya", periodSummaryQuery.data.opening_balance], ["Doodh", `${amount(periodSummaryQuery.data.litres)} L`], ["Charges", periodSummaryQuery.data.charges], ["Wusooli", periodSummaryQuery.data.payments], ["Riayat", periodSummaryQuery.data.discounts], ["Advance wapas", periodSummaryQuery.data.refunds], ["Purana Khata", periodSummaryQuery.data.balance_adjustments], ["Aakhir ka baqaya", periodSummaryQuery.data.closing_balance]].map(([label, value]) => <div key={String(label)} className="rounded-xl bg-ground p-2"><dt className="text-muted">{label}</dt><dd className="font-bold">{typeof value === "number" ? money(value) : value}</dd></div>)}</dl>}
        {periodLedgerQuery.data && <><p className="mt-3 text-sm text-muted">{periodLedgerQuery.data.length} entries mili hain.</p><div className="mt-2 overflow-x-auto"><table className="w-full min-w-[1020px] text-sm"><thead><tr>{["Tareekh", "Tafseel", "Litre", "Charge", "Wusooli", "Riayat", "Advance wapas", "Purana Khata (+/-)", "Baqi"].map((label) => <th key={label} className="border-b border-line px-2 py-2 text-left last:text-right">{label}</th>)}</tr></thead><tbody>{periodLedgerQuery.data.map((line) => <tr key={line.reference_id}><td className="border-b border-line px-2 py-2">{shortDate(line.entry_date)}</td><td className="border-b border-line px-2 py-2">{c.name} · {line.detail}</td><td className="border-b border-line px-2 py-2">{line.litres ?? ""}</td><td className="border-b border-line px-2 py-2">{line.charge ? money(line.charge) : ""}</td><td className="border-b border-line px-2 py-2">{line.payment ? money(line.payment) : ""}</td><td className="border-b border-line px-2 py-2">{line.discount ? money(line.discount) : ""}</td><td className="border-b border-line px-2 py-2">{line.refund ? money(line.refund) : ""}</td><td className="border-b border-line px-2 py-2">{line.balance_adjustment ? money(line.balance_adjustment) : ""}</td><td className="border-b border-line px-2 py-2 text-right font-bold">{money(line.running_balance)}</td></tr>)}</tbody></table></div><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={pdfBusy} onClick={() => void exportPeriodLedger("download")} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem disabled:opacity-50">Khata PDF download</button><button type="button" disabled={pdfBusy} onClick={() => void exportPeriodLedger("download")} className="min-h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-50">View report</button><button type="button" disabled={pdfBusy} onClick={() => void exportPeriodLedger("share")} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white disabled:opacity-50">Khata PDF share karein</button><button type="button" onClick={() => window.print()} className="min-h-11 rounded-xl border border-line px-4 font-semibold">Print</button></div></>}
        {pdfTarget === "period" && pdfStatus && <p role={pdfStatus.startsWith("PDF nahi") ? "alert" : "status"} className="mt-2 text-sm text-berseem-deep">{pdfStatus}</p>}
      </Panel>
      {c.kind !== "free" && <Panel title="Wusooli likhein">
        <form onSubmit={onPayment} className="grid gap-2">
          <input name="amount" required type="number" min="0.01" step="0.01" placeholder="Raqam Rs" aria-label="Raqam" className={field} />
          <label className="text-sm text-muted">Wusooli ki tareekh<input name="date" type="date" min={c.opening_date} max={data.today} defaultValue={data.today} required className={field} /></label>
          <select name="method" aria-label="Method" className={field}><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="cheque">Cheque</option></select>
          <select name="account" required aria-label="Account" defaultValue="" className={field}><option value="" disabled>Raqam kis account mein aayi?</option>{activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <button disabled={busy || !activeAccounts.length} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">Wusooli save karein</button>
        </form>
        {!activeAccounts.length && <p className="mt-2 text-sm text-muted">Pehle Settings mein active account banayein.</p>}
      </Panel>}
      {c.kind !== "free" && <Panel title="Purana Khata darj karein">
        <p className="mb-3 text-sm text-muted">Pehle se mojood baqaya ya advance yahan likhein. Yeh aglay Khata hisaab mein hamesha shamil rahega, lekin Galla, nayi sale ya aamdani nahi badlega.</p>
        {!c.active ? <p className="text-sm text-muted">Band Khata mein nayi entry se pehle Khata dobara chalu karein.</p> : <>
          <button type="button" aria-expanded={adjustingBalance} onClick={() => setAdjustingBalance((open) => !open)} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem">{adjustingBalance ? "Form band karein" : "Purana baqaya ya advance add karein"}</button>
          {adjustingBalance && <form onSubmit={onBalanceAdjustment} className="mt-3 grid gap-2">
            <label className="text-sm font-semibold">Kis taraf ka purana hisaab?<select name="direction" defaultValue="due" className={field}>
              <option value="due">Customer se lena hai (baqaya)</option>
              <option value="advance">Customer ka advance dena hai</option>
            </select></label>
            <label className="text-sm font-semibold">Raqam (Rs)<input name="amount" type="number" min="0.01" max="9999999999.99" step="0.01" required placeholder="Misal: 2500" className={field} /></label>
            <label className="text-sm font-semibold">Purane hisaab ki tareekh<input name="date" type="date" min={c.opening_date} max={data.today} defaultValue={data.today} required className={field} /></label>
            <label className="text-sm font-semibold">Wajah / tafseel<input name="reason" required minLength={3} maxLength={500} placeholder="Misal: app se pehle ka baqaya" className={field} /></label>
            <button disabled={busy} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white disabled:opacity-50">Purana Khata save karein</button>
          </form>}
        </>}
      </Panel>}
      {c.kind !== "cash" && c.kind !== "free" && <Panel title="Riayat dein">
        <p className="mb-2 text-sm text-muted">Riayat customer ka baqaya kam karti hai; galla mein paisa nahi aata.</p>
        <form onSubmit={onDiscount} className="grid gap-2">
          <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Riayat Rs" aria-label="Riayat raqam" className={field} />
          <label className="text-sm text-muted">Riayat ki tareekh<input name="date" type="date" min={c.opening_date} max={data.today} defaultValue={data.today} required className={field} /></label>
          <input name="reason" required placeholder="Riayat ki wajah" aria-label="Riayat ki wajah" className={field} />
          <button disabled={busy} className="min-h-11 rounded-xl border border-berseem font-bold text-berseem disabled:opacity-50">Riayat save karein</button>
        </form>
      </Panel>}
      {c.kind !== "company" && c.kind !== "free" && <Panel title="Doodh ka rate">
        <p className="mb-2 text-sm text-muted">Rate ki tareekh chunein. Saved doodh entries ke darmiyan purana rate nahi badal sakte; agle din ka rate pehle se schedule kar sakte hain.</p>
        <form onSubmit={onRate} className="grid gap-2">
          <input key={`${c.id}-${rate}`} name="rate" type="number" min="0.01" step="0.01" defaultValue={rate || data.settings.default_milk_rate} required placeholder="Naya rate Rs/L" aria-label="Naya rate Rs/L" className={field} />
          <label className="text-sm text-muted">Rate ki tareekh<input name="date" type="date" min={c.opening_date} max={addDays(data.today, 365)} defaultValue={data.today} required className={field} /></label>
          <button disabled={busy} className="min-h-11 rounded-xl border border-berseem font-bold text-berseem">Rate save karein</button>
        </form>
        <div className="mt-3 border-t border-line pt-2 text-sm"><strong>Rate ki tareekhwar list</strong><ul>{data.rates.filter((item) => item.customer_id === c.id).sort((a, b) => b.effective_from.localeCompare(a.effective_from)).map((item) => <li key={item.id} className="flex justify-between gap-2 py-1"><span>{shortDate(item.effective_from)}{item.effective_from > data.today ? " · Aane wala" : ""}</span><span>{money(item.rate)}/L</span></li>)}</ul></div>
      </Panel>}
      {c.kind === "company" && <Panel title="Company bill">
        <form onSubmit={onCompanyBill} className="grid gap-2">
          <label className="text-sm">Shuru<input name="from" type="date" min={c.opening_date} max={data.today} required defaultValue={c.opening_date > `${data.today.slice(0, 7)}-01` ? c.opening_date : `${data.today.slice(0, 7)}-01`} className={field} /></label>
          <label className="text-sm">Khatam<input name="to" type="date" min={c.opening_date} max={data.today} required defaultValue={data.today} className={field} /></label>
          <input name="litres" type="number" min="0" step="0.01" required placeholder="Slip litres" aria-label="Slip litres" className={field} />
          <input name="amount" type="number" min="0" step="0.01" required placeholder="Bill Rs" aria-label="Bill Rs" className={field} />
          <button disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white">Bill save karein</button>
        </form>
      </Panel>}
      <Panel title={`${validMonth ? formatMonth(`${month}-01`) : "Maheene"} ka register`} className="lg:col-span-2"><ul className="divide-y divide-line">
        {[...ledger].reverse().map((entry) => {
          const paymentEntry = data.payments.find((item) => item.id === entry.id);
          const payment = paymentEntry?.kind === "payment" ? paymentEntry : null;
          const receiptWa = payment ? whatsappChatUrl(c.phone, receiptMessage(data.settings, c, payment)) : null;
          return <li key={entry.id} className="flex flex-wrap items-center gap-2 py-3 text-sm"><span className="text-muted">{shortDate(entry.date)}</span><span className="min-w-32 flex-1">{entry.detail}{entry.litres != null ? ` · ${entry.litres} L` : ""}</span><strong className={entry.credit ? "text-berseem" : ""}>{entry.credit ? `− ${money(entry.credit)}` : money(entry.charge)}</strong>
            {payment && <div className="flex w-full flex-wrap gap-2 sm:justify-end"><button type="button" disabled={pdfBusy} onClick={() => void document("receipt", payment.id, "download")} className="min-h-10 rounded-lg border border-line px-3 font-semibold disabled:opacity-50">Receipt PDF</button><button type="button" disabled={pdfBusy} onClick={() => void document("receipt", payment.id, "download")} className="min-h-10 rounded-lg border border-line px-3 font-semibold disabled:opacity-50">View report</button><button type="button" disabled={pdfBusy} onClick={() => void document("receipt", payment.id, "share")} className="min-h-10 rounded-lg border border-berseem px-3 font-semibold text-berseem disabled:opacity-50">Receipt share karein</button>{receiptWa && <a href={receiptWa} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 font-semibold">WhatsApp chat kholein</a>}</div>}
            {payment && pdfTarget === `receipt:${payment.id}` && pdfStatus && <p role={pdfStatus.startsWith("PDF nahi") ? "alert" : "status"} className="w-full text-sm text-berseem-deep">{pdfStatus}</p>}
            {paymentEntry?.delivery_id && <p className="w-full text-xs text-muted">Naqd sale: is entry ko doodh ki shift se durust karein.</p>}
            {paymentEntry && !paymentEntry.delivery_id && <div className="flex w-full gap-2 sm:justify-end"><button type="button" disabled={busy} onClick={() => { setEditingPaymentId(editingPaymentId === paymentEntry.id ? null : paymentEntry.id); setVoidPaymentId(null); }} className="min-h-10 rounded-lg border border-line px-3 font-semibold">Durust karein</button><button type="button" disabled={busy} onClick={() => { setVoidPaymentId(voidPaymentId === paymentEntry.id ? null : paymentEntry.id); setEditingPaymentId(null); }} className="min-h-10 rounded-lg border border-udhaar px-3 font-semibold text-udhaar">Radd karein</button></div>}
            {paymentEntry && editingPaymentId === paymentEntry.id && <form key={`${paymentEntry.id}-${paymentEntry.revision}`} onSubmit={(event) => onCorrection(event, paymentEntry.id)} className="grid w-full gap-2 rounded-xl bg-ground p-3 sm:grid-cols-2">
              <label className="text-sm">Tareekh<input name="date" type="date" min={c.opening_date} max={data.today} defaultValue={paymentEntry.payment_date} required className={field} /></label>
              <label className="text-sm">Raqam<input name="amount" type="number" min="0.01" step="0.01" defaultValue={paymentEntry.amount} required className={field} /></label>
              {paymentEntry.kind !== "discount" && <><label className="text-sm">Tareeqa<select name="method" defaultValue={paymentEntry.method ?? "cash"} className={field}><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="cheque">Cheque</option></select></label><label className="text-sm">Account<select name="account" defaultValue={paymentEntry.account_id ?? ""} required className={field}><option value="" disabled>Account chunein</option>{data.accounts.filter((item) => item.active || item.id === paymentEntry.account_id).map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? "" : " (band)"}</option>)}</select></label></>}
              <input name="reason" required placeholder="Correction ki wajah" aria-label="Correction ki wajah" className={`${field} sm:col-span-2`} />
              <button disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50 sm:col-span-2">Durust entry save karein</button>
            </form>}
            {paymentEntry && voidPaymentId === paymentEntry.id && <form onSubmit={(event) => onVoid(event, paymentEntry.id)} className="grid w-full gap-2 rounded-xl bg-ground p-3">
              <p>Entry radd hone se customer ka baqaya badlega. Purani entry audit mein rahegi.</p>
              <input name="reason" required placeholder="Radd karne ki wajah" aria-label="Radd karne ki wajah" className={field} />
              <button disabled={busy} className="min-h-11 rounded-xl bg-udhaar font-bold text-white disabled:opacity-50">Entry radd karein</button>
            </form>}
          </li>;
        })}
        {!ledger.length && <li className="py-3 text-muted">Abhi koi entry nahi.</li>}
      </ul></Panel>
      <Panel title="Aakhri 50 wusooli corrections" className="lg:col-span-2">
        {auditQuery.isPending && <p role="status" className="text-muted">History load ho rahi hai…</p>}
        {auditQuery.isError && <p role="alert" className="text-udhaar">History nahi khuli: {friendlyError(auditQuery.error)} <button type="button" onClick={() => void auditQuery.refetch()} className="underline">Dobara koshish</button></p>}
        {auditQuery.data && <ul className="divide-y divide-line">{auditQuery.data.map((item) => {
          const before = item.before_row && typeof item.before_row === "object" && !Array.isArray(item.before_row) ? item.before_row : {};
          const after = item.after_row && typeof item.after_row === "object" && !Array.isArray(item.after_row) ? item.after_row : {};
          const oldDate = typeof before.payment_date === "string" ? before.payment_date : "";
          const newDate = typeof after.payment_date === "string" ? after.payment_date : "";
          const oldAccount = data.accounts.find((account) => account.id === before.account_id)?.name ?? "Account";
          const newAccount = data.accounts.find((account) => account.id === after.account_id)?.name ?? "Account";
          const changedAt = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
          }).format(new Date(item.changed_at));
          return <li key={item.id} className="py-2 text-sm">
            <span>{changedAt} · {item.action === "delete" ? "Radd" : "Durust"} · {money(Number(before.amount))}{item.action === "update" ? ` → ${money(Number(after.amount))}` : ""}</span>
            {item.action === "update" && oldDate !== newDate && <p className="text-muted">Tareekh: {shortDate(oldDate)} → {shortDate(newDate)}</p>}
            {item.action === "update" && before.account_id !== after.account_id && <p className="text-muted">Account: {oldAccount} → {newAccount}</p>}
            {item.action === "update" && before.method !== after.method && <p className="text-muted">Tareeqa: {String(before.method ?? "—")} → {String(after.method ?? "—")}</p>}
            <p className="text-muted">Wajah: {item.reason}</p>
          </li>;
        })}{!auditQuery.data.length && <li className="py-2 text-muted">Abhi koi correction nahi.</li>}</ul>}
        {!!auditQuery.data?.length && <p className="mt-2 text-xs text-muted">Poori audit history Settings ke data export mein milti hai.</p>}
      </Panel>
      {success && <p role="status" className="text-berseem-deep lg:col-span-2">{success}</p>}
      {closePending && pendingSettlement && <ConfirmActionDialog title="Aakhri hisaab ke saath Khata band karein?" message={pendingSettlement.action === "payment" ? `${money(balance)} ki wusooli record ho gi aur Khata band ho jayega.` : pendingSettlement.action === "discount" ? `${money(balance)} ki riayat record ho gi; galla mein paisa nahi aayega.` : pendingSettlement.action === "refund" ? `${money(-balance)} customer ko advance wapas record hoga aur galla se niklega.` : "Hisaab saaf hai; Khata band ho jayega."} confirmLabel={pendingSettlement.action === "refund" ? "Advance wapas karke band karein" : "Aakhri hisaab save karke band karein"} busy={busy} onConfirm={closeKhata} onCancel={() => { setClosePending(false); setPendingSettlement(null); }} />}
    </Body>
  </>;
}

function CustomerList({ data, save, busy, success }: {
  data: FarmData; save: Save; busy: boolean; success: string;
}) {
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<CustomerKind>("regular");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const createPending = useRef<{ id: string; signature: string } | null>(null);
  const list = [...data.customers].sort(compareCustomers);
  const visible = list.filter((customer) =>
    (status === "all" || customer.active === (status === "active")) &&
    `${customer.name} ${customer.phone ?? ""} ${customer.phone?.replace(/^\+92/, "0") ?? ""}`
      .toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const totalDue = list.reduce((n, c) => n + Math.max(0, amount(data.balances.find((x) => x.customer_id === c.id)?.balance)), 0);
  const onCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void save(async () => {
      const input = parseNewCustomer(values, kind, data.today);
      const signature = JSON.stringify(input);
      if (createPending.current?.signature !== signature) createPending.current = { id: crypto.randomUUID(), signature };
      await createCustomer(input, createPending.current.id);
      createPending.current = null;
    }, "Customer save ho gaya.").then((saved) => { if (saved) setAdding(false); });
  };
  return <>
    <PageHeader title="Khata" sub={`${list.length} customers`} action={<button onClick={() => setAdding(!adding)} className="flex min-h-11 items-center gap-1 rounded-xl bg-berseem px-4 font-semibold text-white"><PlusIcon width={18} />Customer</button>} />
    <Body className="grid gap-4">
      {adding && <Panel title="Naya customer"><form onSubmit={onCreate} className="grid gap-3 sm:grid-cols-2">
        <input name="name" required placeholder="Naam" aria-label="Naam" className={field} />
        <input name="phone" type="tel" placeholder="Phone (misal: 03xxxxxxxxx)" aria-label="Phone" className={field} />
        <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as CustomerKind)} aria-label="Qism" className={field}><option value="regular">Regular</option><option value="contractor">Contractor</option><option value="company">Company</option><option value="cash">Cash</option><option value="free">Muft</option></select>
        {kind === "free" && <label className="text-sm text-muted">Muft doodh ki wajah<select name="freeReason" defaultValue="" required className={field}><option value="" disabled>Wajah chunein</option>{Object.entries(freeReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
        <label className="text-sm text-muted">Doodh ka rate (Rs/L) · Settings se<input name="rate" type="number" min="0.01" step="0.01" defaultValue={data.settings.default_milk_rate} placeholder="Rate Rs/L" disabled={kind === "company" || kind === "free"} className={field} /></label>
        <input name="morning" type="number" min="0" max="5000" step="0.01" placeholder="Subah L (khali = 0)" aria-label="Subah litres" className={field} />
        {noonEnabledOn(data.today, data.milkShiftConfig) && <input name="noon" type="number" min="0" max="5000" step="0.01" placeholder="Dopehr L (khali = 0)" aria-label="Dopehr litres" className={field} />}
        <input name="evening" type="number" min="0" max="5000" step="0.01" placeholder="Shaam L (khali = 0)" aria-label="Shaam litres" className={field} />
        <label className="text-sm text-muted">Pichla baqaya (Rs)<input name="openingBalance" type="number" step="0.01" placeholder="Khali = 0; advance ke liye - raqam" aria-label="Pichla baqaya" disabled={kind === "cash" || kind === "free"} className={field} /><span className="text-xs">Positive = lena hai; negative = customer ka advance.</span></label>
        <label className="text-sm text-muted">Pichla hisaab kis tareekh se?<input name="openingDate" type="date" max={data.today} defaultValue={data.today} required className={field} /></label>
        <button disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50 sm:col-span-2">Customer save karein</button>
      </form></Panel>}
      <section className="rounded-2xl bg-udhaar p-5 text-white"><p className="text-white/80">Kul udhaar jo lena hai</p><p className="font-display text-[40px] font-extrabold">{money(totalDue)}</p></section>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem]"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Naam ya phone dhoondein" aria-label="Customer dhoondein" className={field} /><select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} aria-label="Customer status" className={field}><option value="all">Sab customers</option><option value="active">{UI_TEXT.active}</option><option value="inactive">Band</option></select></div>
      <ul className="overflow-hidden rounded-2xl border border-line bg-paper">{visible.map((c) => {
        const balance = amount(data.balances.find((x) => x.customer_id === c.id)?.balance);
        const report = data.reports.find((x) => x.customer_id === c.id);
        return <li key={c.id} className="border-b border-line last:border-0"><Link href={`/khata/?id=${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-ground"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ground font-display font-bold">{c.name.slice(0, 2).toUpperCase()}</span><span className="min-w-0 flex-1"><strong className="block truncate">{c.name}</strong><span className="text-sm text-muted">{c.active ? UI_TEXT.active : "Band"} · Is maah {amount(report?.litres)} L</span></span><strong className={c.kind !== "free" && balance > 0 ? "text-udhaar" : "text-berseem"}>{c.kind === "free" ? "Muft" : balance > 0 ? money(balance) : balance < 0 ? `Advance ${money(-balance)}` : "Saaf"}</strong></Link></li>;
      })}{!visible.length && <li className="p-5 text-muted">{list.length ? "Is talash mein koi customer nahi." : "Abhi koi customer nahi."}</li>}</ul>
      {success && <p role="status" className="text-berseem-deep">{success}</p>}
    </Body>
  </>;
}

export default function FarmCustomers() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  const query = useFarmData("customers", id);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  if (!query.data) return <FarmLoading error={query.error} retry={() => void query.refetch()} />;
  const data = query.data;
  const save: Save = async (action, message) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true); setError(""); setSuccess("");
    try {
      try {
        await action();
      } catch (saveError) {
        setError(friendlyError(saveError));
        return false;
      }
      try {
        await queryClient.invalidateQueries({ queryKey: ["farm-data"] });
        await queryClient.invalidateQueries({ queryKey: ["customer-report"] });
        await queryClient.invalidateQueries({ queryKey: ["payment-audit"] });
        await queryClient.invalidateQueries({ queryKey: ["galla"] });
        setSuccess(message);
      } catch {
        setSuccess(`${message} Naya hisaab foran load nahi hua; page dobara kholein.`);
      }
      return true;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const customer = data.customers.find((c) => c.id === id);
  return <>
    {customer
      ? <CustomerDetail data={data} customer={customer} save={save} busy={busy} success={success} initialFrom={searchParams.get("from") ?? undefined} initialTo={searchParams.get("to") ?? undefined} />
      : <CustomerList data={data} save={save} busy={busy} success={success} />}
    {error && <SaveErrorDialog error={error} onClose={() => setError("")} />}
  </>;
}
