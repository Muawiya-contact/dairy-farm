"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { friendlyError } from "@/lib/errors";
import { litres } from "@/lib/format";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { UI_TEXT } from "@/lib/text";
import { noonEnabledOn } from "@/lib/milk-shifts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFarmAccess } from "@/lib/farm-access";
import { CompanyRateBandFields } from "@/components/CompanyRateBandFields";
import {
  amount, createCustomer, customerMonthReport, customerRate, finalizeCustomerKhata, getCustomerClosureHistory, insertRow, loadCompanyStatement, money, recordCustomerBalanceAdjustment, recordCustomerPayment,
  reopenCustomerKhata, repriceCompanyDeliveries, saveCompanyRateChart, saveCustomerRate, settleCompanyBill, updateCustomerProfile,
  useFarmData, compareCustomers, type Customer, type FarmData, type Payment,
} from "@/lib/farm-data";
import {
  CUSTOMER_MONEY_MAX, CUSTOMER_RATE_MAX, parseCompanyBill, parseCompanyRateChart, parseCustomerBalanceAdjustment, parseCustomerPayment, parseCustomerProfile, parseCustomerRate, parseCustomerSettlement, parseNewCustomer,
  type CustomerKind,
} from "@/lib/customer-forms";
import {
  buildCompanyDeliveryStatementPdf, buildCustomerPeriodStatementPdf, buildKhataMilkReceiptPdf, buildPaymentReceiptPdf,
  customerPeriodStatementMessage, documentFilename, milkReceiptLine, receiptMessage,
  prepareCustomerPdf, shareCustomerPdf, statementLines, statementMessage,
} from "@/lib/customer-documents";
import { whatsappChatUrl, whatsappNumber } from "@/lib/phone";
import { downloadBlob } from "@/lib/export-data";
import { addDays, formatDay, formatMonth } from "@/lib/dates";
import { isReportDateRange, loadCustomerPeriodLedger, loadCustomerPeriodLedgerSummary } from "@/lib/reporting";
import { correctPayment, getCustomerPaymentAudit, recordDiscount, voidPayment } from "@/lib/galla";
import { parseDiscount, parsePaymentCorrection, parseVoidReason } from "@/lib/galla-forms";
import { Body, PageHeader, Panel } from "./ui";
import { FarmLoading } from "./FarmDashboard";
import { BackIcon, BookIcon, CalendarIcon, CanIcon, ChartIcon, CloseIcon, CoinsIcon, PlusIcon, ReportIcon, WalletIcon } from "./icons";
import { SaveErrorDialog } from "./SaveErrorDialog";
import KhataReceipt from "./KhataReceipt";
import { indexMilkReceipts, khataReceiptAmounts, loadKhataMilkReceipts, loadKhataMilkReceiptsInPeriod, loadLinkedKhataMilkReceipt, loadPaymentReceiptSnapshot } from "@/lib/khata-milk";

const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";
const ledgerTime = new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", hour: "numeric", minute: "2-digit" });
function customerPaymentAmountError(input: HTMLInputElement): string {
  const value = input.value.trim();
  if (input.validity.badInput || (value && !/^\d+(?:\.\d{0,2})?$/.test(value))) return "Raqam mein sirf theek digits likhein.";
  if (!value) return "Wusooli ki raqam zaroor likhein.";
  const parsed = Number(value);
  if (parsed < 0.01) return "Raqam kam az kam Rs 0.01 honi chahiye.";
  if (parsed > CUSTOMER_MONEY_MAX) return "Raqam Rs 9,999,999,999.99 se zyada nahi ho sakti.";
  return "";
}
const formSnapshot = (form: HTMLFormElement) => JSON.stringify([...new FormData(form).entries()].map(([name, value]) => [
  name, typeof value === "string" ? value : `${value.name}:${value.size}:${value.lastModified}`,
]));
function FormattedDateInput({ className = field, value, defaultValue, onChange, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [internalDate, setInternalDate] = useState(String(defaultValue ?? ""));
  const date = value === undefined ? internalDate : String(value ?? "");
  const display = /^\d{4}-\d{2}-\d{2}$/.test(date) ? formatDay(date) : "Tareekh chunein";
  return <span className={`${className} relative flex items-center justify-between gap-2 overflow-hidden focus-within:ring-2 focus-within:ring-berseem`}>
    <span aria-hidden="true" className="truncate text-sm">{display}</span>
    <CalendarIcon aria-hidden="true" width={18} height={18} className="shrink-0 text-muted" />
    <input {...props} type="date" value={value} defaultValue={defaultValue} onChange={(event) => { if (value === undefined) setInternalDate(event.currentTarget.value); onChange?.(event); }} className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" />
  </span>;
}
const freeReasons = {
  owner: "Ghar / malik", staff: "Mulazim", charity: "Khairat", calves: "Bachhre", other: "Dusri wajah",
} as const;
type Save = (action: () => Promise<void>, message: string, refreshLedger?: boolean) => Promise<boolean>;
type PdfAction = "download" | "share";
type CustomerTab = "summary" | "ledger" | "milk" | "payments" | "rate" | "changes";
type CustomerPeriod = "day" | "week" | "month" | "year" | "all";
type CustomerDrawerKind = "payment" | "adjustment" | "rate" | "profile" | "discount" | "company-bill" | "company-settlement" | "company-reprice" | "pdf-no-phone";

function CustomerActionDrawer({ title, onClose, children, footer }: {
  title: string; onClose: () => void; children: ReactNode; footer: (requestClose: () => void) => ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  const initialFormSnapshot = useRef<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const form = panelRef.current?.querySelector<HTMLFormElement>("form");
    if (form) initialFormSnapshot.current = formSnapshot(form);
  }, []);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const firstField = panel?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])");
    const first = firstField ?? panel?.querySelector<HTMLElement>("button:not([disabled])");
    first?.focus();
    return () => {
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!isDirty || window.confirm("Tabdeeliyan save nahi hui. Band karein?")) closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]")];
      const firstItem = items[0]; const lastItem = items.at(-1);
      if (!firstItem || !lastItem) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === firstItem) { event.preventDefault(); lastItem.focus(); }
      else if (!event.shiftKey && document.activeElement === lastItem) { event.preventDefault(); firstItem.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isDirty]);

  const requestClose = () => {
    if (!isDirty || window.confirm("Tabdeeliyan save nahi hui. Band karein?")) onClose();
  };

  const checkFormDirty = (form: HTMLFormElement) => {
    window.setTimeout(() => {
      const initial = initialFormSnapshot.current;
      if (form.isConnected && initial !== null) setIsDirty(formSnapshot(form) !== initial);
    }, 0);
  };

  return <div className="fixed inset-0 z-50 bg-ink/35" onMouseDown={(event) => {
    if (event.target === event.currentTarget) requestClose();
  }}>
    <section ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
      onInputCapture={(event) => {
        const form = (event.target as HTMLElement).closest<HTMLFormElement>("form");
        if (form) checkFormDirty(form);
      }}
      onChangeCapture={(event) => {
        const form = (event.target as HTMLElement).closest<HTMLFormElement>("form");
        if (form) checkFormDirty(form);
      }}
      onClickCapture={(event) => {
        const form = (event.target as HTMLElement).closest<HTMLFormElement>("form");
        if (!form || !(event.target as HTMLElement).closest("button")) return;
        checkFormDirty(form);
      }}
      className="fixed inset-x-0 bottom-0 top-0 flex min-h-0 flex-col rounded-t-2xl bg-paper shadow-2xl md:inset-y-0 md:left-auto md:right-0 md:w-[min(440px,100vw)] md:rounded-none">
      <header className="flex min-h-16 shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-6">
        <h2 id={titleId} className="font-display text-xl font-bold">{title}</h2>
        <button type="button" aria-label="Drawer band karein" onClick={requestClose} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line"><CloseIcon /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
      <footer className="shrink-0 border-t border-line bg-paper p-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:p-4">{footer(requestClose)}</footer>
    </section>
  </div>;
}

function CustomerDetail({ data, customer, save, busy, success, initialFrom, initialTo, initialTab, initialPeriod, initialMonth }: {
  data: FarmData; customer: Customer; save: Save; busy: boolean; success: string;
  initialFrom?: string; initialTo?: string; initialTab?: CustomerTab; initialPeriod?: CustomerPeriod; initialMonth?: string;
}) {
  const c = customer;
  const access = useFarmAccess();
  const canManageCompany = access.role === "admin";
  const safeMonth = initialMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(initialMonth) && initialMonth <= data.today.slice(0, 7)
    ? initialMonth : data.today.slice(0, 7);
  const [month, setMonth] = useState(safeMonth);
  const [tab, setTab] = useState<CustomerTab>(initialTab ?? "summary");
  const [period, setPeriod] = useState<CustomerPeriod>(initialPeriod ?? "month");
  const safeInitialRange = initialFrom && initialTo && isReportDateRange(initialFrom, initialTo, data.today);
  const monthEnd = (value: string) => {
    const [year, monthIndex] = value.split("-").map(Number);
    return new Date(Date.UTC(year, monthIndex, 0)).toISOString().slice(0, 10);
  };
  const afterOpening = (value: string) => value < c.opening_date ? c.opening_date : value;
  const chosenMonthEnd = monthEnd(safeMonth);
  const initialPeriodStart = initialPeriod === "day" ? data.today
    : initialPeriod === "week" ? afterOpening(addDays(data.today, -6))
      : initialPeriod === "year" ? afterOpening(`${data.today.slice(0, 4)}-01-01`)
        : initialPeriod === "all" ? c.opening_date : afterOpening(`${safeMonth}-01`);
  const initialPeriodEnd = initialPeriod === "day" || !initialPeriod ? data.today
    : initialPeriod === "week" || initialPeriod === "year" || initialPeriod === "all" ? data.today
      : chosenMonthEnd < data.today ? chosenMonthEnd : data.today;
  const [periodFrom, setPeriodFrom] = useState(safeInitialRange ? initialFrom! : initialPeriodStart);
  const [periodTo, setPeriodTo] = useState(safeInitialRange ? initialTo! : initialPeriodEnd);
  const [activeDrawer, setActiveDrawer] = useState<CustomerDrawerKind | null>(null);
  const [settlementBillId, setSettlementBillId] = useState("");
  const [rateEffectiveDate, setRateEffectiveDate] = useState(data.today);
  const [rateValue, setRateValue] = useState(String(data.settings.default_milk_rate));
  const [repriceFrom, setRepriceFrom] = useState(afterOpening(`${safeMonth}-01`));
  const [repriceTo, setRepriceTo] = useState(data.today);
  const [companyActionMessage, setCompanyActionMessage] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [pdfMenuOpen, setPdfMenuOpen] = useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [hideUnchanged, setHideUnchanged] = useState(true);
  const [ledgerLimit, setLedgerLimit] = useState(25);
  const [milkLimit, setMilkLimit] = useState(25);
  const [auditLimit, setAuditLimit] = useState(25);
  const [companyStatementLimit, setCompanyStatementLimit] = useState(25);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentAmountError, setPaymentAmountError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [recentReceipt, setRecentReceipt] = useState<Payment | null>(null);
  const [closeStep, setCloseStep] = useState<1 | 2>(1);
  const [closeAcknowledged, setCloseAcknowledged] = useState(false);
  const [closeDirty, setCloseDirty] = useState(false);
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= data.today.slice(0, 7);
  const validPeriod = isReportDateRange(periodFrom, periodTo, data.today);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfStatus, setPdfStatus] = useState("");
  const [pdfTarget, setPdfTarget] = useState("");
  const pdfBusyRef = useRef(false);
  const pendingShare = useRef<{ key: string; bytes: Uint8Array<ArrayBuffer> } | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [voidPaymentId, setVoidPaymentId] = useState<string | null>(null);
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
  const saleReceipts = useQuery({
    queryKey: ["khata-milk-receipts", c.id, month],
    queryFn: () => loadKhataMilkReceipts(c.id, month),
    enabled: validMonth && tab === "milk" && (c.kind === "regular" || c.kind === "contractor"),
  });
  const individualMilk = indexMilkReceipts(saleReceipts.data ?? []);
  const canIssueMilkReceipt = c.kind === "regular" || c.kind === "contractor";
  const periodSaleReceipts = useQuery({
    queryKey: ["khata-milk-receipts", c.id, periodFrom, periodTo],
    queryFn: () => loadKhataMilkReceiptsInPeriod(c.id, periodFrom, periodTo),
    enabled: validPeriod && tab === "ledger" && canIssueMilkReceipt,
  });
  const periodPurchases = indexMilkReceipts(periodSaleReceipts.data ?? []);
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
  useEffect(() => { setRecentReceipt(null); }, [c.id]);
  const rate = customerRate(data, c.id);
  const ledger = statementLines(data, c.id, month);
  const companyStatementQuery = useQuery({
    queryKey: ["company-statement", c.id, periodFrom, periodTo],
    queryFn: () => loadCompanyStatement(c.id, periodFrom, periodTo),
    enabled: c.kind === "company" && canManageCompany && validPeriod,
  });
  const companyStatement = c.kind === "company" ? companyStatementQuery.data ?? null : null;
  const selectedCompanyRate = c.kind === "company"
    ? data.rates.find((item) => item.customer_id === c.id && item.effective_from === rateEffectiveDate)
    : undefined;
  const selectedCompanyRateId = selectedCompanyRate?.id;
  const selectedCompanyBands = useMemo(() => {
    if (!selectedCompanyRateId) return [];
    return data.companyRateBands.filter((band) => band.rate_id === selectedCompanyRateId).map((band) => ({
      metric: band.metric, min_value: String(band.min_value), max_value: String(band.max_value),
      adjustment_per_litre: String(band.adjustment_per_litre),
    }));
  }, [selectedCompanyRateId, data.companyRateBands]);
  const noonLitres = ledger.filter((line) => line.detail === "Dopehr doodh").reduce((sum, line) => sum + (line.litres ?? 0), 0);
  const phone = whatsappNumber(c.phone);
  const wa = report ? whatsappChatUrl(c.phone, statementMessage(data.settings, c, month, report, noonLitres)) : null;
  const activeAccounts = data.accounts.filter((account) => account.active);
  const updateUrl = (updates: Record<string, string | null>, push = true) => {
    const url = new URL(window.location.href);
    url.searchParams.set("id", c.id);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    const next = `${url.pathname}?${url.searchParams.toString()}${url.hash}`;
    if (push) window.history.pushState(null, "", next);
    else window.history.replaceState(null, "", next);
  };
  const changeTab = (next: CustomerTab) => {
    setTab(next);
    updateUrl({ tab: next, period, month, from: periodFrom, to: periodTo });
  };
  const choosePeriod = (preset: CustomerPeriod) => {
    setPeriod(preset);
    let from = afterOpening(`${month}-01`); let to = monthEnd(month);
    if (preset === "day") from = to = data.today;
    if (preset === "week") { from = afterOpening(addDays(data.today, -6)); to = data.today; }
    if (preset === "month") to = to < data.today ? to : data.today;
    if (preset === "year") { from = afterOpening(`${data.today.slice(0, 4)}-01-01`); to = data.today; }
    if (preset === "all") { from = c.opening_date; to = data.today; setRangeOpen(true); }
    setPeriodFrom(from); setPeriodTo(to);
    updateUrl({ tab, period: preset, month, from, to });
  };
  const changeMonth = (offset: number) => {
    const [year, monthNumber] = month.split("-").map(Number);
    const next = new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7);
    if (next > data.today.slice(0, 7)) return;
    setMonth(next);
    if (period === "month") {
      const from = afterOpening(`${next}-01`); const end = monthEnd(next); const to = end < data.today ? end : data.today;
      setPeriodFrom(from); setPeriodTo(to);
      updateUrl({ tab, period, month: next, from, to });
    } else updateUrl({ tab, period, month: next, from: periodFrom, to: periodTo });
  };
  const setCustomRange = (from: string, to: string) => {
    setPeriod("all"); setPeriodFrom(from); setPeriodTo(to);
    updateUrl({ tab, period: "all", month, from: from || null, to: to || null }, false);
  };
  useEffect(() => {
    const syncFromHistory = () => {
      const params = new URLSearchParams(window.location.search);
      const nextTab = params.get("tab") as CustomerTab | null;
      const nextPeriod = params.get("period") as CustomerPeriod | null;
      const nextMonth = params.get("month");
      const from = params.get("from"); const to = params.get("to");
      if (nextTab && ["summary", "ledger", "milk", "payments", "rate", "changes"].includes(nextTab)) setTab(nextTab);
      if (nextPeriod && ["day", "week", "month", "year", "all"].includes(nextPeriod)) setPeriod(nextPeriod);
      if (nextMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(nextMonth) && nextMonth <= data.today.slice(0, 7)) setMonth(nextMonth);
      if (from && to && isReportDateRange(from, to, data.today)) { setPeriodFrom(from); setPeriodTo(to); }
    };
    window.addEventListener("popstate", syncFromHistory);
    return () => window.removeEventListener("popstate", syncFromHistory);
  }, [data.today]);
  useEffect(() => {
    if (window.location.hash === "#aakhri-hisaab" && c.active) {
      setMenuOpen(false); setCloseStep(1); setCloseAcknowledged(false); setClosePending(true);
    }
  }, [c.active]);
  const openDrawer = (drawer: CustomerDrawerKind) => {
    if (drawer === "payment") { setPaymentAmount(""); setPaymentAmountError(""); setPaymentMethod("cash"); }
    if (drawer === "rate") {
      setRateEffectiveDate(data.today);
      setRateValue(String(customerRate(data, c.id, data.today) || data.settings.default_milk_rate));
    }
    if (drawer === "company-reprice") {
      setRepriceFrom(afterOpening(`${month}-01`)); setRepriceTo(data.today);
    }
    setActiveDrawer(drawer);
  };
  const onProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void save(() => updateCustomerProfile(c.id, parseCustomerProfile(values, c.kind)), "Customer ki maloomat save ho gayi.")
      .then((saved) => { if (saved) setActiveDrawer(null); });
  };
  const closeKhata = () => {
    if (!pendingSettlement) return;
    void save(() => finalizeCustomerKhata({ customerId: c.id, ...pendingSettlement }),
      pendingSettlement.action === "refund" ? "Advance wapas kar ke Khata band ho gaya." : "Aakhri hisaab record ho gaya aur Khata band ho gaya.", true)
      .then((saved) => { if (saved) { setClosePending(false); setPendingSettlement(null); setCloseAcknowledged(false); setCloseDirty(false); void closureQuery.refetch(); } });
  };
  const reopenKhata = () => {
    void save(() => reopenCustomerKhata(c.id), "Khata dobara Chalu ho gaya. Ab aakhri settlement bhi zarurat par durust ho sakta hai.", true)
      .then((saved) => { if (saved) void closureQuery.refetch(); });
  };
  const onCloseKhata = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      setPendingSettlement(parseCustomerSettlement(new FormData(event.currentTarget), data.today, c.opening_date, balance));
      setCloseAcknowledged(false); setCloseStep(2);
    }
    catch (issue) { void save(async () => { throw issue; }, ""); }
  };
  const onPayment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (c.kind === "company") {
      void save(async () => { throw new RangeError("Company ki wusooli company bill ke zariye darj karein."); }, "");
      return;
    }
    const form = event.currentTarget;
    const amountInput = form.querySelector<HTMLInputElement>("#customer-payment-amount");
    if (!amountInput) return;
    const amountError = customerPaymentAmountError(amountInput);
    if (amountError) {
      setPaymentAmountError(amountError);
      amountInput.focus();
      return;
    }
    setPaymentAmountError("");
    const values = new FormData(form);
    let submittedPayment: Payment | null = null;
    void save(async () => {
      const input = parseCustomerPayment(values, data.today, c.opening_date);
      const signature = JSON.stringify(input);
      if (paymentPending.current?.signature !== signature) paymentPending.current = { id: crypto.randomUUID(), signature };
      const paymentId = paymentPending.current.id;
      await recordCustomerPayment(c.id, input, paymentId);
      submittedPayment = { id: paymentId, customer_id: c.id, payment_date: input.date, amount: input.amount, kind: "payment", method: input.method, account_id: input.accountId, delivery_id: null, note: input.note || null, revision: 1 };
      paymentPending.current = null; form.reset();
    }, "Wusooli save ho gayi.", true).then((saved) => { if (saved) { setActiveDrawer(null); setRecentReceipt(submittedPayment); } });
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
      .then((saved) => { if (saved) setActiveDrawer(null); });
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
    }, "Riayat save ho gayi. Customer ka baqaya kam hua; galla mein paisa nahi aaya.", true).then((saved) => { if (saved) setActiveDrawer(null); });
  };
  const onCorrection = (event: FormEvent<HTMLFormElement>, paymentId: string) => {
    event.preventDefault();
    const payment = data.payments.find((item) => item.id === paymentId && item.customer_id === c.id);
    if (!payment) return;
    const values = new FormData(event.currentTarget);
    void save(() => correctPayment(payment.id, payment.revision,
      parsePaymentCorrection(values, data.today, payment.kind, data.accounts, c.opening_date)),
    "Entry durust ho gayi. Purani raqam audit mein mehfooz hai.", true).then((saved) => { if (saved) setEditingPaymentId(null); });
  };
  const onVoid = (event: FormEvent<HTMLFormElement>, paymentId: string) => {
    event.preventDefault();
    const payment = data.payments.find((item) => item.id === paymentId && item.customer_id === c.id);
    if (!payment) return;
    let reason: string;
    try { reason = parseVoidReason(new FormData(event.currentTarget)); }
    catch (issue) { void save(async () => { throw issue; }, ""); return; }
    if (!window.confirm(`${payment.kind === "discount" ? "Riayat" : "Wusooli"} ${money(payment.amount)} radd karein? Customer ka baqaya badlega.`)) return;
    void save(() => voidPayment(payment.id, payment.revision, reason), "Entry radd ho gayi. Wajah audit mein mehfooz hai.", true)
      .then((saved) => { if (saved) setVoidPaymentId(null); });
  };
  const onRate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    let chartSave: Awaited<ReturnType<typeof saveCompanyRateChart>> | null = null;
    void save(async () => {
      if (c.kind === "company") {
        const chart = parseCompanyRateChart(values, data.today, c.opening_date);
        chartSave = await saveCompanyRateChart(c.id, chart.rate, chart.date, chart.bands);
        return;
      }
      const input = parseCustomerRate(values, data.today, c.opening_date);
      await saveCustomerRate(c.id, input.rate, input.date);
    }, "Naya rate schedule save ho gaya.", true).then((saved) => {
      if (!saved) return;
      setActiveDrawer(null);
      if (chartSave) {
        const result = chartSave as Awaited<ReturnType<typeof saveCompanyRateChart>>;
        setCompanyActionMessage(`Rate chart save ho gaya. ${result.backfilledCount} purani deliveries update hui${result.lockedSkippedCount ? `; ${result.lockedSkippedCount} locked-month deliveries mehfooz reh kar skip hui` : ""}.`);
      }
    });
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
    }, "Company bill save ho gaya.", true).then((saved) => { if (saved) setActiveDrawer(null); });
  };
  const onCompanySettlement = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const bill = data.companyBills.find((item) => item.id === settlementBillId && item.customer_id === c.id);
    const date = String(values.get("date") ?? "");
    const accountId = String(values.get("account") ?? "");
    const account = data.accounts.find((item) => item.id === accountId && item.active && ["cash", "bank"].includes(item.kind));
    if (!bill || bill.amount <= 0) { void save(async () => { throw new RangeError("Company bill settle karne ke qabil nahi."); }, ""); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < bill.to_date || date > data.today) { void save(async () => { throw new RangeError("Wusooli ki tareekh bill khatam hone ke baad aur aaj tak honi chahiye."); }, ""); return; }
    if (!account || account.opening_date > date) { void save(async () => { throw new RangeError("Is tareekh ke liye active cash ya bank account chunein."); }, ""); return; }
    void save(async () => { await settleCompanyBill(bill.id, date, account.id); }, "Company bill ki wusooli darj ho gayi.", true)
      .then((saved) => { if (saved) { setActiveDrawer(null); setSettlementBillId(""); } });
  };
  const onCompanyReprice = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const from = String(values.get("from") ?? "");
    const to = String(values.get("to") ?? "");
    const reason = String(values.get("reason") ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to || to > data.today || reason.length < 3) {
      void save(async () => { throw new RangeError("Tareekhon ki range aur wajah (kam az kam 3 harf) durust likhein."); }, "");
      return;
    }
    let changed = 0;
    void save(async () => { changed = await repriceCompanyDeliveries(c.id, from, to, reason); }, "Rate dobara laga diya.", true)
      .then((saved) => {
        if (!saved) return;
        setActiveDrawer(null);
        setCompanyActionMessage(changed === 0
          ? "Koi delivery badalne ki zarurat nahi thi; sab rates aur quality snapshots pehle se durust hain."
          : `${changed} delivery ka rate aur quality snapshot dobara save ho gaya.`);
      });
  };

  const runDocument = async (kind: "bill" | "receipt", paymentId: string | null, action: PdfAction, paymentFallback?: Payment | null) => {
    if (pdfBusyRef.current) return;
    pdfBusyRef.current = true;
    const key = kind === "bill" ? `bill:${month}` : `receipt:${paymentId}`;
    setPdfTarget(key);
    setPdfBusy(true); setPdfStatus("PDF tayyar ho raha hai…");
    try {
      const payment = data.payments.find((item) => item.id === paymentId && item.customer_id === c.id) ??
        (paymentFallback?.id === paymentId && paymentFallback.customer_id === c.id ? paymentFallback : undefined);
      if (kind === "bill" && !report) throw new RangeError("Is maheene ka bill abhi load nahi hua.");
      if (kind === "receipt" && (!payment || payment.kind !== "payment")) throw new RangeError("Wusooli ka record nahi mila.");
      const cached = pendingShare.current?.key === key ? pendingShare.current : null;
      const linkedSale = kind === "receipt" && canIssueMilkReceipt
        ? await loadLinkedKhataMilkReceipt(c.id, payment!.id) : null;
      let bytes = cached?.bytes;
      if (!bytes && kind === "bill") {
        const from = afterOpening(`${month}-01`);
        const monthLastDay = monthEnd(month);
        const to = monthLastDay > data.today ? data.today : monthLastDay;
        if (from > to) throw new RangeError("Is maheene mein customer ka khata shuru nahi hua.");
        const [lines, summary] = await Promise.all([
          loadCustomerPeriodLedger(c.id, from, to),
          loadCustomerPeriodLedgerSummary(c.id, from, to),
        ]);
        const deliveryRates = new Map(data.deliveries
          .filter((delivery) => delivery.customer_id === c.id)
          .map((delivery) => [delivery.id, amount(delivery.rate)]));
        bytes = await buildCustomerPeriodStatementPdf({
          farm: data.settings, customer: c, from, to, report: summary, lines, deliveryRates,
        });
      }
      if (!bytes && linkedSale && payment!.revision === 1) bytes = await buildKhataMilkReceiptPdf(data.settings, c.name, linkedSale);
      if (!bytes) {
        const day = payment!.payment_date;
        const [savedSnapshot, dayLedger, saleRows] = await Promise.all([
          loadPaymentReceiptSnapshot(payment!.id),
          loadCustomerPeriodLedger(c.id, day, day),
          canIssueMilkReceipt ? loadKhataMilkReceiptsInPeriod(c.id, day, day) : [],
        ]);
        const entry = dayLedger.find((line) => line.reference_id === payment!.id);
        const snapshot = savedSnapshot ?? (entry ? {
          amount: payment!.amount, before_balance: entry.running_balance + entry.payment,
          after_balance: entry.running_balance, payment_date: day, method: payment!.method ?? "",
        } : null);
        const purchases = indexMilkReceipts(saleRows);
        const dayEntries = statementLines(data, c.id, day.slice(0, 7))
          .filter((line) => line.date === day && line.litres != null)
          .map((line) => ({ ...line, detail: [line.detail, ...(purchases.get(line.id) ?? []).map(milkReceiptLine)].join("\n") }));
        bytes = await buildPaymentReceiptPdf({ farm: data.settings, customer: c, payment: payment!, snapshot, dayEntries });
      }
      const filename = documentFilename(c, kind, kind === "bill" ? month : payment!.id);
      if (action === "share") {
        const message = kind === "bill" ? statementMessage(data.settings, c, month, report!, noonLitres)
          : [
            receiptMessage(data.settings, c, payment!),
            ...(linkedSale && payment!.revision === 1
              ? [milkReceiptLine(linkedSale), ...khataReceiptAmounts(linkedSale).map(([label, value]) => `${label} ${money(value)}`)]
              : []),
          ].join("\n");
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
    if (pdfBusyRef.current || !periodLedgerQuery.data || !periodSummaryQuery.data) return;
    pdfBusyRef.current = true; setPdfTarget("period"); setPdfBusy(true); setPdfStatus("PDF tayyar ho raha hai…");
    try {
      const deliveryRates = new Map(data.deliveries
        .filter((delivery) => delivery.customer_id === c.id)
        .map((delivery) => [delivery.id, amount(delivery.rate)]));
      const bytes = await buildCustomerPeriodStatementPdf({
        farm: data.settings, customer: c, from: periodFrom, to: periodTo,
        report: periodSummaryQuery.data, lines: periodLedgerQuery.data, deliveryRates,
      });
      const filename = `khata-${c.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "customer"}-${periodFrom}-to-${periodTo}.pdf`;
      if (action === "download") {
        const previewed = downloadBlob(filename, new Blob([bytes], { type: "application/pdf" }));
        setPdfStatus(previewed ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : "Khata ki PDF download ho gayi.");
      } else {
        const message = customerPeriodStatementMessage(data.settings, c, periodFrom, periodTo, periodSummaryQuery.data);
        const outcome = await shareCustomerPdf(filename, bytes, `${data.settings.farm_name} — ${c.name} ka khata`, message);
        setPdfStatus(outcome === "shared" ? "Share sheet khul gayi. File aur recipient check karke Send karein." : outcome === "cancelled" ? "Share cancel ho gaya." : outcome === "previewed" ? "PDF preview khul gaya hai. Dekhne ke baad PDF download karein." : "Is browser mein file share available nahi; PDF download ho gayi.");
      }
    } catch (issue) { setPdfStatus(`PDF nahi bana: ${friendlyError(issue)}`); }
    finally { pdfBusyRef.current = false; setPdfBusy(false); }
  };
  const exportCompanyStatement = async (action: "download" | "share") => {
    if (pdfBusyRef.current || !companyStatement || !validPeriod) return;
    pdfBusyRef.current = true; setPdfTarget("company-statement"); setPdfBusy(true); setPdfStatus("Company ka bayan tayyar ho raha hai…");
    try {
      if (companyStatement.deliveries.length > 5000) {
        throw new RangeError("PDF mein zyada se zyada 5,000 delivery lines aa sakti hain. Chhoti muddat chunein.");
      }
      const bytes = await buildCompanyDeliveryStatementPdf({ farm: data.settings, customer: c, from: periodFrom, to: periodTo, statement: companyStatement });
      const safeName = c.name.normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "company";
      const filename = `company-statement-${safeName}-${periodFrom}-to-${periodTo}.pdf`;
      if (action === "download") {
        const previewed = downloadBlob(filename, new Blob([bytes], { type: "application/pdf" }));
        setPdfStatus(previewed ? "PDF dekhne ke liye khul gaya hai. Dekhne ke baad download ya print karein." : "Company bayan ka PDF download ho gaya.");
      } else {
        const message = [
          `${data.settings.farm_name} — ${c.name}`,
          `Company doodh ka bayan: ${periodDates}`,
          `Doodh: ${litres(companyStatement.totals.litres)} · Bill: ${money(companyStatement.totals.billNet)}`,
          `Wusooli: ${money(companyStatement.totals.paid)} · Baqi: ${money(companyStatement.totals.outstanding)}`,
        ].join("\n");
        const outcome = await shareCustomerPdf(filename, bytes, `${data.settings.farm_name} — ${c.name}`, message);
        setPdfStatus(outcome === "shared" ? "Share ka menu khul gaya. File aur lene wale ko check karke bhejein."
          : outcome === "cancelled" ? "Share band kar diya."
            : outcome === "retry" ? "Share menu nahi khula. Dobara share dabayein."
              : outcome === "previewed" ? "PDF dekhne ke liye khul gaya hai. Dekhne ke baad download ya print karein."
                : "File share nahi ho saki; company bayan ka PDF download ho gaya.");
      }
    } catch (issue) { setPdfStatus(`Company ka bayan nahi bana: ${friendlyError(issue)}`); }
    finally { pdfBusyRef.current = false; setPdfBusy(false); }
  };

  const auditItems = auditQuery.data ?? [];
  const meaningfulAudit = auditItems.filter((item) => {
    if (item.action === "delete") return true;
    if (item.action !== "update" || !item.before_row || !item.after_row) return false;
    const before = item.before_row as Record<string, unknown>;
    const after = item.after_row as Record<string, unknown>;
    return Number(before.amount ?? 0) !== Number(after.amount ?? 0);
  });
  const filteredAudit = hideUnchanged ? meaningfulAudit : auditItems;
  const visibleAudit = filteredAudit.slice(0, auditLimit);
  const periodName = period === "day" ? "Aaj" : period === "week" ? "Hafta" : period === "month" ? formatMonth(month + "-01") : period === "year" ? "Saal" : "Sab record";
  const showDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDay(value) : "—";
  const periodDates = showDay(periodFrom) + " – " + showDay(periodTo);
  const latestPeriodEntries = (periodLedgerQuery.data ?? []).slice(-5).reverse();
  const monthlyEntries = [...ledger].reverse();
  const visibleMonthlyEntries = monthlyEntries.slice(0, milkLimit);
  const visiblePeriodLedger = (periodLedgerQuery.data ?? []).slice(0, ledgerLimit);
  const goToBill = () => {
    if (wa) window.open(wa, "_blank", "noopener,noreferrer");
    else openDrawer("pdf-no-phone");
  };
  const startClosing = () => {
    setMenuOpen(false); setCloseStep(1); setCloseAcknowledged(false); setCloseDirty(false); setPendingSettlement(null); setClosePending(true);
    const url = new URL(window.location.href); url.hash = "aakhri-hisaab";
    window.history.pushState(null, "", url.toString());
  };
  const cancelClosing = () => {
    if (closeDirty && !window.confirm("Tabdeeliyan save nahi hui. Band karein?")) return;
    setClosePending(false); setPendingSettlement(null); setCloseAcknowledged(false); setCloseDirty(false);
    const url = new URL(window.location.href); url.hash = "";
    window.history.replaceState(null, "", url.toString());
  };
  const cancelClosingRef = useRef(cancelClosing);
  cancelClosingRef.current = cancelClosing;
  useEffect(() => {
    if (!closePending) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = document.querySelector<HTMLElement>('[aria-labelledby="khata-close-title"]');
    const firstField = dialog?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])");
    const first = firstField ?? dialog?.querySelector<HTMLElement>("button:not([disabled])");
    first?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); cancelClosingRef.current(); return; }
      if (event.key !== "Tab" || !dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled])")];
      const firstItem = items[0]; const lastItem = items.at(-1);
      if (!firstItem || !lastItem) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === firstItem) { event.preventDefault(); lastItem.focus(); }
      else if (!event.shiftKey && document.activeElement === lastItem) { event.preventDefault(); firstItem.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [closePending, closeStep]);
  const drawerFooter = (formId: string, label: string, requestClose: () => void, disabled = false) => (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" onClick={requestClose} className="min-h-11 rounded-xl border border-line px-3 font-semibold">Wapas</button>
      <button type="submit" form={formId} disabled={busy || disabled} className="min-h-11 rounded-xl bg-berseem px-3 font-bold text-white disabled:opacity-50">{label}</button>
    </div>
  );
  const commonTabs: { id: CustomerTab; label: string; Icon: typeof BookIcon; count?: number }[] = [
    { id: "summary", label: "Khulasa", Icon: BookIcon },
    { id: "ledger", label: "Ledger", Icon: ReportIcon, count: periodLedgerQuery.data?.length ?? 0 },
    { id: "milk", label: "Doodh", Icon: CanIcon },
    { id: "payments", label: "Wusooli", Icon: CoinsIcon },
    { id: "rate", label: "Rate", Icon: ChartIcon },
    { id: "changes", label: "Tabdeeliyan", Icon: BackIcon, count: meaningfulAudit.length },
  ];
  const activePaymentEntries = (periodLedgerQuery.data ?? []).filter((line) => line.payment > 0 || line.discount > 0 || line.refund > 0);
  const companyBills = data.companyBills.filter((bill) => bill.customer_id === c.id);
  const customerRates = data.rates.filter((item) => item.customer_id === c.id)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from));
  const rangeBeforeOpening = /^\d{4}-\d{2}-\d{2}$/.test(periodFrom) && periodFrom < c.opening_date;
  const rangeStatus = rangeBeforeOpening ? "Khata shuru hone se pehle ki tareekh par hisaab mojood nahi."
    : !validPeriod ? "Muddat ki tareekhein durust chunein." : "";
  useEffect(() => { setLedgerLimit(25); setMilkLimit(25); setAuditLimit(25); setCompanyStatementLimit(25); }, [periodFrom, periodTo, month, hideUnchanged]);

  return <div className="customer-detail-shell flex min-w-0 flex-col gap-2 px-3 pb-4 sm:px-5 lg:px-7 xl:h-[calc(100dvh-230px)] xl:min-h-[650px] xl:gap-2 xl:overflow-hidden">
    <header className="relative flex shrink-0 flex-wrap items-center gap-2 border-b border-line pb-2 xl:min-h-[66px] xl:flex-nowrap xl:pb-0">
      <Link href="/khata/" aria-label="Wapas" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line"><BackIcon /></Link>
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-berseem-soft font-display text-lg font-bold text-berseem-deep">{c.name.slice(0, 2).toLocaleUpperCase()}</span>
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-display text-xl font-bold leading-tight sm:text-2xl">{c.name}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted sm:text-sm">
          <span className="rounded-full bg-berseem-soft px-2 py-0.5 font-semibold text-berseem-deep">{c.active ? "Chalu" : "Band"}</span>
          <span aria-hidden="true">·</span>
          {phone ? <a href={"tel:" + c.phone} className="underline decoration-dotted underline-offset-2">{c.phone}</a>
            : <button type="button" onClick={() => openDrawer("profile")} className="font-semibold text-berseem underline underline-offset-2">Phone nahi · darj karein</button>}
          {rate != null && <><span aria-hidden="true">·</span><span>{money(rate)}/L{customerRates[0] ? " (" + formatDay(customerRates[0].effective_from) + " se)" : ""}</span></>}
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline">Roz: subah {amount(c.default_morning)} · dopehr {amount(c.default_noon)} · shaam {amount(c.default_evening)} L</span>
        </div>
      </div>
      <div className="ml-auto hidden shrink-0 items-center gap-2 md:flex">
        {c.kind !== "free" && c.kind !== "company" && <button type="button" onClick={() => openDrawer("payment")} className="min-h-11 rounded-xl bg-berseem px-4 font-bold text-white">Wusooli</button>}
        <button type="button" onClick={goToBill} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem">Bill bhejein</button>
        <div className="relative">
          <button type="button" aria-expanded={pdfMenuOpen} aria-controls="khata-pdf-menu" onClick={() => setPdfMenuOpen((open) => !open)} className="min-h-11 rounded-xl border border-line px-4 font-semibold">PDF ▾</button>
          {pdfMenuOpen && <div id="khata-pdf-menu" role="menu" aria-label="PDF aur print" className="absolute right-0 top-full z-30 mt-1 grid min-w-52 rounded-xl border border-line bg-paper p-1 shadow-xl">
            <button role="menuitem" type="button" disabled={!report || pdfBusy} onClick={() => { setPdfMenuOpen(false); void runDocument("bill", null, "download"); }} className="min-h-11 rounded-lg px-3 text-left hover:bg-ground">Bill PDF</button>
            <button role="menuitem" type="button" disabled={!report || pdfBusy} onClick={() => { setPdfMenuOpen(false); void runDocument("bill", null, "share"); }} className="min-h-11 rounded-lg px-3 text-left hover:bg-ground">Bill PDF share karein</button>
            <button role="menuitem" type="button" disabled={!report || pdfBusy} onClick={() => { setPdfMenuOpen(false); void runDocument("bill", null, "download"); }} className="min-h-11 rounded-lg px-3 text-left hover:bg-ground">Tafseeli PDF</button>
            <button role="menuitem" type="button" disabled={!periodLedgerQuery.data || pdfBusy} onClick={() => { setPdfMenuOpen(false); void exportPeriodLedger("download"); }} className="min-h-11 rounded-lg px-3 text-left hover:bg-ground">Khata (ledger) PDF</button>
            <button role="menuitem" type="button" disabled={!report || pdfBusy} onClick={() => { setPdfMenuOpen(false); void runDocument("bill", null, "download"); }} className="min-h-11 rounded-lg px-3 text-left hover:bg-ground">Report dekhein</button>
            <button role="menuitem" type="button" onClick={() => { setPdfMenuOpen(false); window.print(); }} className="min-h-11 rounded-lg px-3 text-left hover:bg-ground">Print</button>
          </div>}
        </div>
        <div className="relative">
          <button type="button" aria-label="Mazeed options" title="Mazeed options" aria-expanded={menuOpen} aria-controls="customer-actions-menu" onClick={() => setMenuOpen((open) => !open)} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-xl">⋯</button>
          {menuOpen && <div id="customer-actions-menu" role="menu" aria-label="Customer actions" className="absolute right-0 top-full z-30 mt-1 grid min-w-56 rounded-xl border border-line bg-paper p-1 shadow-xl">
            <button role="menuitem" type="button" onClick={() => { setMenuOpen(false); openDrawer("profile"); }} className="min-h-11 rounded-lg px-3 text-left hover:bg-ground">Maloomat</button>
            <Link role="menuitem" href={"/history/?customer=" + c.id} className="flex min-h-11 items-center rounded-lg px-3 hover:bg-ground">Purana record</Link>
            {!c.active && <button role="menuitem" type="button" disabled={busy} onClick={() => { setMenuOpen(false); reopenKhata(); }} className="min-h-11 rounded-lg px-3 text-left hover:bg-ground">Khata dobara chalu karein</button>}
            {c.active && <button role="menuitem" type="button" onClick={startClosing} className="mt-1 min-h-11 rounded-lg border-t border-line px-3 text-left font-semibold text-udhaar">Khata band karein</button>}
          </div>}
        </div>
      </div>
      <button type="button" aria-label="Mazeed options" title="Mazeed options" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-xl md:hidden">⋯</button>
      {menuOpen && <div role="menu" aria-label="Customer actions" className="absolute right-0 top-full z-30 grid min-w-56 rounded-xl border border-line bg-paper p-1 shadow-xl md:hidden">
        <button role="menuitem" type="button" onClick={() => { setMenuOpen(false); openDrawer("profile"); }} className="min-h-11 rounded-lg px-3 text-left">Maloomat</button>
        <Link role="menuitem" href={"/history/?customer=" + c.id} className="flex min-h-11 items-center rounded-lg px-3">Purana record</Link>
        {!c.active && <button role="menuitem" type="button" disabled={busy} onClick={() => { setMenuOpen(false); reopenKhata(); }} className="min-h-11 rounded-lg px-3 text-left">Khata dobara chalu karein</button>}
        {c.active && <button role="menuitem" type="button" onClick={startClosing} className="mt-1 min-h-11 rounded-lg border-t border-line px-3 text-left font-semibold text-udhaar">Khata band karein</button>}
      </div>}
    </header>

    <section aria-label="Customer ka khulasa" className="grid shrink-0 grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-[1.35fr_1fr_1fr_1fr]">
      <div className={"col-span-3 flex min-h-[84px] items-center justify-between gap-3 rounded-2xl px-4 py-3 text-white sm:col-span-4 xl:col-span-1 " + (balance > 0 ? "bg-udhaar" : "bg-berseem")}>
        <div className="min-w-0">
          <p className="text-sm text-white/80">{balance > 0 ? "Baqi raqam (customer se lena hai)" : balance < 0 ? "Customer ka advance (farm par)" : "Hisaab saaf"}</p>
          <p className="truncate font-display text-2xl font-extrabold tabular-nums sm:text-3xl">{balance < 0 ? "Advance " : ""}{money(Math.abs(balance))}</p>
          <p className="text-xs text-white/80">{formatDay(data.today)} tak · sirf saved entries se</p>
        </div><WalletIcon className="shrink-0 text-white/80" width={30} height={30} />
      </div>
      <div className="min-w-0 rounded-2xl border border-line bg-paper px-2 py-2 sm:px-3"><p className="flex items-center gap-1 truncate text-[10px] text-muted sm:text-xs"><CanIcon width={14} height={14} />Doodh · {formatMonth(month + "-01")}</p><p className="truncate text-base font-bold tabular-nums sm:text-xl">{litres(report?.litres ?? 0)}</p><p className="hidden truncate text-xs text-muted sm:block">Roz ka default {amount(c.default_morning) + amount(c.default_noon) + amount(c.default_evening)} L</p></div>
      <div className="min-w-0 rounded-2xl border border-line bg-paper px-2 py-2 sm:px-3"><p className="flex items-center gap-1 truncate text-[10px] text-muted sm:text-xs"><BookIcon width={14} height={14} />Bill · {formatMonth(month + "-01")}</p><p className="truncate text-base font-bold tabular-nums sm:text-xl">{money(report?.amount ?? 0)}</p><p className="hidden truncate text-xs text-muted sm:block">Purana Khata {money(report?.balance_adjustment ?? 0)}</p></div>
      <div className="min-w-0 rounded-2xl border border-line bg-paper px-2 py-2 sm:px-3"><p className="flex items-center gap-1 truncate text-[10px] text-muted sm:text-xs"><CoinsIcon width={14} height={14} />Wusooli · {formatMonth(month + "-01")}</p><p className="truncate text-base font-bold tabular-nums sm:text-xl">{money(report?.paid ?? 0)}</p><p className="hidden truncate text-xs text-muted sm:block">{report ? "Is muddat mein darj" : "Hisaab load ho raha hai…"}</p></div>
    </section>

    <section aria-label="Customer ke jaldi actions" className="grid shrink-0 grid-cols-4 gap-2 md:hidden">
      {c.kind !== "company" && <button type="button" disabled={c.kind === "free"} onClick={() => openDrawer("payment")} className="flex min-h-[68px] flex-col items-center justify-center rounded-xl bg-berseem px-1 text-xs font-bold text-white disabled:bg-ground disabled:text-muted"><WalletIcon width={21} height={21} />Wusooli</button>}
      <button type="button" onClick={goToBill} className="flex min-h-[68px] flex-col items-center justify-center rounded-xl border border-line px-1 text-xs font-bold"><CoinsIcon width={21} height={21} />Bill</button>
      <div className="relative">
        <button type="button" aria-expanded={pdfMenuOpen} aria-controls="khata-pdf-menu-mobile" onClick={() => setPdfMenuOpen((open) => !open)} className="flex min-h-[68px] w-full flex-col items-center justify-center rounded-xl border border-line px-1 text-xs font-bold"><ReportIcon width={21} height={21} />PDF</button>
        {pdfMenuOpen && <div id="khata-pdf-menu-mobile" role="menu" aria-label="PDF aur print" className="absolute right-0 top-full z-30 mt-1 grid min-w-52 rounded-xl border border-line bg-paper p-1 shadow-xl">
          <button role="menuitem" type="button" disabled={!report || pdfBusy} onClick={() => { setPdfMenuOpen(false); void runDocument("bill", null, "download"); }} className="min-h-11 rounded-lg px-3 text-left">Bill PDF</button>
          <button role="menuitem" type="button" disabled={!report || pdfBusy} onClick={() => { setPdfMenuOpen(false); void runDocument("bill", null, "share"); }} className="min-h-11 rounded-lg px-3 text-left">Bill PDF share karein</button>
          <button role="menuitem" type="button" disabled={!report || pdfBusy} onClick={() => { setPdfMenuOpen(false); void runDocument("bill", null, "download"); }} className="min-h-11 rounded-lg px-3 text-left">Tafseeli PDF</button>
          <button role="menuitem" type="button" disabled={!periodLedgerQuery.data || pdfBusy} onClick={() => { setPdfMenuOpen(false); void exportPeriodLedger("download"); }} className="min-h-11 rounded-lg px-3 text-left">Khata (ledger) PDF</button>
          <button role="menuitem" type="button" onClick={() => { setPdfMenuOpen(false); window.print(); }} className="min-h-11 rounded-lg px-3 text-left">Print</button>
        </div>}
      </div>
      <button type="button" disabled={c.kind === "free" || !c.active} onClick={() => openDrawer("adjustment")} className="flex min-h-[68px] flex-col items-center justify-center rounded-xl border border-line px-1 text-xs font-bold disabled:text-muted"><BackIcon width={21} height={21} />Purana</button>
    </section>

    <div className="grid shrink-0 gap-2 border-b border-line xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center">
          <div role="tablist" aria-label="Customer ka hisaab" className="-mx-1 flex min-w-0 gap-0 overflow-hidden px-1">
        {commonTabs.map(({ id: tabId, label, Icon, count }) => <button key={tabId} type="button" role="tab" id={"khata-tab-" + tabId}
          aria-selected={tab === tabId} aria-controls="khata-tabpanel" tabIndex={tab === tabId ? 0 : -1} onClick={() => changeTab(tabId)}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const currentIndex = commonTabs.findIndex((item) => item.id === tabId);
            const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? commonTabs.length - 1
              : (currentIndex + (event.key === "ArrowRight" ? 1 : commonTabs.length - 1)) % commonTabs.length;
            const nextTab = commonTabs[nextIndex];
            changeTab(nextTab.id);
            document.getElementById("khata-tab-" + nextTab.id)?.focus();
          }}
          className={"flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1 border-b-2 px-1 text-xs font-semibold sm:text-sm " + (tab === tabId ? "border-berseem text-berseem-deep" : "border-transparent text-muted")}>
          <Icon width={16} height={16} className="shrink-0" /><span className="truncate">{label}</span>{count !== undefined && <span className="shrink-0 rounded-full bg-ground px-1 text-[10px] sm:px-1.5 sm:text-xs">{count}</span>}
        </button>)}
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pb-2 xl:justify-end xl:pb-0">
        <div role="group" aria-label="Hisaab ki muddat" className="flex rounded-xl bg-ground p-1">
          {(["day", "week", "month", "year", "all"] as const).map((preset) => <button key={preset} type="button" onClick={() => choosePeriod(preset)}
            aria-pressed={period === preset} className={"min-h-9 rounded-lg px-2 text-xs font-semibold sm:px-3 " + (period === preset ? "bg-paper text-berseem-deep shadow-sm" : "text-muted")}>
            {preset === "day" ? "Aaj" : preset === "week" ? "Hafta" : preset === "month" ? "Maheena" : preset === "year" ? "Saal" : "Sab"}
          </button>)}
        </div>
        <div className="flex min-h-10 items-center rounded-xl border border-line bg-paper">
          <button type="button" aria-label="Pichla maheena" disabled={month <= c.opening_date.slice(0, 7)} onClick={() => changeMonth(-1)} className="min-h-10 min-w-10 rounded-l-xl disabled:opacity-40"><BackIcon width={17} height={17} /></button>
          <button type="button" aria-label="Tareekh ka range" aria-expanded={rangeOpen} onClick={() => setRangeOpen((open) => !open)} className="min-h-10 px-2 text-sm font-semibold">{period === "month" ? formatMonth(month + "-01") : periodDates}</button>
          <button type="button" aria-label="Agla maheena" disabled={month >= data.today.slice(0, 7)} onClick={() => changeMonth(1)} className="min-h-10 min-w-10 rounded-r-xl disabled:opacity-40"><BackIcon width={17} height={17} className="rotate-180" /></button>
        </div>
        {rangeOpen && <div className="grid w-full gap-2 rounded-xl border border-line bg-paper p-3 sm:grid-cols-2 xl:absolute xl:right-8 xl:top-[190px] xl:z-20 xl:w-[420px] xl:shadow-xl">
          <label className="text-sm font-semibold">Shuru<FormattedDateInput lang="en-GB" aria-label="Khata shuru ki tareekh" min={c.opening_date} value={periodFrom} max={periodTo || data.today} onChange={(event) => setCustomRange(event.target.value, periodTo)} className={field} /></label>
          <label className="text-sm font-semibold">Aakhir<FormattedDateInput lang="en-GB" aria-label="Khata aakhir ki tareekh" value={periodTo} min={periodFrom || c.opening_date} max={data.today} onChange={(event) => setCustomRange(periodFrom, event.target.value)} className={field} /></label>
          <p className="text-xs text-muted sm:col-span-2">{rangeStatus || periodDates}</p>
          <button type="button" onClick={() => setRangeOpen(false)} className="min-h-11 rounded-xl bg-berseem px-3 font-semibold text-white sm:col-span-2">Muddat lagayein</button>
        </div>}
      </div>
    </div>

    <section role="tabpanel" id="khata-tabpanel" aria-labelledby={"khata-tab-" + tab}
      className={"min-h-0 flex-1 " + (tab === "summary" ? "overflow-auto xl:overflow-hidden" : "overflow-auto")}>
      {tab === "summary" && <div className="grid min-h-full gap-3 xl:h-full xl:grid-cols-[minmax(300px,0.95fr)_minmax(400px,1.45fr)_minmax(280px,0.95fr)]">
        <section aria-label="Maheene ka hisaab" className="flex min-h-[340px] min-w-0 flex-col rounded-2xl border border-line bg-paper p-4 xl:min-h-0">
          <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold">{period === "month" ? "Maheene ka hisaab" : "Muddat ka hisaab"}</h2><span className="text-xs text-muted">{period === "month" ? formatMonth(month + "-01") : periodDates}</span></div>
          {periodSummaryQuery.isPending && <div role="status" aria-label="Hisaab load ho raha hai" className="mt-4 space-y-3"><div className="h-8 animate-pulse rounded bg-ground" /><div className="h-8 animate-pulse rounded bg-ground" /><div className="h-8 animate-pulse rounded bg-ground" /></div>}
          {periodSummaryQuery.isError && <p role="alert" className="mt-3 text-sm text-udhaar">Hisaab nahi khula: {friendlyError(periodSummaryQuery.error)} <button type="button" onClick={() => void periodSummaryQuery.refetch()} className="underline">Dobara koshish</button></p>}
          {periodSummaryQuery.data && <div className="mt-3 flex-1 divide-y divide-line overflow-y-auto text-sm">
            {[
              [periodSummaryQuery.data.opening_balance < 0 ? "Pichla advance" : "Pichla baqaya", Math.abs(periodSummaryQuery.data.opening_balance), ""],
              ["Doodh / parchi", periodSummaryQuery.data.charges, litres(periodSummaryQuery.data.litres)],
              ["Purana Khata", periodSummaryQuery.data.balance_adjustments, ""],
              ["Wusooli", -periodSummaryQuery.data.payments, ""],
              ["Riayat", -periodSummaryQuery.data.discounts, ""],
              ["Advance wapas", periodSummaryQuery.data.refunds, ""],
            ].map(([label, value, note]) => <div key={String(label)} className={"flex min-h-[30px] items-center justify-between gap-2 py-1 " + (Number(value) === 0 ? "text-muted/60" : "")}>
              <dt className="min-w-0">{label}{note ? <span className="ml-1 text-xs">({note})</span> : null}</dt><dd className="shrink-0 font-semibold tabular-nums">{money(Number(value))}</dd>
            </div>)}
            <div className={"flex min-h-10 items-center justify-between gap-2 border-t-2 border-berseem py-1 text-base font-extrabold " + (periodSummaryQuery.data.closing_balance > 0 ? "text-udhaar" : "text-berseem-deep")}>
              <dt>{periodSummaryQuery.data.closing_balance < 0 ? "Customer ka advance" : periodSummaryQuery.data.closing_balance > 0 ? "Aakhir mein baqi" : "Hisaab saaf"}</dt><dd className="shrink-0 tabular-nums">{money(Math.abs(periodSummaryQuery.data.closing_balance))}</dd>
            </div>
            <p className="py-1 text-xs text-muted"><span tabIndex={0} title="Company parchi ki litres register aur PDF mein hain." className="cursor-help underline decoration-dotted">Sirf saved entries se</span></p>
          </div>}
          {periodSummaryQuery.isSuccess && !periodSummaryQuery.data && <p className="mt-3 text-sm text-muted">Is muddat ka record abhi nahi.</p>}
          <div className="mt-auto grid shrink-0 grid-cols-3 gap-2 border-t border-line pt-3">
            <button type="button" onClick={() => wa ? window.open(wa, "_blank", "noopener,noreferrer") : openDrawer("pdf-no-phone")} className="min-h-11 rounded-xl border border-berseem px-1 text-xs font-semibold text-berseem">WhatsApp</button>
            <button type="button" disabled={!periodLedgerQuery.data || pdfBusy} onClick={() => void exportPeriodLedger("download")} className="min-h-11 rounded-xl border border-line px-1 text-xs font-semibold disabled:opacity-50">PDF</button>
            <button type="button" onClick={() => window.print()} className="min-h-11 rounded-xl border border-line px-1 text-xs font-semibold">Print</button>
          </div>
        </section>

        <section aria-label="Ledger ki aakhri entries" className="flex min-h-[320px] min-w-0 flex-col rounded-2xl border border-line bg-paper p-4 xl:min-h-0">
          <div className="mb-2 flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold">Ledger · {period === "month" ? formatMonth(month + "-01") : periodName}</h2><button type="button" onClick={() => changeTab("ledger")} className="min-h-11 shrink-0 font-semibold text-berseem underline">Poora ledger →</button></div>
          {periodLedgerQuery.isPending && <p role="status" className="py-3 text-sm text-muted">Khata record load ho raha hai…</p>}
          {periodLedgerQuery.isError && <p role="alert" className="py-3 text-sm text-udhaar">Ledger nahi khula: {friendlyError(periodLedgerQuery.error)} <button type="button" onClick={() => void periodLedgerQuery.refetch()} className="underline">Dobara koshish</button></p>}
          {periodLedgerQuery.data && <div className="min-h-0 flex-1 overflow-auto">
            {!latestPeriodEntries.length && <div className="rounded-xl border border-dashed border-line p-4 text-center">
              <p className="font-semibold">{formatMonth(month + "-01")} mein abhi ledger entry nahi.</p><Link href="/doodh/" className="mt-2 inline-flex min-h-11 items-center rounded-xl border border-line px-4 font-semibold text-berseem">+ Doodh</Link>
            </div>}
            <ul className="divide-y divide-line">
              {periodSummaryQuery.data && periodSummaryQuery.data.opening_balance !== 0 && <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 bg-ground/70 py-3 text-sm text-muted"><span className="truncate">{formatDay(periodFrom)} · {periodSummaryQuery.data.opening_balance < 0 ? "Shuru ka advance" : "Shuru ka baqaya"}</span><strong className="text-right tabular-nums">{money(Math.abs(periodSummaryQuery.data.opening_balance))}</strong><span className="text-xs">Pichli muddat ka balance</span><span className="text-right text-xs">{periodSummaryQuery.data.opening_balance < 0 ? "Advance" : "Baqi"} {money(Math.abs(periodSummaryQuery.data.opening_balance))}</span></li>}
              {latestPeriodEntries.map((line) => <li key={line.reference_id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 py-3 text-sm">
                <span className="truncate font-medium">{formatDay(line.entry_date)} · {line.detail}</span><strong className="text-right tabular-nums">{line.charge ? "+ " + money(line.charge) : line.balance_adjustment ? (line.balance_adjustment > 0 ? "+ " : "− ") + money(Math.abs(line.balance_adjustment)) : line.payment ? "− " + money(line.payment) : line.discount ? "− " + money(line.discount) : line.refund ? money(line.refund) : ""}</strong>
                <span className="text-xs text-muted">{line.litres == null ? "" : litres(line.litres)}</span><span className="text-right text-xs text-muted">Baqi {money(line.running_balance)}</span>
              </li>)}
            </ul>
          </div>}
          {periodLedgerQuery.isSuccess && !periodLedgerQuery.data?.length && !monthlyEntries.length && <p className="mt-2 text-sm text-muted">Is muddat mein koi saved entry nahi.</p>}
        </section>

        <aside className="grid content-start gap-3 xl:min-h-0 xl:overflow-y-auto">
          <section className="rounded-2xl border border-line bg-paper p-4">
            <h2 className="mb-3 font-display text-lg font-bold">Jaldi kaam</h2>
            <div className="grid grid-cols-2 gap-2">
              {c.kind !== "free" && c.kind !== "company" && <button type="button" onClick={() => openDrawer("payment")} className="flex min-h-[74px] flex-col justify-center rounded-xl bg-berseem px-3 text-left font-semibold text-white"><WalletIcon width={20} height={20} />Wusooli likhein<span className="text-xs font-normal text-white/80">Cash, bank, easypaisa</span></button>}
              {c.kind !== "free" && <button type="button" onClick={() => openDrawer("adjustment")} className="flex min-h-[74px] flex-col justify-center rounded-xl border border-line px-3 text-left font-semibold"><BackIcon width={20} height={20} />Purana khata<span className="text-xs font-normal text-muted">Pehle ka baqaya / advance</span></button>}
              {c.kind !== "company" && c.kind !== "free" ? <button type="button" onClick={() => openDrawer("rate")} className="flex min-h-[74px] flex-col justify-center rounded-xl border border-line px-3 text-left font-semibold"><ChartIcon width={20} height={20} />Rate badlein<span className="text-xs font-normal text-muted">Agli tareekh se</span></button>
                : c.kind === "company" && canManageCompany ? <button type="button" onClick={() => openDrawer("company-bill")} className="flex min-h-[74px] flex-col justify-center rounded-xl border border-line px-3 text-left font-semibold"><ReportIcon width={20} height={20} />Company bill<span className="text-xs font-normal text-muted">Parchi darj karein</span></button> : null}
              <button type="button" onClick={() => openDrawer("profile")} className="flex min-h-[74px] flex-col justify-center rounded-xl border border-line px-3 text-left font-semibold"><BookIcon width={20} height={20} />Maloomat<span className="text-xs font-normal text-muted">Naam, phone, roz ka doodh</span></button>
            </div>
          </section>
          {c.kind !== "company" && c.kind !== "free" && <section className="rounded-2xl border border-line bg-paper p-4">
            <h2 className="font-display text-lg font-bold">Doodh ka rate</h2>
            <p className="mt-2 text-xl font-extrabold">{money(rate ?? 0)} / L</p>
            {customerRates.slice(0, 3).map((item) => <p key={item.id} className="mt-1 text-xs text-muted">{formatDay(item.effective_from)}{item.effective_from > data.today ? " · Aane wala" : ""}: <strong>{money(item.rate)}</strong></p>)}
            {!customerRates.length && <p className="text-sm text-muted">Rate ka record abhi nahi.</p>}
          </section>}
          <section className="rounded-2xl border border-line bg-paper px-4 py-2">
            <button type="button" onClick={() => changeTab("changes")} className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm">
              <span>{meaningfulAudit.length} tabdeeliyan{auditItems[0] ? " · aakhri " + formatDay(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(auditItems[0].changed_at))) : ""}</span><span className="font-semibold text-berseem underline">Dekhein</span>
            </button>
          </section>
          {c.active && <p className="px-1 text-xs text-muted">Khata band karein · ⋯ menu mein</p>}
        </aside>
      </div>}

      {tab === "ledger" && <div className="grid min-h-[420px] gap-3 xl:h-full xl:min-h-0">
        <Panel title={"Khata ka ledger · " + periodName} aside={<span className="text-sm text-muted">{periodDates}</span>} className="min-h-0 overflow-hidden">
          {periodSummaryQuery.data && <dl className="mb-3 grid gap-2 text-sm sm:grid-cols-4">{[[periodSummaryQuery.data.opening_balance < 0 ? "Shuru ka advance" : "Shuru ka baqaya", money(Math.abs(periodSummaryQuery.data.opening_balance))], ["Kul doodh", litres(periodSummaryQuery.data.litres)], ["Wusooli", money(periodSummaryQuery.data.payments)], [periodSummaryQuery.data.closing_balance < 0 ? "Customer ka advance" : periodSummaryQuery.data.closing_balance > 0 ? "Aakhir ka baqaya" : "Hisaab saaf", money(Math.abs(periodSummaryQuery.data.closing_balance))]].map(([label, value]) => <div key={label} className="rounded-xl bg-ground p-2"><dt className="text-muted">{label}</dt><dd className="font-bold">{value}</dd></div>)}</dl>}
          {!validPeriod && <p role="alert" className="text-udhaar">{rangeStatus}</p>}
          {periodLedgerQuery.isPending && <p role="status" className="text-muted">Ledger load ho raha hai…</p>}
          {periodLedgerQuery.isError && <p role="alert" className="text-udhaar">Ledger nahi khula: {friendlyError(periodLedgerQuery.error)} <button type="button" onClick={() => void periodLedgerQuery.refetch()} className="underline">Dobara koshish</button></p>}
          {periodSaleReceipts.isError && <p role="alert" className="text-udhaar">Doodh ki alag entries nahi khuleen: {friendlyError(periodSaleReceipts.error)} <button type="button" onClick={() => void periodSaleReceipts.refetch()} className="min-h-11 underline">Dobara</button></p>}
          {periodLedgerQuery.data && <div className="min-h-0 overflow-auto xl:max-h-[calc(100%-120px)]">
            <table className="w-full min-w-[1050px] text-sm">
              <thead className="sticky top-0 bg-paper"><tr>{["Tareekh", "Qism", "Tafseel", "Litre", "Doodh / parchi (+)", "Wusooli (−)", "Riayat (−)", "Advance wapas (+)", "Purana Khata (+/−)", "Baqi"].map((label) => <th key={label} className="border-b border-line px-2 py-2 text-left last:text-right">{label}</th>)}</tr></thead>
              <tbody>
                {periodSummaryQuery.data && periodSummaryQuery.data.opening_balance !== 0 && <tr className="bg-ground/70 text-muted"><td className="border-b border-line px-2 py-2">{formatDay(periodFrom)}</td><td className="border-b border-line px-2 py-2">Opening</td><td className="border-b border-line px-2 py-2">{periodSummaryQuery.data.opening_balance < 0 ? "Shuru ka advance" : "Shuru ka baqaya"}</td><td className="border-b border-line px-2 py-2" colSpan={5}></td><td className="border-b border-line px-2 py-2 text-right font-bold">{money(Math.abs(periodSummaryQuery.data.opening_balance))}</td></tr>}
                {visiblePeriodLedger.map((line) => {
                const paymentEntry = data.payments.find((item) => item.id === line.reference_id && item.customer_id === c.id);
                const createdAt = paymentEntry?.created_at ?? data.deliveries.find((item) => item.id === line.reference_id)?.created_at
                  ?? data.companyBills.find((item) => item.id === line.reference_id)?.created_at;
                return <tr key={line.reference_id} className="align-top">
                  <td className="border-b border-line px-2 py-2">{formatDay(line.entry_date)}{createdAt && <time dateTime={createdAt} className="block text-xs text-muted">{ledgerTime.format(new Date(createdAt))}</time>}</td>
                  <td className="border-b border-line px-2 py-2">{line.entry_kind}</td>
                  <td className="border-b border-line px-2 py-2">{line.detail}<span className="block break-all text-xs text-muted" title={line.reference_id}>Ref {line.reference_id.slice(0, 8)}</span>
                    {periodPurchases.get(line.reference_id)?.map((receipt) => <p key={receipt.id} className="mt-1 text-xs text-muted">{milkReceiptLine(receipt)}</p>)}
                    {paymentEntry && <div className="mt-2 flex flex-wrap gap-2">
                      {paymentEntry.delivery_id ? <span className="text-xs text-muted">Naqd sale ko Doodh tabdeel karein.</span> : <>
                        {paymentEntry.company_bill_id && <span className="self-center text-xs text-muted">Company bill settlement ko badalne ke liye wajah ke sath radd karke dobara settle karein.</span>}
                        {!paymentEntry.company_bill_id && <button type="button" disabled={busy} onClick={() => { setEditingPaymentId(editingPaymentId === paymentEntry.id ? null : paymentEntry.id); setVoidPaymentId(null); }} className="min-h-10 rounded-lg border border-line px-3 text-xs font-semibold">Durust karein</button>}
                        <button type="button" disabled={busy} onClick={() => { setVoidPaymentId(voidPaymentId === paymentEntry.id ? null : paymentEntry.id); setEditingPaymentId(null); }} className="min-h-10 rounded-lg border border-udhaar px-3 text-xs font-semibold text-udhaar">Radd karein</button>
                      </>}
                    </div>}
                    {paymentEntry && editingPaymentId === paymentEntry.id && <form key={paymentEntry.id + "-" + paymentEntry.revision} onSubmit={(event) => onCorrection(event, paymentEntry.id)} className="mt-2 grid gap-2 rounded-xl bg-ground p-3 sm:grid-cols-2">
                      <label className="text-sm">Tareekh<FormattedDateInput lang="en-GB" name="date" min={c.opening_date} max={data.today} defaultValue={paymentEntry.payment_date} required className={field} /></label>
                      <label className="text-sm">Raqam<input name="amount" type="number" min="0.01" max={CUSTOMER_MONEY_MAX} step="0.01" defaultValue={paymentEntry.amount} required className={field} /></label>
                      {paymentEntry.kind !== "discount" && <><label className="text-sm">Tareeqa<select name="method" defaultValue={paymentEntry.method ?? "cash"} className={field}><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="cheque">Cheque</option></select></label><label className="text-sm">Account<select name="account" defaultValue={paymentEntry.account_id ?? ""} required className={field}><option value="" disabled>Account chunein</option>{data.accounts.filter((item) => item.active || item.id === paymentEntry.account_id).map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? "" : " (band)"}</option>)}</select></label></>}
                      <input name="reason" required placeholder="Correction ki wajah" aria-label="Correction ki wajah" className={field + " sm:col-span-2"} />
                      <button disabled={busy} className="min-h-11 rounded-xl bg-berseem font-bold text-white sm:col-span-2">Durust entry save karein</button>
                    </form>}
                    {paymentEntry && voidPaymentId === paymentEntry.id && <form onSubmit={(event) => onVoid(event, paymentEntry.id)} className="mt-2 grid gap-2 rounded-xl bg-ground p-3">
                      <p>Radd karne se customer ka baqaya badlega. Purani entry audit mein rahegi.</p><input name="reason" required placeholder="Radd karne ki wajah" aria-label="Radd karne ki wajah" className={field} /><button disabled={busy} className="min-h-11 rounded-xl bg-udhaar font-bold text-white">Entry radd karein</button>
                    </form>}
                  </td>
                  <td className="border-b border-line px-2 py-2">{line.litres == null ? "" : litres(line.litres)}</td>
                  <td className="border-b border-line px-2 py-2 tabular-nums">{line.charge ? money(line.charge) : ""}</td>
                  <td className="border-b border-line px-2 py-2 tabular-nums">{line.payment ? money(line.payment) : ""}</td>
                  <td className="border-b border-line px-2 py-2 tabular-nums">{line.discount ? money(line.discount) : ""}</td>
                  <td className="border-b border-line px-2 py-2 tabular-nums">{line.refund ? money(line.refund) : ""}</td>
                  <td className="border-b border-line px-2 py-2 tabular-nums">{line.balance_adjustment ? (line.balance_adjustment > 0 ? "+ " : "− ") + money(Math.abs(line.balance_adjustment)) : ""}</td>
                  <td className="border-b border-line px-2 py-2 text-right font-bold tabular-nums">{money(line.running_balance)}</td>
                </tr>;
              })}</tbody>
            </table>
            {!periodLedgerQuery.data.length && <p className="p-4 text-sm text-muted">Is muddat mein koi entry nahi.</p>}
          </div>}
          {periodLedgerQuery.data && periodLedgerQuery.data.length > ledgerLimit && <button type="button" onClick={() => setLedgerLimit((limit) => limit + 25)} className="mt-2 min-h-11 w-full rounded-xl border border-line font-semibold">25 aur dikhayein ({periodLedgerQuery.data.length - ledgerLimit} baqi)</button>}
          {periodLedgerQuery.data && <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={pdfBusy} onClick={() => void exportPeriodLedger("download")} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem disabled:opacity-50">Khata PDF dekhein / download</button>
            <button type="button" disabled={pdfBusy} onClick={() => void exportPeriodLedger("share")} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white disabled:opacity-50">Khata PDF share karein</button>
            <button type="button" onClick={() => window.print()} className="min-h-11 rounded-xl border border-line px-4 font-semibold">Print</button>
          </div>}
          {pdfTarget === "period" && pdfStatus && <p role={pdfStatus.startsWith("PDF nahi") ? "alert" : "status"} className="mt-2 text-sm text-berseem-deep">{pdfStatus}</p>}
        </Panel>
      </div>}

      {tab === "milk" && <div className="grid min-h-[420px] gap-3 xl:h-full xl:min-h-0">
        <Panel title={formatMonth(month + "-01") + " ka doodh register"} aside={c.kind === "company" && canManageCompany ? <button type="button" onClick={() => openDrawer("company-bill")} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white">Company bill darj karein</button> : undefined} className="min-h-0 overflow-hidden">
          {reportQuery.isPending && <p role="status" className="text-muted">Doodh register load ho raha hai…</p>}
          {reportQuery.isError && <p role="alert" className="text-udhaar">Doodh register nahi khula: {friendlyError(reportQuery.error)} <button type="button" onClick={() => void reportQuery.refetch()} className="underline">Dobara koshish</button></p>}
          <div className="min-h-0 overflow-auto xl:max-h-[calc(100%-56px)]">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="sticky top-0 bg-paper"><tr>{["Tareekh", "Tafseel", "Litre", "Raqam"].map((label) => <th key={label} className="border-b border-line px-2 py-2 text-left last:text-right">{label}</th>)}</tr></thead>
              <tbody>{visibleMonthlyEntries.map((entry) => <tr key={entry.id}><td className="border-b border-line px-2 py-2">{formatDay(entry.date)}</td><td className="border-b border-line px-2 py-2">{entry.detail}{individualMilk.get(entry.id)?.map((receipt) => <p key={receipt.id} className="mt-1 text-xs text-muted">{milkReceiptLine(receipt)}</p>)}</td><td className="border-b border-line px-2 py-2">{entry.litres == null ? "" : litres(entry.litres)}</td><td className="border-b border-line px-2 py-2 text-right">{entry.charge ? money(entry.charge) : entry.credit ? "− " + money(entry.credit) : "—"}</td></tr>)}</tbody>
            </table>
            {monthlyEntries.length > milkLimit && <button type="button" onClick={() => setMilkLimit((limit) => limit + 25)} className="mt-2 min-h-11 w-full rounded-xl border border-line font-semibold">25 aur dikhayein ({monthlyEntries.length - milkLimit} baqi)</button>}
            {!monthlyEntries.length && <div className="p-5 text-center"><p className="text-muted">Is maheene doodh ya parchi ka record nahi.</p><Link href="/doodh/" className="mt-2 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-semibold text-white">+ Doodh</Link></div>}
          </div>
          {companyBills.length > 0 && <section className="mt-3 border-t border-line pt-3"><h3 className="font-semibold">Company parchiyan</h3><ul className="divide-y divide-line text-sm">{companyBills.filter((bill) => bill.to_date.slice(0, 7) === month).map((bill) => <li key={bill.id} className="flex min-h-11 items-center justify-between gap-2"><span>{formatDay(bill.from_date)} – {formatDay(bill.to_date)} · {litres(bill.litres)}</span><strong>{money(bill.amount)}</strong></li>)}</ul></section>}
          {(c.kind === "regular" || c.kind === "contractor") && <details className="mt-3 border-t border-line pt-2">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">Doodh ki raseedein</summary>
            {saleReceipts.isPending && <p role="status">Raseedein load ho rahi hain…</p>}
            {saleReceipts.isError && <p role="alert" className="text-udhaar">{friendlyError(saleReceipts.error)} <button type="button" className="min-h-11 underline" onClick={() => void saleReceipts.refetch()}>Dobara</button></p>}
            {saleReceipts.data?.length === 0 && <p className="text-muted">Is maheene nayi sale ki raseed nahi.</p>}
            {saleReceipts.data?.map((receipt) => <KhataReceipt key={receipt.id} receipt={receipt} farm={data.settings} customerName={c.name} />)}
          </details>}
        </Panel>
      </div>}

      {tab === "payments" && <div className="grid min-h-[420px] gap-3 xl:h-full xl:min-h-0">
        <Panel title={"Wusooli aur adjustments · " + periodName} aside={c.kind !== "free" && c.kind !== "company" ? <button type="button" onClick={() => openDrawer("payment")} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white">+ Wusooli</button> : undefined} className="min-h-0 overflow-hidden">
          <div className="mb-3 flex flex-wrap gap-2">
            {c.kind !== "free" && c.kind !== "company" && <button type="button" onClick={() => openDrawer("payment")} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white">Wusooli likhein</button>}
            {c.kind === "company" && <><p className="self-center text-sm text-muted">Company ki wusooli parchi (bill) settle karke hoti hai.</p>{canManageCompany && <button type="button" disabled={!companyBills.some((bill) => bill.amount > 0 && !data.payments.some((payment) => payment.company_bill_id === bill.id))} onClick={() => {
              const nextBill = [...companyBills].sort((a, b) => b.to_date.localeCompare(a.to_date)).find((bill) => bill.amount > 0 && !data.payments.some((payment) => payment.company_bill_id === bill.id));
              if (nextBill) { setSettlementBillId(nextBill.id); setActiveDrawer("company-settlement"); }
            }} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white disabled:opacity-50">Parchi ki wusooli</button>}</>}
            {c.active && c.kind !== "free" && <button type="button" onClick={() => openDrawer("discount")} className="min-h-11 rounded-xl border border-line px-4 font-semibold">Riayat dein</button>}
          </div>
          {periodLedgerQuery.isPending && <p role="status" className="text-muted">Wusooli register load ho raha hai…</p>}
          {periodLedgerQuery.isError && <p role="alert" className="text-udhaar">Wusooli register nahi khula: {friendlyError(periodLedgerQuery.error)} <button type="button" onClick={() => void periodLedgerQuery.refetch()} className="underline">Dobara koshish</button></p>}
          {periodLedgerQuery.data && <div className="overflow-auto xl:max-h-[calc(100%-72px)]">
            <ul className="divide-y divide-line">{activePaymentEntries.map((line) => <li key={line.reference_id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <span className="min-w-24 text-muted">{formatDay(line.entry_date)}</span><span className="min-w-32 flex-1">{line.detail}</span><strong>{line.payment ? money(line.payment) : line.discount ? "Riayat " + money(line.discount) : line.refund ? "Advance wapas " + money(line.refund) : ""}</strong>
              {data.payments.find((item) => item.id === line.reference_id)?.kind === "payment" && <div className="flex w-full flex-wrap gap-2">
                <button type="button" disabled={pdfBusy} onClick={() => void runDocument("receipt", line.reference_id, "download")} className="min-h-11 rounded-lg border border-line px-3 font-semibold">Receipt PDF dekhein</button>
                <button type="button" disabled={pdfBusy} onClick={() => void runDocument("receipt", line.reference_id, "share")} className="min-h-11 rounded-lg border border-berseem px-3 font-semibold text-berseem">Receipt share karein</button>
                {whatsappChatUrl(c.phone, receiptMessage(data.settings, c, data.payments.find((item) => item.id === line.reference_id)!)) && <a href={whatsappChatUrl(c.phone, receiptMessage(data.settings, c, data.payments.find((item) => item.id === line.reference_id)!))!} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 font-semibold">WhatsApp chat</a>}
              </div>}
            </li>)}
            {!activePaymentEntries.length && <li className="py-4 text-muted">Is muddat mein wusooli ya adjustment nahi.</li>}</ul>
          </div>}
        </Panel>
      </div>}

      {tab === "rate" && <div className="grid min-h-[420px] gap-3 xl:h-full xl:min-h-0">
        <Panel title={c.kind === "company" ? "Company rate chart aur bills" : "Doodh ke rate"} aside={c.kind !== "free" && (c.kind !== "company" || canManageCompany) ? <button type="button" onClick={() => openDrawer("rate")} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white">{c.kind === "company" ? "Rate schedule karein" : "Rate badlein"}</button> : undefined} className="min-h-0 overflow-auto">
          {c.kind === "company" ? <div className="grid min-w-0 grid-cols-1 gap-5">
            <section className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-line bg-ground/50 p-3 sm:p-4">
              <div><h3 className="font-semibold">Company doodh ka bayan</h3><p className="text-sm text-muted">Har delivery ki mehfooz rate aur quality se hisaab; company parchi ki net raqam asal bill hai.</p></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-semibold">Shuru ki tareekh<FormattedDateInput lang="en-GB" aria-label="Company statement shuru tareekh" min={c.opening_date} max={periodTo || data.today} value={periodFrom} onChange={(event) => setCustomRange(event.target.value, periodTo)} /></label>
                <label className="text-sm font-semibold">Aakhir ki tareekh<FormattedDateInput lang="en-GB" aria-label="Company statement aakhir tareekh" min={periodFrom || c.opening_date} max={data.today} value={periodTo} onChange={(event) => setCustomRange(periodFrom, event.target.value)} /></label>
              </div>
              {!canManageCompany && <p role="status" className="text-sm text-muted">Company rate aur hisaab sirf farm owner dekh sakta hai.</p>}
              {!validPeriod && <p role="alert" className="text-sm text-udhaar">Tareekhon ki muddat durust chunein.</p>}
              {companyStatementQuery.isPending && <p role="status" className="text-sm text-muted">Company ka hisaab database se load ho raha hai…</p>}
              {companyStatementQuery.isError && <p role="alert" className="text-sm text-udhaar">Company ka hisaab nahi khula: {friendlyError(companyStatementQuery.error)} <button type="button" className="min-h-11 underline" onClick={() => void companyStatementQuery.refetch()}>Dobara koshish</button></p>}
              {companyStatement && <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg bg-paper p-3"><span className="block text-xs text-muted">Kul doodh</span><strong>{litres(companyStatement.totals.litres)}</strong></div>
                  <div className="rounded-lg bg-paper p-3"><span className="block text-xs text-muted">Ausat quality · FAT/SNF/LR</span><strong className="text-sm">{companyStatement.totals.fat == null ? "—" : companyStatement.totals.fat} / {companyStatement.totals.snf == null ? "—" : companyStatement.totals.snf} / {companyStatement.totals.lr == null ? "—" : companyStatement.totals.lr}</strong><small className="mt-1 block text-xs text-muted">Data wali miqdar: {litres(companyStatement.totals.fatCoverageLitres)} / {litres(companyStatement.totals.snfCoverageLitres)} / {litres(companyStatement.totals.lrCoverageLitres)}</small></div>
                  <div className="rounded-lg bg-paper p-3"><span className="block text-xs text-muted">Asal raqam + quality ka farq</span><strong>{money(companyStatement.totals.gross)} + {money(companyStatement.totals.qualityAdjustment)}</strong></div>
                  <div className="rounded-lg bg-paper p-3"><span className="block text-xs text-muted">Doodh ki hisabi qeemat</span><strong>{money(companyStatement.totals.calculatedNet)}</strong></div>
                  <div className="rounded-lg bg-paper p-3"><span className="block text-xs text-muted">Company parchi · net</span><strong>{money(companyStatement.totals.billNet)}</strong></div>
                  <div className="rounded-lg bg-paper p-3"><span className="block text-xs text-muted">Puri muddat ka farq</span><strong>{money(companyStatement.totals.billAdjustment)}</strong></div>
                  <div className="rounded-lg bg-paper p-3"><span className="block text-xs text-muted">Muddat ke aakhir tak wusooli</span><strong>{money(companyStatement.totals.paid)}</strong></div>
                  <div className="rounded-lg bg-paper p-3"><span className="block text-xs text-muted">Baqi</span><strong className={companyStatement.totals.outstanding ? "text-udhaar" : "text-berseem-deep"}>{money(companyStatement.totals.outstanding)}</strong></div>
                </div>
                {companyStatement.totals.missingBaseRateLitres > 0 && <p role="status" className="text-sm text-muted">{litres(companyStatement.totals.missingBaseRateLitres)} ka purana base rate nahi mila; mehfooz laagu rate se net raqam phir bhi hisab ki gayi.</p>}
                {companyStatement.totals.missingRateLitres > 0 && <p role="status" className="text-sm text-muted">{litres(companyStatement.totals.missingRateLitres)} ka laagu rate mehfooz nahi; net raqam hisab nahi ho saki.</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={!validPeriod || pdfBusy || (!companyStatement.deliveries.length && !companyStatement.bills.length)} onClick={() => void exportCompanyStatement("download")} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem disabled:opacity-50">{pdfBusy && pdfTarget === "company-statement" ? "PDF tayyar ho rahi hai…" : "PDF dekhein"}</button>
                  <button type="button" disabled={!validPeriod || pdfBusy || (!companyStatement.deliveries.length && !companyStatement.bills.length)} onClick={() => void exportCompanyStatement("share")} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white disabled:opacity-50">PDF share karein</button>
                </div>
                {companyStatement.deliveries.length > 0 && <>
                  <div className="hidden max-h-80 overflow-auto rounded-xl border border-line md:block">
                    <table className="w-full min-w-[900px] text-sm"><thead className="sticky top-0 bg-paper"><tr>{["Tareekh", "Shift", "Doodh (L)", "Quality F/S/LR", "Base rate", "Laagu rate", "Asal raqam", "Quality farq", "Hisabi net"].map((heading) => <th key={heading} className="px-2 py-2 text-left">{heading}</th>)}</tr></thead><tbody>{companyStatement.deliveries.slice(0, companyStatementLimit).map((row) => <tr key={row.id} className="border-t border-line"><td className="px-2 py-2">{formatDay(row.date)}</td><td className="px-2 py-2">{row.shift}</td><td className="px-2 py-2 text-right">{litres(row.litres)}</td><td className="px-2 py-2">{row.fat ?? "—"} / {row.snf ?? "—"} / {row.lr ?? "—"}</td><td className="px-2 py-2 text-right">{row.baseRate == null ? "—" : money(row.baseRate)}</td><td className="px-2 py-2 text-right">{row.appliedRate == null ? "—" : money(row.appliedRate)}</td><td className="px-2 py-2 text-right">{row.gross == null ? "—" : money(row.gross)}</td><td className="px-2 py-2 text-right">{row.qualityAdjustment == null ? "—" : money(row.qualityAdjustment)}</td><td className="px-2 py-2 text-right font-semibold">{row.net == null ? "—" : money(row.net)}</td></tr>)}</tbody></table>
                  </div>
                  <ul className="grid max-h-80 gap-2 overflow-auto md:hidden">{companyStatement.deliveries.slice(0, companyStatementLimit).map((row) => <li key={row.id} className="rounded-xl border border-line bg-paper p-3 text-sm"><div className="flex justify-between gap-2"><strong>{formatDay(row.date)} · {row.shift}</strong><strong>{litres(row.litres)}</strong></div><p className="mt-1 text-muted">FAT / SNF / LR: {row.fat ?? "—"} / {row.snf ?? "—"} / {row.lr ?? "—"}</p><p className="text-muted">Rate: {row.baseRate == null ? "—" : money(row.baseRate)} → {row.appliedRate == null ? "—" : money(row.appliedRate)} / L</p><p>Asal raqam {row.gross == null ? "—" : money(row.gross)} · Farq {row.qualityAdjustment == null ? "—" : money(row.qualityAdjustment)} · Net <strong>{row.net == null ? "—" : money(row.net)}</strong></p></li>)}</ul>
                  {companyStatement.deliveries.length > companyStatementLimit && <button type="button" onClick={() => setCompanyStatementLimit((limit) => limit + 25)} className="min-h-11 justify-self-start rounded-lg border border-line px-3 font-semibold">Aur deliveries dikhayein ({companyStatement.deliveries.length - companyStatementLimit})</button>}
                </>}
                {companyStatement.bills.length > 0 && <section className="grid gap-2"><h4 className="font-semibold">Company parchiyan aur wusooli</h4><ul className="divide-y divide-line rounded-xl border border-line bg-paper">{companyStatement.bills.map((bill) => <li key={bill.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><div><strong>{formatDay(bill.from)} – {formatDay(bill.to)} · {money(bill.net)}</strong><p className="text-muted">{litres(bill.litres)} · {bill.paid ? `Wusool ${money(bill.paid)}${bill.paymentDate ? ` (${formatDay(bill.paymentDate)})` : ""}` : bill.status === "zero" ? "Zero parchi" : "Abhi wasooli nahi"}{bill.account ? ` · ${bill.account}` : ""}</p><p className="text-xs text-muted">{bill.comparisonAdjustment == null ? bill.comparisonReason === "overlapping_slips" ? "Parchiyan aapas mein overlap karti hain; rate ka farq nahi dikhaya." : bill.comparisonReason === "missing_rate_history" ? "Kuch doodh ka laagu rate mojood nahi; muqabla nahi ho saka." : "Adhoori muddat; rate ka farq nahi dikhaya." : `Parchi ka farq: ${money(bill.comparisonAdjustment)}`}</p></div><span className={`rounded-full px-3 py-1 font-semibold ${bill.status === "paid" ? "bg-berseem-soft text-berseem-deep" : bill.status === "unpaid" ? "bg-udhaar/10 text-udhaar" : "bg-ground text-muted"}`}>{bill.status === "paid" ? "Wasool" : bill.status === "unpaid" ? "Baqi" : "Zero"}</span></li>)}</ul></section>}
                {!companyStatement.deliveries.length && !companyStatement.bills.length && <p className="text-sm text-muted">Is muddat mein company delivery ya slip darj nahi.</p>}
              </>}
            </section>
            <p className="text-sm text-muted">Har delivery par us din ka rate aur quality adjustment save hota hai. Company ki ledger aamdani sirf parchi se banti hai; delivery preview dobara charge nahi karti.</p>
            {!customerRates.some((item) => item.effective_from <= data.today) && <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Is company ka rate chart set nahi — hisaab (reconciliation) nahi hoga.</p>}
            {companyActionMessage && <p role="status" className="rounded-xl bg-berseem-soft p-3 text-sm text-berseem-deep">{companyActionMessage}</p>}
            {canManageCompany && <button type="button" onClick={() => openDrawer("company-reprice")} className="min-h-11 justify-self-start rounded-xl border border-berseem px-4 font-semibold text-berseem">Rate dobara lagayein</button>}
            <section><h3 className="mb-2 font-semibold">Rate schedule</h3>
              <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full min-w-[520px] text-sm"><thead className="bg-ground"><tr><th className="px-3 py-2 text-left">Laagu tareekh</th><th className="px-3 py-2 text-right">Base rate</th><th className="px-3 py-2 text-left">Quality bands</th></tr></thead><tbody>{customerRates.map((item) => {
                const bands = data.companyRateBands.filter((band) => band.rate_id === item.id);
                return <tr key={item.id} className="border-t border-line"><td className="px-3 py-3">{formatDay(item.effective_from)}{item.effective_from > data.today ? " · Aane wala" : ""}</td><td className="px-3 py-3 text-right font-semibold">{money(item.rate)}/L</td><td className="px-3 py-3">{bands.length ? bands.map((band) => `${band.metric.replace("_percent", "")} ${band.min_value}–${band.max_value}: ${band.adjustment_per_litre >= 0 ? "+" : "−"}${money(Math.abs(band.adjustment_per_litre))}/L`).join(" · ") : "Base rate"}</td></tr>;
              })}</tbody></table></div>
              {!customerRates.length && <p className="mt-2 text-sm text-muted">Abhi rate schedule nahi; company delivery se pehle rate darj karein.</p>}
            </section>
            <section><h3 className="mb-2 font-semibold">Company parchi aur settlement</h3>
              {!companyBills.length && <p className="text-sm text-muted">Abhi company bill darj nahi.</p>}
              <ul className="divide-y divide-line rounded-xl border border-line">{[...companyBills].sort((a, b) => b.to_date.localeCompare(a.to_date)).map((bill) => {
                const payment = data.payments.find((item) => item.company_bill_id === bill.id && item.kind === "payment");
                const account = data.accounts.find((item) => item.id === payment?.account_id);
                return <li key={bill.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0"><p className="font-semibold">{formatDay(bill.from_date)} – {formatDay(bill.to_date)} · {money(bill.amount)}</p><p className="text-xs text-muted">Slip: {litres(bill.litres)}{payment ? ` · Wasool ${formatDay(payment.payment_date)} · ${account?.name ?? "Account"}` : " · Abhi wasool nahi hua"}</p></div>
                  {payment ? <span className="rounded-full bg-berseem-soft px-3 py-1 text-sm font-semibold text-berseem-deep">Wasool</span>
                    : bill.amount > 0 && canManageCompany ? <button type="button" onClick={() => { setSettlementBillId(bill.id); setActiveDrawer("company-settlement"); }} className="min-h-11 rounded-xl border border-berseem px-3 font-semibold text-berseem">Raqam wasool karein</button>
                      : <span className="text-sm text-muted">Zero bill</span>}
                </li>;
              })}</ul>
            </section>
          </div> : c.kind === "free" ? <p className="text-muted">Muft customer ke liye doodh ka rate lagu nahi.</p> : <><p className="mb-3 text-sm text-muted">Rate ki tareekh chunein. Saved doodh entries ke darmiyan purana rate nahi badal sakte; agle din ka rate pehle se schedule kar sakte hain.</p>
            <p className="mb-3 text-2xl font-bold">{money(rate ?? 0)} / L</p><button type="button" onClick={() => openDrawer("rate")} className="mb-3 min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem">Rate schedule karein</button>
            <table className="w-full max-w-3xl text-sm"><thead><tr><th className="border-b border-line py-2 text-left">Laagu tareekh</th><th className="border-b border-line py-2 text-right">Rate</th></tr></thead><tbody>{customerRates.map((item) => <tr key={item.id}><td className="border-b border-line py-3">{formatDay(item.effective_from)}{item.effective_from > data.today ? " · Aane wala" : ""}</td><td className="border-b border-line py-3 text-right font-semibold">{money(item.rate)}/L</td></tr>)}</tbody></table>
            {!customerRates.length && <p className="mt-3 text-muted">Rate ka record abhi nahi.</p>}</>}
        </Panel>
      </div>}

      {tab === "changes" && <div className="grid min-h-[420px] gap-3 xl:h-full xl:min-h-0">
        <Panel title="Wusooli ki tabdeeliyan" aside={<label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={!hideUnchanged} onChange={(event) => setHideUnchanged(!event.target.checked)} />Bina farq wali tabdeeliyan bhi dikhayein</label>} className="min-h-0 overflow-auto">
          <p className="mb-3 text-sm text-muted">{meaningfulAudit.length} asli amount tabdeeliyan · poori audit history Settings ke data export mein hai.</p>
          {auditQuery.isPending && <p role="status" className="text-muted">History load ho rahi hai…</p>}
          {auditQuery.isError && <p role="alert" className="text-udhaar">History nahi khuli: {friendlyError(auditQuery.error)} <button type="button" onClick={() => void auditQuery.refetch()} className="underline">Dobara koshish</button></p>}
          {auditQuery.data && <ul className="divide-y divide-line">{visibleAudit.map((item) => {
            const before = item.before_row && typeof item.before_row === "object" && !Array.isArray(item.before_row) ? item.before_row as Record<string, unknown> : {};
            const after = item.after_row && typeof item.after_row === "object" && !Array.isArray(item.after_row) ? item.after_row as Record<string, unknown> : {};
            const oldDate = typeof before.payment_date === "string" ? before.payment_date : "";
            const newDate = typeof after.payment_date === "string" ? after.payment_date : "";
            const oldAccount = data.accounts.find((account) => account.id === before.account_id)?.name ?? "Account";
            const newAccount = data.accounts.find((account) => account.id === after.account_id)?.name ?? "Account";
            const changedAt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(item.changed_at));
            return <li key={item.id} className="py-3 text-sm"><p className="font-semibold">{changedAt} · {item.action === "delete" ? "Radd" : "Durust"} · {money(Number(before.amount ?? 0))}{item.action === "update" ? " → " + money(Number(after.amount ?? 0)) : ""}</p>
              {item.action === "update" && oldDate !== newDate && <p className="text-muted">Tareekh: {formatDay(oldDate)} → {formatDay(newDate)}</p>}
              {item.action === "update" && before.account_id !== after.account_id && <p className="text-muted">Account: {oldAccount} → {newAccount}</p>}
              {item.action === "update" && before.method !== after.method && <p className="text-muted">Tareeqa: {String(before.method ?? "—")} → {String(after.method ?? "—")}</p>}
              <p className="text-muted">Wajah: {item.reason}</p>
            </li>;
          })}
          {!visibleAudit.length && <li className="py-3 text-sm text-muted">{hideUnchanged && auditItems.length ? "Raqam mein koi tabdeeli nahi. Toggle se baqi audit entries dekhein." : "Abhi koi tabdeeli nahi."}</li>}</ul>}
        </Panel>
      </div>}
    </section>

    {success && <p role="status" className="shrink-0 text-sm text-berseem-deep">{success}{recentReceipt && phone && <button type="button" onClick={() => void runDocument("receipt", recentReceipt.id, "share", recentReceipt)} className="ml-2 min-h-11 rounded-lg px-2 font-semibold underline">Raseed WhatsApp karein</button>}{recentReceipt && !phone && <button type="button" onClick={() => openDrawer("profile")} className="ml-2 min-h-11 rounded-lg px-2 font-semibold underline">Phone darj karein</button>}</p>}
    {periodLedgerSyncWarning && <p role="status" className="shrink-0 text-sm text-udhaar">{periodLedgerSyncWarning} <button type="button" onClick={() => void periodLedgerQuery.refetch()} className="underline">Dobara load karein</button></p>}
    {pdfTarget && pdfStatus && <p role={pdfStatus.startsWith("PDF nahi") ? "alert" : "status"} className="shrink-0 text-sm text-berseem-deep">{pdfStatus}</p>}

    {activeDrawer === "payment" && c.kind !== "company" && <CustomerActionDrawer title="Wusooli likhein" onClose={() => setActiveDrawer(null)}
      footer={(close) => drawerFooter("customer-payment-form", "Wusooli save karein", close, !activeAccounts.length)}>
      <p className="mb-4 text-sm text-muted">{c.name} · Abhi baqi <strong className={balance > 0 ? "text-udhaar" : "text-berseem-deep"}>{money(balance)}</strong></p>
      <form id="customer-payment-form" onSubmit={onPayment} className="grid gap-4">
        <div className="grid gap-1">
          <label htmlFor="customer-payment-amount" className="text-sm font-semibold">Raqam</label>
          <div className={`flex min-h-[62px] items-center rounded-xl border px-3 transition focus-within:border-berseem-deep focus-within:ring-2 focus-within:ring-berseem/20 ${paymentAmountError ? "border-udhaar" : "border-berseem"}`}>
            <span aria-hidden="true" className="text-muted">Rs</span>
            <input id="customer-payment-amount" name="amount" type="text" inputMode="decimal" pattern="[0-9]+([.][0-9]{0,2})?" required value={paymentAmount}
              aria-invalid={paymentAmountError ? "true" : undefined} aria-describedby={paymentAmountError ? "customer-payment-amount-error" : undefined}
              onInvalid={(event) => { event.preventDefault(); setPaymentAmountError(customerPaymentAmountError(event.currentTarget)); }}
              onChange={(event) => {
                setPaymentAmount(event.currentTarget.value);
                setPaymentAmountError(event.currentTarget.value
                  ? customerPaymentAmountError(event.currentTarget)
                  : "");
              }}
              className="min-w-0 flex-1 border-0 bg-transparent px-2 text-2xl font-bold outline-none focus-visible:outline-none focus-visible:outline-offset-0" />
          </div>
          {paymentAmountError && <p id="customer-payment-amount-error" role="alert" className="text-sm text-udhaar">{paymentAmountError}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setPaymentAmount(Math.max(0, balance).toFixed(2)); setPaymentAmountError(""); }} disabled={balance <= 0} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-50">Poora baqaya</button>
          <button type="button" onClick={() => { setPaymentAmount(Math.max(0, report?.balance ?? report?.amount ?? 0).toFixed(2)); setPaymentAmountError(""); }} disabled={!report} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-50">Is maheene ka bill</button>
          <button type="button" onClick={() => { setPaymentAmount(""); setPaymentAmountError(""); document.querySelector<HTMLInputElement>("#customer-payment-form input[name=amount]")?.focus(); }} className="min-h-11 rounded-xl border border-line px-3 text-sm font-semibold">Apni raqam</button>
        </div>
        <fieldset><legend className="mb-2 text-sm font-semibold">Tareeqa</legend><div className="flex flex-wrap gap-2">
          {[["cash", "Cash"], ["bank", "Bank"], ["easypaisa", "Easypaisa"], ["jazzcash", "JazzCash"], ["cheque", "Cheque"]].map(([value, label]) => <button key={value} type="button" aria-pressed={paymentMethod === value} onClick={() => setPaymentMethod(value)} className={"min-h-11 rounded-xl border px-3 text-sm font-semibold " + (paymentMethod === value ? "border-berseem bg-berseem-soft text-berseem-deep" : "border-line")}>{label}</button>)}
        </div><input type="hidden" name="method" value={paymentMethod} /></fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Kis account mein<select name="account" required defaultValue="" className={field}><option value="" disabled>Account chunein</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <label className="text-sm font-semibold">Tareekh<FormattedDateInput lang="en-GB" name="date" min={c.opening_date} max={data.today} defaultValue={data.today} required className={field} /></label>
        </div>
        <label className="text-sm font-semibold">Note (marzi)<input name="note" maxLength={500} placeholder="Misal: Nov ka bill" className={field} /></label>
        <div className="rounded-xl bg-ground p-3 text-sm"><div className="flex justify-between gap-2"><span>Abhi baqi</span><span>{money(balance)}</span></div><div className="flex justify-between gap-2"><span>Wusooli</span><span>− {money(Number(paymentAmount) || 0)}</span></div><div className="mt-2 flex justify-between gap-2 border-t border-line pt-2 font-bold"><span>Save ke baad baqi</span><span className={(balance - (Number(paymentAmount) || 0)) > 0 ? "text-udhaar" : "text-berseem-deep"}>{money(balance - (Number(paymentAmount) || 0))}</span></div></div>
        {!activeAccounts.length && <p className="text-sm text-udhaar">Pehle Settings mein active account banayein.</p>}
      </form>
    </CustomerActionDrawer>}

    {activeDrawer === "adjustment" && <CustomerActionDrawer title="Purana Khata darj karein" onClose={() => setActiveDrawer(null)} footer={(close) => drawerFooter("customer-adjustment-form", "Purana Khata save karein", close)}>
      <p className="mb-4 text-sm text-muted">Pehle se mojood baqaya ya advance darj karein. Galla ya aamdani nahi badlegi. <span title="Yeh entry har aane wale balance mein shamil rahegi.">ⓘ</span></p>
      {!c.active ? <p className="text-sm text-muted">Band Khata mein nayi entry se pehle Khata dobara chalu karein.</p> : <form id="customer-adjustment-form" onSubmit={onBalanceAdjustment} className="grid gap-3">
        <label className="text-sm font-semibold">Kis taraf ka purana hisaab?<select name="direction" defaultValue="due" className={field}><option value="due">Customer se lena hai (baqaya)</option><option value="advance">Customer ka advance dena hai</option></select></label>
        <label className="text-sm font-semibold">Raqam (Rs)<input name="amount" type="number" min="0.01" max={CUSTOMER_MONEY_MAX} step="0.01" required placeholder="Misal: 2500" className={field} /></label>
        <label className="text-sm font-semibold">Purane hisaab ki tareekh<FormattedDateInput lang="en-GB" name="date" min={c.opening_date} max={data.today} defaultValue={data.today} required className={field} /></label>
        <label className="text-sm font-semibold">Wajah / tafseel<input name="reason" required minLength={3} maxLength={500} placeholder="Misal: app se pehle ka baqaya" className={field} /></label>
        {periodLedgerSyncWarning && <p role="status" className="text-sm text-udhaar">{periodLedgerSyncWarning}</p>}
      </form>}
    </CustomerActionDrawer>}

    {activeDrawer === "rate" && <CustomerActionDrawer title={c.kind === "company" ? "Company rate schedule karein" : "Doodh ka rate badlein"} onClose={() => setActiveDrawer(null)} footer={(close) => drawerFooter("customer-rate-form", "Rate save karein", close)}>
      <p className="mb-4 text-sm text-muted">Saved delivery ka rate snapshot mehfooz rehta hai. Rate ki nayi tareekh par agla schedule shuru hoga.</p>
      <form id="customer-rate-form" onSubmit={onRate} className="grid gap-3">
        <label className="text-sm font-semibold">Naya rate (Rs/L)<input name="rate" type="number" min="0.01" max={c.kind === "company" ? 1000000 : CUSTOMER_RATE_MAX} step="0.01" value={rateValue} onChange={(event) => setRateValue(event.target.value)} required className={field} /></label>
        <label className="text-sm font-semibold">Laagu tareekh<FormattedDateInput lang="en-GB" name="date" min={c.opening_date} max={addDays(data.today, 365)} value={rateEffectiveDate} onChange={(event) => {
          const nextDate = event.target.value;
          setRateEffectiveDate(nextDate);
          const exact = data.rates.find((item) => item.customer_id === c.id && item.effective_from === nextDate);
          setRateValue(String(exact?.rate ?? (customerRate(data, c.id, nextDate) || data.settings.default_milk_rate)));
        }} required className={field} /></label>
        {c.kind === "company" && <CompanyRateBandFields key={selectedCompanyRate?.id ?? rateEffectiveDate} initialBands={selectedCompanyBands} hasExisting={Boolean(selectedCompanyRate)} />}
      </form>
    </CustomerActionDrawer>}

    {activeDrawer === "company-reprice" && <CustomerActionDrawer title="Company delivery ka rate dobara lagayein" onClose={() => setActiveDrawer(null)} footer={(close) => drawerFooter("company-reprice-form", "Rate dobara lagayein", close)}>
      <p className="mb-4 text-sm text-muted">Is se chuni hui tareekhon ki company deliveries par mojooda chart aur shift quality dobara lagu hogi. Settled bill ya band mahine ki delivery nahi badlegi.</p>
      <form id="company-reprice-form" onSubmit={onCompanyReprice} className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">Shuru ki tareekh<FormattedDateInput lang="en-GB" name="from" min={c.opening_date} max={repriceTo} value={repriceFrom} onChange={(event) => setRepriceFrom(event.target.value)} required className={field} /></label>
          <label className="text-sm font-semibold">Aakhir ki tareekh<FormattedDateInput lang="en-GB" name="to" min={repriceFrom} max={data.today} value={repriceTo} onChange={(event) => setRepriceTo(event.target.value)} required className={field} /></label></div>
        <p role="status" className="rounded-xl bg-ground p-3 text-sm">Is range mein {data.deliveries.filter((row) => row.customer_id === c.id && row.delivery_date >= repriceFrom && row.delivery_date <= repriceTo).length} deliveries check hongi. Sirf badli hui rate ya quality snapshots save honge.</p>
        <label className="text-sm font-semibold">Wajah (kam az kam 3 harf)<textarea name="reason" minLength={3} maxLength={500} required className={`${field} min-h-24 py-2`} placeholder="Misal: shift ki quality baad mein darj hui" /></label>
      </form>
    </CustomerActionDrawer>}

    {activeDrawer === "profile" && <CustomerActionDrawer title="Customer ki maloomat" onClose={() => setActiveDrawer(null)} footer={(close) => drawerFooter("customer-profile-form", "Maloomat save karein", close)}>
      <form id="customer-profile-form" onSubmit={onProfile} className="grid gap-3">
        <label className="text-sm font-semibold">Naam<input name="name" required defaultValue={c.name} className={field} /></label>
        <label className="text-sm font-semibold">Phone<input name="phone" type="tel" defaultValue={c.phone ?? ""} placeholder="03xxxxxxxxx (optional)" className={field} /></label>
        <div className="grid gap-2 sm:grid-cols-2"><label className="text-sm font-semibold">Subah (L)<input name="morning" type="number" min="0" max="5000" step="0.01" defaultValue={c.default_morning || ""} placeholder="Khali = 0" className={field} /></label>{noonEnabledOn(data.today, data.milkShiftConfig) ? <label className="text-sm font-semibold">Dopehr (L)<input name="noon" type="number" min="0" max="5000" step="0.01" defaultValue={c.default_noon || ""} placeholder="Khali = 0" className={field} /></label> : <input type="hidden" name="noon" value={c.default_noon} />}<label className="text-sm font-semibold">Shaam (L)<input name="evening" type="number" min="0" max="5000" step="0.01" defaultValue={c.default_evening || ""} placeholder="Khali = 0" className={field} /></label></div>
        {c.kind === "free" && <label className="text-sm font-semibold">Muft doodh ki wajah<select name="freeReason" defaultValue={c.free_reason ?? "other"} required className={field}>{Object.entries(freeReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
        <input name="active" type="hidden" value={c.active ? "on" : ""} />
        <p className="text-xs text-muted">Qism ya purana baqaya yahan nahi badalta. Khata band karne ka option ⋯ mein hai.</p>
      </form>
    </CustomerActionDrawer>}

    {activeDrawer === "discount" && <CustomerActionDrawer title="Riayat dein" onClose={() => setActiveDrawer(null)} footer={(close) => drawerFooter("customer-discount-form", "Riayat save karein", close)}>
      <p className="mb-4 text-sm text-muted">Riayat customer ka baqaya kam karti hai; galla mein paisa nahi aata.</p>
      <form id="customer-discount-form" onSubmit={onDiscount} className="grid gap-3">
        <label className="text-sm font-semibold">Raqam (Rs)<input name="amount" type="number" min="0.01" max={CUSTOMER_MONEY_MAX} step="0.01" required className={field} /></label>
        <label className="text-sm font-semibold">Tareekh<FormattedDateInput lang="en-GB" name="date" min={c.opening_date} max={data.today} defaultValue={data.today} required className={field} /></label>
        <label className="text-sm font-semibold">Wajah<input name="reason" required minLength={3} maxLength={500} placeholder="Riayat ki wajah" className={field} /></label>
      </form>
    </CustomerActionDrawer>}

    {activeDrawer === "company-bill" && <CustomerActionDrawer title="Company bill darj karein" onClose={() => setActiveDrawer(null)} footer={(close) => drawerFooter("customer-company-bill-form", "Bill save karein", close)}>
      <form id="customer-company-bill-form" onSubmit={onCompanyBill} className="grid gap-3">
        <label className="text-sm font-semibold">Shuru<FormattedDateInput lang="en-GB" name="from" min={c.opening_date} max={data.today} required defaultValue={c.opening_date > month + "-01" ? c.opening_date : month + "-01"} className={field} /></label>
        <label className="text-sm font-semibold">Khatam<FormattedDateInput lang="en-GB" name="to" min={c.opening_date} max={data.today} required defaultValue={data.today} className={field} /></label>
        <label className="text-sm font-semibold">Slip litres<input name="litres" type="number" min="0" step="0.01" required className={field} /></label>
        <label className="text-sm font-semibold">Bill (Rs)<input name="amount" type="number" min="0" max={CUSTOMER_MONEY_MAX} step="0.01" required className={field} /></label>
      </form>
    </CustomerActionDrawer>}

    {activeDrawer === "company-settlement" && <CustomerActionDrawer title="Company bill wasool karein" onClose={() => setActiveDrawer(null)} footer={(close) => drawerFooter("company-settlement-form", "Wusooli darj karein", close)}>
      {(() => {
        const bill = companyBills.find((item) => item.id === settlementBillId);
        const options = data.accounts.filter((item) => item.active && ["cash", "bank"].includes(item.kind));
        return bill ? <form id="company-settlement-form" onSubmit={onCompanySettlement} className="grid gap-3">
          <p className="rounded-xl bg-ground p-3 text-sm">Parchi raqam: <strong>{money(bill.amount)}</strong><br />{formatDay(bill.from_date)} – {formatDay(bill.to_date)}</p>
          <label className="text-sm font-semibold">Wusooli ki tareekh<FormattedDateInput lang="en-GB" name="date" min={bill.to_date} max={data.today} defaultValue={data.today} required className={field} /></label>
          <label className="text-sm font-semibold">Kis account mein<select name="account" required defaultValue="" className={field}><option value="">Cash ya bank account chunein</option>{options.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.kind === "cash" ? "Cash" : "Bank"}</option>)}</select></label>
          <p className="text-xs text-muted">Puri bill raqam isi account mein ek martaba darj hogi. Ghalti ho to pehle audit wajah ke sath payment radd karein.</p>
        </form> : <p role="alert" className="text-udhaar">Company bill nahi mila. Page refresh karke dobara kholein.</p>;
      })()}
    </CustomerActionDrawer>}

    {activeDrawer === "pdf-no-phone" && <CustomerActionDrawer title="Customer ka phone nahi" onClose={() => setActiveDrawer(null)} footer={(close) => <button type="button" onClick={close} className="min-h-11 w-full rounded-xl border border-line font-semibold">Wapas</button>}>
      <p className="mb-4 text-sm text-muted">Phone darj karein ya bill ki PDF share karein.</p>
      <div className="grid gap-2">
        <button type="button" disabled={!report || pdfBusy} onClick={() => { setActiveDrawer(null); void runDocument("bill", null, "share"); }} className="min-h-11 rounded-xl bg-berseem px-4 font-semibold text-white disabled:opacity-50">Bill PDF share karein</button>
        <button type="button" onClick={() => setActiveDrawer("profile")} className="min-h-11 rounded-xl border border-berseem px-4 font-semibold text-berseem">Phone darj karein</button>
      </div>
    </CustomerActionDrawer>}

    {closePending && c.active && <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="khata-close-title" className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-paper p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3"><h2 id="khata-close-title" className="font-display text-xl font-bold">Khata band karein · {closeStep === 1 ? "1/2" : "2/2"}</h2><button type="button" aria-label="Khata band modal band karein" onClick={cancelClosing} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line"><CloseIcon /></button></div>
        {closeStep === 1 && <><p className="my-3 text-sm text-muted">Saved ledger ka aakhri hisaab record hoga. Purani doodh aur wusooli entries mehfooz rahengi.</p>
          <form onSubmit={onCloseKhata} onInput={() => setCloseDirty(true)} onChange={() => setCloseDirty(true)} className="mt-3 grid gap-3 sm:grid-cols-2">
            {balance > 0 && <label className="text-sm font-semibold">Aakhri tareeqa<select name="action" value={settlementAction} onChange={(event) => { setSettlementAction(event.target.value as "payment" | "discount"); setCloseDirty(true); }} className={field}><option value="payment">Wusooli le kar band karein</option><option value="discount">Riayat likh kar band karein</option></select></label>}
            {balance < 0 && <p className="rounded-xl bg-ground p-3 text-sm sm:col-span-2">Customer ka {money(-balance)} advance wapas record hoga.</p>}
            {balance === 0 && <p className="rounded-xl bg-ground p-3 text-sm sm:col-span-2">Hisaab saaf hai; sirf wajah likhein.</p>}
            {balance !== 0 && <p className="rounded-xl bg-ground p-3 text-sm font-semibold sm:col-span-2">Aakhri raqam: {money(Math.abs(balance))}</p>}
            {(balance < 0 || (balance > 0 && settlementAction === "payment")) && <><label className="text-sm font-semibold">Tareeqa<select name="method" aria-label="Aakhri tareeqa account" defaultValue="cash" className={field}><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="cheque">Cheque</option></select></label><label className="text-sm font-semibold">Account<select name="account" aria-label="Aakhri account" required defaultValue="" className={field}><option value="" disabled>Account chunein</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label></>}
            <label className="text-sm font-semibold">Band karne ki tareekh<FormattedDateInput lang="en-GB" name="date" min={c.opening_date} max={data.today} defaultValue={data.today} required className={field} /></label>
            <label className="text-sm font-semibold">Wajah<input name="reason" required minLength={3} maxLength={500} placeholder="Misal: customer ka Khata mukammal ho gaya" className={field} /></label>
            <button disabled={busy || ((balance < 0 || (balance > 0 && settlementAction === "payment")) && !activeAccounts.length)} className="min-h-11 rounded-xl bg-udhaar px-4 font-bold text-white disabled:opacity-50 sm:col-span-2">Agay barhein</button>
          </form>
        </>}
        {closeStep === 2 && pendingSettlement && <div className="mt-4">
          <p className="text-sm text-muted">{pendingSettlement.action === "payment" ? money(balance) + " wusooli le kar Khata band hoga." : pendingSettlement.action === "discount" ? money(balance) + " ki riayat record hogi; Galla mein paisa nahi aayega." : pendingSettlement.action === "refund" ? money(-balance) + " advance wapas hoga aur Galla se niklega." : "Hisaab saaf hai; Khata band hoga."}</p>
          <dl className="my-4 divide-y divide-line rounded-xl bg-ground px-3"><div className="flex justify-between gap-3 py-2"><dt>Tareekh</dt><dd>{formatDay(pendingSettlement.date)}</dd></div><div className="flex justify-between gap-3 py-2"><dt>Wajah</dt><dd className="text-right">{pendingSettlement.reason}</dd></div></dl>
          <label className="flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" checked={closeAcknowledged} onChange={(event) => setCloseAcknowledged(event.target.checked)} />Main samajhta hoon</label>
          <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={() => setCloseStep(1)} className="min-h-11 rounded-xl border border-line font-semibold">Wapas ja kar badlein</button><button type="button" disabled={!closeAcknowledged || busy} onClick={closeKhata} className="min-h-11 rounded-xl bg-udhaar px-2 font-bold text-white disabled:opacity-50">{pendingSettlement.action === "refund" ? "Advance wapas karke band karein" : "Aakhri hisaab save karein"}</button></div>
        </div>}
        {closureQuery.data?.length ? <ul className="mt-4 divide-y divide-line border-t border-line text-sm"><li className="py-2 font-semibold">Pichle band Khata records</li>{closureQuery.data.map((closure) => <li key={closure.id} className="py-2">{formatDay(closure.closed_date)} · {closure.settlement_kind === "payment" ? "Wusooli" : closure.settlement_kind === "discount" ? "Riayat" : closure.settlement_kind === "refund" ? "Advance wapas" : "Hisaab saaf"}{closure.amount ? " · " + money(closure.amount) : ""} · {closure.reason}{closure.reopened_at ? " · dobara chalu" : ""}</li>)}</ul> : null}
      </section>
    </div>}
  </div>;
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
        <label className="text-sm text-muted">Doodh ka rate (Rs/L) · Settings se<input name="rate" type="number" min="0.01" max={CUSTOMER_RATE_MAX} step="0.01" defaultValue={data.settings.default_milk_rate} placeholder="Rate Rs/L" disabled={kind === "company" || kind === "free"} className={field} /></label>
        <input name="morning" type="number" min="0" max="5000" step="0.01" placeholder="Subah L (khali = 0)" aria-label="Subah litres" className={field} />
        {noonEnabledOn(data.today, data.milkShiftConfig) && <input name="noon" type="number" min="0" max="5000" step="0.01" placeholder="Dopehr L (khali = 0)" aria-label="Dopehr litres" className={field} />}
        <input name="evening" type="number" min="0" max="5000" step="0.01" placeholder="Shaam L (khali = 0)" aria-label="Shaam litres" className={field} />
        <label className="text-sm text-muted">Pichla baqaya (Rs)<input name="openingBalance" type="number" min={-CUSTOMER_MONEY_MAX} max={CUSTOMER_MONEY_MAX} step="0.01" placeholder="Khali = 0; advance ke liye - raqam" aria-label="Pichla baqaya" disabled={kind === "cash" || kind === "free"} className={field} /><span className="text-xs">Positive = lena hai; negative = customer ka advance.</span></label>
        <label className="text-sm text-muted">Pichla hisaab kis tareekh se?<FormattedDateInput name="openingDate" max={data.today} defaultValue={data.today} required className={field} /></label>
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
  const save: Save = async (action, message, refreshLedger = false) => {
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
        await queryClient.invalidateQueries({ queryKey: ["company-statement"] });
        await queryClient.invalidateQueries({ queryKey: ["customer-report"] });
        if (refreshLedger) {
          await queryClient.invalidateQueries({ queryKey: ["customer-period-ledger", id] });
          await queryClient.invalidateQueries({ queryKey: ["customer-period-ledger-summary", id] });
        }
        await queryClient.invalidateQueries({ queryKey: ["payment-audit"] });
        await queryClient.invalidateQueries({ queryKey: ["galla"] });
        await queryClient.invalidateQueries({ queryKey: ["khata-balance"] });
        await queryClient.invalidateQueries({ queryKey: ["khata-collections"] });
        await queryClient.invalidateQueries({ queryKey: ["dashboard-transactions"] });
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
      ? <CustomerDetail data={data} customer={customer} save={save} busy={busy} success={success}
        initialFrom={searchParams.get("from") ?? undefined} initialTo={searchParams.get("to") ?? undefined}
        initialTab={(["summary", "ledger", "milk", "payments", "rate", "changes"].includes(searchParams.get("tab") ?? "") ? searchParams.get("tab") : undefined) as CustomerTab | undefined}
        initialPeriod={(["day", "week", "month", "year", "all"].includes(searchParams.get("period") ?? "") ? searchParams.get("period") : undefined) as CustomerPeriod | undefined}
        initialMonth={searchParams.get("month") ?? undefined} />
      : <CustomerList data={data} save={save} busy={busy} success={success} />}
    {error && <SaveErrorDialog error={error} onClose={() => setError("")} />}
  </>;
}
