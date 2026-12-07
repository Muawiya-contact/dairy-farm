"use client";

import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { getAccounts } from "@/lib/accounts";
import { friendlyError } from "@/lib/errors";
import { amount, money, shortDate } from "@/lib/farm-data";
import { addDays, formatMonth } from "@/lib/dates";
import { getAccountBalanceOn, getAccountEntries, getAccountMonth, getAutomaticCashPaymentIds, getCashCounts,
  getGallaToday, monthBounds, recordCashCount, recordTransfer } from "@/lib/galla";
import { parseCashCount, parseTransfer } from "@/lib/galla-forms";
import { buildAccountLedger, groupAutomaticCashReceipts, type DisplayLedgerRow } from "@/lib/galla-ledger";
import { Body, PageHeader, Panel } from "./ui";
import { FarmLoading } from "./FarmDashboard";
import { DateFormatHint } from "./DateFormatHint";
import { getGallaDailyClosing } from "@/lib/owner-account-report";
import { SaveErrorDialog } from "./SaveErrorDialog";
import { BankIcon, BookIcon, BoxesIcon, ChartIcon, CoinsIcon, PeopleIcon, PlusIcon, WalletIcon } from "./icons";

const field = "min-h-11 w-full rounded-xl border border-line bg-paper px-3";
type Pending = { id: string; signature: string };
type GallaSection = "overview" | "collections" | "expenses" | "owner" | "salary" | "accounts" | "transfer" | "ledger" | "reports" | "closing";
const personBalance = (name: string, value: number) => value < 0
  ? `${name} ne farm par ${money(-value)} zyada lagaye`
  : `${name} ke paas farm ke ${money(value)} hain`;

export default function FarmGalla() {
  const qc = useQueryClient();
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [selectedCountDate, setSelectedCountDate] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const transferPending = useRef<Pending | null>(null);
  const ownerTransferPending = useRef<Pending | null>(null);
  const countPending = useRef<Pending | null>(null);
  const [ownerDirection, setOwnerDirection] = useState<"withdrawal" | "deposit">("withdrawal");
  const [selectedClosingDate, setSelectedClosingDate] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [section, setSection] = useState<GallaSection>("overview");
  const meta = useQuery({ queryKey: ["galla", "meta"], queryFn: async () => {
    const [today, accounts] = await Promise.all([getGallaToday(), getAccounts()]);
    return { today, accounts };
  } });
  const today = meta.data?.today ?? "";
  const accounts = meta.data?.accounts ?? [];
  const month = selectedMonth || today.slice(0, 7);
  const accountId = selectedAccountId || accounts.find((account) => account.is_farm_cash)?.id || accounts[0]?.id || "";
  const countDate = selectedCountDate || (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    ? month === today.slice(0, 7) ? today : addDays(monthBounds(month).end, -1)
    : "");
  const activeAccounts = accounts.filter((account) => account.active);
  const farmCash = accounts.find((account) => account.is_farm_cash);
  const ownerAccounts = accounts.filter((account) => account.active && account.is_owner);
  const closingDate = selectedClosingDate || today;
  const validClosingDate = /^\d{4}-\d{2}-\d{2}$/.test(closingDate) && closingDate <= today;
  const selected = accounts.find((account) => account.id === accountId);
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= today.slice(0, 7);
  const summary = useQuery({ queryKey: ["galla", "summary", month], queryFn: () => getAccountMonth(month), enabled: validMonth });
  const entries = useQuery({ queryKey: ["galla", "entries", accountId, month], queryFn: () => getAccountEntries(accountId, month), enabled: validMonth && !!accountId });
  const autoCashIds = useQuery({ queryKey: ["galla", "auto-cash", accountId, month], queryFn: () => getAutomaticCashPaymentIds(accountId, month), enabled: validMonth && !!accountId && selected?.kind === "cash" });
  const counts = useQuery({ queryKey: ["galla", "counts", accountId, month], queryFn: () => getCashCounts(accountId, month), enabled: validMonth && !!accountId && selected?.kind === "cash" });
  const expected = useQuery({ queryKey: ["galla", "expected", accountId, countDate], queryFn: () => getAccountBalanceOn(accountId, countDate), enabled: !!accountId && selected?.kind === "cash" && /^\d{4}-\d{2}-\d{2}$/.test(countDate) && countDate <= today });
  const current = summary.data?.find((row) => row.account_id === accountId);
  const farmCashSummary = summary.data?.find((row) => row.account_id === farmCash?.id);
  const dailyClosing = useQuery({ queryKey: ["galla", "daily-closing", farmCash?.id, closingDate],
    queryFn: () => getGallaDailyClosing(farmCash!.id, closingDate), enabled: !!farmCash && validClosingDate });

  const run = async (action: () => Promise<void>, message: string): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true; setBusy(true); setError(""); setSuccess("");
    try {
      await action();
      await Promise.all([qc.invalidateQueries({ queryKey: ["galla"] }), qc.invalidateQueries({ queryKey: ["farm-data"] })]);
      void qc.invalidateQueries({ queryKey: ["owner-transfer-summary"] });
      void qc.invalidateQueries({ queryKey: ["owner-transfer-rows"] });
      setSuccess(message); return true;
    } catch (issue) { setError(friendlyError(issue)); return false; }
    finally { busyRef.current = false; setBusy(false); }
  };

  const onTransfer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void run(async () => {
      const input = parseTransfer(new FormData(form), today, accounts);
      const signature = JSON.stringify(input);
      if (transferPending.current?.signature !== signature) transferPending.current = { id: crypto.randomUUID(), signature };
      await recordTransfer(transferPending.current.id, input);
      transferPending.current = null; form.reset(); setSelectedMonth(input.date.slice(0, 7)); setSelectedAccountId(input.from); setSelectedCountDate("");
    }, "Transfer save ho gaya. Dono account ka hisaab update ho gaya.");
  };
  const onCount = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void run(async () => {
      const input = parseCashCount(new FormData(form), today, accounts);
      const signature = JSON.stringify(input);
      if (countPending.current?.signature !== signature) countPending.current = { id: crypto.randomUUID(), signature };
      await recordCashCount(countPending.current.id, input);
      countPending.current = null; form.reset(); setSelectedMonth(input.date.slice(0, 7)); setSelectedAccountId(input.accountId); setSelectedCountDate("");
    }, "Cash ginti save ho gayi. Ledger ka balance nahi badla.");
  };
  const onOwnerTransfer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void run(async () => {
      if (!farmCash?.active) throw new RangeError("Farm Galla active nahi. Settings mein account check karein.");
      const values = new FormData(form);
      const ownerAccountId = values.get("owner_account");
      if (typeof ownerAccountId !== "string" || !ownerAccounts.some((account) => account.id === ownerAccountId)) {
        throw new RangeError("Wazeh owner account chunein.");
      }
      if (typeof values.get("note") !== "string" || !values.get("note")?.toString().trim()) {
        throw new RangeError("Owner transaction ki wajah likhein.");
      }
      values.set("from", ownerDirection === "withdrawal" ? farmCash.id : ownerAccountId);
      values.set("to", ownerDirection === "withdrawal" ? ownerAccountId : farmCash.id);
      const input = parseTransfer(values, today, accounts);
      const signature = JSON.stringify(input);
      if (ownerTransferPending.current?.signature !== signature) ownerTransferPending.current = { id: crypto.randomUUID(), signature };
      await recordTransfer(ownerTransferPending.current.id, input);
      ownerTransferPending.current = null; form.reset(); setSelectedMonth(input.date.slice(0, 7)); setSelectedAccountId(farmCash.id);
      setSelectedCountDate(""); setSelectedClosingDate(input.date);
    }, ownerDirection === "withdrawal" ? "Owner ki withdrawal Farm Galla mein darj ho gayi." : "Owner ka deposit Farm Galla mein darj ho gaya.");
  };

  if (!meta.data) return <FarmLoading error={meta.error} retry={() => void meta.refetch()} />;
  const ledger = validMonth ? buildAccountLedger(entries.data ?? [], selected ?? null, month, amount(current?.opening)) : [];
  const displayLedger: DisplayLedgerRow[] = selected?.kind === "cash" && autoCashIds.data
    ? groupAutomaticCashReceipts(ledger, new Set(autoCashIds.data), amount(current?.opening))
    : ledger.map((row) => ({ ...row, key: `${row.entry_kind}-${row.ref_id}` }));
  const endingBalance = ledger.length ? ledger[ledger.length - 1].running : amount(current?.opening);
  const latestCount = counts.data?.[0];
  const overviewRows = displayLedger.slice(-5).reverse();
  const farmBalance = amount(farmCashSummary?.closing);
  const farmMoneyIn = Math.max(0, Number(farmCashSummary?.money_in ?? 0));
  const farmMoneyOut = Math.max(0, Number(farmCashSummary?.money_out ?? 0));
  const farmCashFlow = farmMoneyIn + farmMoneyOut;
  const farmIncomePercent = farmCashFlow ? (farmMoneyIn / farmCashFlow) * 100 : 100;
  const cashFlowChartBackground = `conic-gradient(#2d6a39 0 ${Math.min(100, farmIncomePercent)}%, #e53935 0 100%)`;
  const menu: { key: GallaSection; label: string; Icon: typeof WalletIcon }[] = [
    { key: "overview", label: "Khulasa", Icon: ChartIcon },
    { key: "collections", label: "Wasooliyan", Icon: CoinsIcon },
    { key: "expenses", label: "Kharchay", Icon: BoxesIcon },
    { key: "owner", label: "Owner transactions", Icon: PeopleIcon },
    { key: "salary", label: "Mulazim tankhwah", Icon: PeopleIcon },
    { key: "accounts", label: "Accounts", Icon: WalletIcon },
    { key: "transfer", label: "Transfers", Icon: BankIcon },
    { key: "ledger", label: "Mukammal register", Icon: BookIcon },
    { key: "reports", label: "Reports", Icon: ChartIcon },
    { key: "closing", label: "Rozana closing", Icon: CoinsIcon },
  ];
  const show = (...sections: GallaSection[]) => sections.includes(section);

  return <>
    <PageHeader title="Galla" sub="Farm ka tamam cash aur accounts" />
    <Body className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15.5rem]">
      <main className="min-w-0 space-y-4">
        {show("overview") && <>
          <section className="overflow-hidden rounded-2xl border border-berseem bg-gradient-to-br from-berseem-soft via-white to-[#e9f7ee] shadow-sm">
            <div className="grid gap-3 p-4 sm:p-5 2xl:grid-cols-[minmax(0,1fr)_14rem] 2xl:items-center">
              <div>
                <div className="flex items-center gap-2 text-berseem-deep"><span className="rounded-xl bg-berseem p-2 text-white"><WalletIcon width={25} height={25} /></span><h2 className="text-lg font-bold">Farm Galla balance</h2></div>
                <p className="mt-3 font-display text-3xl font-extrabold text-berseem-deep sm:text-4xl">{money(farmBalance)}</p>
                <p className="mt-2 text-sm text-muted">{farmCash?.name ?? "Farm Galla"} · {today ? `${shortDate(today)} ka ledger balance` : "Balance load ho raha hai"}</p>
                <p className="mt-1 text-xs text-muted">Yeh account ledger se aata hai; khata, doodh aur kharcha ki saved entries dobara na likhein.</p>
              </div>
              <div className="hidden h-36 rounded-2xl bg-[url('/brand/holstein-dashboard.webp')] bg-cover bg-[position:68%_center] 2xl:block" aria-label="Dairy cow" role="img" />
            </div>
            <dl className="grid border-t border-berseem/25 sm:grid-cols-3">
              <div className="p-4"><dt className="text-sm text-muted">Aaj ki wasooliyan</dt><dd className="mt-1 text-xl font-bold text-berseem-deep">{money(Number(dailyClosing.data?.money_received ?? 0))}</dd></div>
              <div className="border-t border-berseem/25 p-4 sm:border-l sm:border-t-0"><dt className="text-sm text-muted">Aaj ka kharcha</dt><dd className="mt-1 text-xl font-bold text-udhaar">{money(Number(dailyClosing.data?.money_paid ?? 0))}</dd></div>
              <div className="border-t border-berseem/25 p-4 sm:border-l sm:border-t-0"><dt className="text-sm text-muted">Aaj ki entries</dt><dd className="mt-1 text-xl font-bold">{entries.data?.filter((entry) => entry.entry_date === today).length ?? 0}</dd></div>
            </dl>
          </section>

          <section aria-label="Galla ke foran kaam" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button type="button" onClick={() => setSection("collections")} className="min-h-28 rounded-2xl border border-berseem bg-berseem-soft p-3 text-center font-bold text-ink hover:bg-[#dff2e4]"><span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-berseem text-white"><PlusIcon width={23} height={23} /></span>Nayi wasooli</button>
            <Link href="/kharcha/" className="min-h-28 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-center font-bold text-ink hover:bg-rose-100"><span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-udhaar text-white">−</span>Naya kharcha</Link>
            <button type="button" onClick={() => setSection("transfer")} className="min-h-28 rounded-2xl border border-sky-200 bg-sky-50 p-3 text-center font-bold text-ink hover:bg-sky-100"><span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-sky-700 text-white">↔</span>Transfer</button>
            <Link href="/salary/" className="min-h-28 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-center font-bold text-ink hover:bg-amber-100"><span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-amber-700 text-white">▦</span>Tankhwah</Link>
          </section>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
            <section className="overflow-hidden rounded-2xl border border-line bg-paper shadow-sm"><div className="flex items-center justify-between border-b border-line px-4 py-3"><h2 className="font-display text-lg font-bold">Haal ki entries</h2><button type="button" onClick={() => setSection("ledger")} className="min-h-10 text-sm font-bold text-berseem underline">Poora register →</button></div>
              {entries.isPending ? <p role="status" className="p-4 text-muted">Entries load ho rahi hain…</p> : entries.isError ? <p role="alert" className="p-4 text-udhaar">Entries nahi khuleen: {friendlyError(entries.error)}</p> : overviewRows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[35rem] text-left text-sm"><thead className="bg-ground text-xs text-muted"><tr><th className="px-4 py-3">Tareekh</th><th className="px-4 py-3">Tafseel</th><th className="px-4 py-3">Qism</th><th className="px-4 py-3 text-right">Raqam</th></tr></thead><tbody>{overviewRows.map((entry) => <tr key={entry.key} className="border-t border-line"><td className="px-4 py-3 text-muted">{shortDate(entry.entry_date)}</td><td className="px-4 py-3 font-medium">{entry.description}</td><td className="px-4 py-3"><span className="rounded-full bg-berseem-soft px-2 py-1 text-xs font-semibold">{amount(entry.money_out) ? "Kharcha" : "Wasooli"}</span></td><td className={`px-4 py-3 text-right font-bold ${amount(entry.money_out) ? "text-udhaar" : "text-berseem-deep"}`}>{amount(entry.money_out) ? `− ${money(entry.money_out)}` : `+ ${money(entry.money_in)}`}</td></tr>)}</tbody></table></div> : <p className="p-4 text-muted">Abhi koi account entry nahi.</p>}</section>
            <section className="rounded-2xl border border-line bg-paper p-4 shadow-sm">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold"><ChartIcon width={22} height={22} />Galla ka khulasa</h2>
              <div className="mt-4 flex items-center gap-4">
                <div
                  role="img"
                  aria-label={`Aaya ${money(farmMoneyIn)}, gaya ${money(farmMoneyOut)} ka mahana ratio. Surkh nishan gaya ko wazeh dikhata hai; saath wali raqamein asal hain.`}
                  className="relative grid h-28 w-28 shrink-0 place-items-center rounded-full"
                  style={{ background: cashFlowChartBackground }}
                >
                  {farmMoneyOut > 0 && <span data-testid="galla-expense-marker" aria-hidden="true" className="absolute right-0 top-0 h-4 w-4 rounded-full border-2 border-paper bg-udhaar shadow-sm" />}
                  <div className="grid h-20 w-20 place-items-center rounded-full bg-paper text-center">
                    <span className="text-xs text-muted">Aaya / gaya</span>
                  </div>
                </div>
                <dl className="min-w-0 flex-1 space-y-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted">Balance</dt>
                    <dd className={`whitespace-nowrap text-xs font-bold tabular-nums ${farmBalance < 0 ? "text-udhaar" : "text-berseem-deep"}`}>{money(farmBalance)}</dd>
                  </div>
                  <div className="flex justify-between gap-2"><dt>Aaya</dt><dd className="whitespace-nowrap font-bold text-berseem-deep">{money(farmCashSummary?.money_in)}</dd></div>
                  <div className="flex justify-between gap-2"><dt>Gaya</dt><dd className="whitespace-nowrap font-bold text-udhaar">{money(farmCashSummary?.money_out)}</dd></div>
                  <div>
                    <dt className="text-xs text-muted">Maheena</dt>
                    <dd className="font-semibold">{formatMonth(monthBounds(month).start)}</dd>
                  </div>
                  {farmMoneyOut > 0 && <p className="text-xs text-muted"><span className="font-semibold text-udhaar">Surkh nishan</span>: gaya. Asal raqam upar hai.</p>}
                </dl>
              </div>
            </section>
          </div>
          <section className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{[["Kul aaya", farmCashSummary?.money_in, "text-berseem-deep"], ["Kul gaya", farmCashSummary?.money_out, "text-udhaar"], ["Owner movement", Number(dailyClosing.data?.owner_deposits ?? 0) + Number(dailyClosing.data?.owner_withdrawals ?? 0), "text-ink"], ["Maujooda balance", farmBalance, "text-berseem-deep"]].map(([label, value, tone]) => <div key={String(label)} className="@container min-w-0 rounded-2xl border border-line bg-paper p-4 shadow-sm"><p className="text-sm text-muted">{label}</p><strong className={`mt-1 block max-w-full whitespace-nowrap text-[clamp(0.75rem,8cqw,1.25rem)] font-bold leading-tight tabular-nums ${tone}`}>{money(Number(value ?? 0))}</strong></div>)}</section>
        </>}

        {show("collections") && <Panel title="Nayi wasooli"><p className="text-sm text-muted">Sahi source se entry karein, taake paisa sirf aik dafa ledger mein aaye.</p><div className="mt-4 grid gap-3 sm:grid-cols-3"><Link href="/khata/" className="rounded-xl border border-line p-4 font-semibold hover:bg-berseem-soft">Customer Khata ki wasooli <span className="block pt-1 text-sm font-normal text-muted">Udhar customer ne payment di ho.</span></Link><Link href="/doodh/" className="rounded-xl border border-line p-4 font-semibold hover:bg-berseem-soft">Naqd doodh sale <span className="block pt-1 text-sm font-normal text-muted">Cash mein doodh becha ho.</span></Link><Link href="/aamdani/" className="rounded-xl border border-line p-4 font-semibold hover:bg-berseem-soft">Doosri aamdani <span className="block pt-1 text-sm font-normal text-muted">Gobar ya doosri farm income ho.</span></Link></div></Panel>}
        {show("expenses") && <Panel title="Farm kharcha"><p className="text-sm text-muted">Chara, dawa, bijli aur doosra kharcha ek hi jagah darj hota hai. Is se Farm Galla aur reports dono update hotay hain.</p><Link href="/kharcha/" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-bold text-white">Kharcha kholein</Link></Panel>}
        {show("salary") && <Panel title="Mulazim aur tankhwah"><p className="text-sm text-muted">Salary register aur payment records alag protected workflow mein rakhe gaye hain.</p><Link href="/salary/" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-bold text-white">Tankhwah kholein</Link></Panel>}
        {show("reports") && <Panel title="Financial reports"><p className="text-sm text-muted">Date aur account filters ke sath PDF/report Reports section mein banta hai.</p><Link href="/reports/" className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-bold text-white">Reports kholein</Link></Panel>}

        {show("accounts", "ledger") && <Panel title="Maheena aur account">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Maheena<input type="month" max={today.slice(0, 7)} value={month} onChange={(event) => { setSelectedMonth(event.target.value); setSelectedCountDate(""); }} className={`${field} block`} /><DateFormatHint kind="month" /></label>
          <label className="text-sm font-semibold">Account<select value={accountId} onChange={(event) => setSelectedAccountId(event.target.value)} className={field}>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}{account.active ? "" : " (band)"}</option>)}</select></label>
        </div>
        {!validMonth && <p role="alert" className="mt-2 text-udhaar">Aaj tak ka sahi maheena chunein.</p>}
        {!accounts.length && <p className="mt-2 text-muted">Settings mein pehle account banayein.</p>}
        </Panel>}
      {show("accounts") && summary.isPending && validMonth && <p role="status" className="text-muted">Galla load ho raha hai…</p>}
      {show("accounts") && summary.isError && <p role="alert" className="text-udhaar">Khulasa nahi khula: {friendlyError(summary.error)} <button type="button" onClick={() => void summary.refetch()} className="underline">Dobara koshish</button></p>}
      {show("accounts") && validMonth && summary.data && <Panel title="Account ka khulasa">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{summary.data.map((row) => <button key={row.account_id} type="button" onClick={() => setSelectedAccountId(row.account_id)} className={`rounded-xl border p-3 text-left ${row.account_id === accountId ? "border-berseem bg-berseem-soft" : "border-line"}`}>
          <span className="block font-semibold">{row.name}</span><span className="block text-xs text-muted">Shuru {money(row.opening)} · Aaya {money(row.money_in)} · Gaya {money(row.money_out)}</span>
          <strong className={row.kind === "person" ? "text-ink" : amount(row.closing) < 0 ? "text-udhaar" : "text-berseem-deep"}>{row.kind === "person" ? personBalance(row.name, amount(row.closing)) : `Baqi ${money(row.closing)}`}</strong>
        </button>)}</div>
        {!summary.data.length && <p className="text-muted">Is maheene koi account nahi mila.</p>}
        {summary.data.some((row) => row.kind !== "person" && amount(row.closing) < 0) && <p role="status" className="mt-3 text-sm text-udhaar">Kisi account ka balance manfi hai. Entry aur opening balance check karein.</p>}
      </Panel>}
      {show("closing") && <Panel title="Rozana closing aur Farm cash position">
        <div className="mb-3 max-w-xs"><label className="text-sm font-semibold">Closing ki tareekh<input type="date" max={today} value={closingDate} onChange={(event) => setSelectedClosingDate(event.target.value)} className={`${field} mt-1`} /><DateFormatHint kind="date" /></label></div>
        {!farmCash && <p role="alert" className="text-udhaar">Farm Galla account nahi mila. Settings mein accounts check karein.</p>}
        {farmCash && !validClosingDate && <p role="alert" className="text-udhaar">Aaj ya guzri hui sahi tareekh chunein.</p>}
        {farmCash && validClosingDate && dailyClosing.isPending && <p role="status" className="text-muted">Rozana closing load ho rahi hai…</p>}
        {dailyClosing.isError && <p role="alert" className="text-udhaar">Rozana closing nahi khuli: {friendlyError(dailyClosing.error)} <button onClick={() => void dailyClosing.refetch()} className="underline">Dobara koshish</button></p>}
        {dailyClosing.data && <>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-line p-3"><span className="block text-sm text-muted">Hisaab ke mutabiq closing</span><strong className="text-lg">{money(dailyClosing.data.expected_closing)}</strong></div>
            <div className="rounded-xl border border-line p-3"><span className="block text-sm text-muted">Aakhri physical cash ginti</span><strong className="text-lg">{dailyClosing.data.latest_count_id ? money(dailyClosing.data.latest_counted_amount) : "Abhi tak ginti nahi hui"}</strong>{dailyClosing.data.latest_count_date && <span className="block text-xs text-muted">{dailyClosing.data.latest_count_date}</span>}</div>
            <div className="rounded-xl border border-line p-3"><span className="block text-sm text-muted">Ginti ka farq</span><strong className={`text-lg ${amount(dailyClosing.data.latest_count_difference) ? "text-udhaar" : "text-berseem-deep"}`}>{dailyClosing.data.latest_count_id ? money(dailyClosing.data.latest_count_difference) : "—"}</strong></div>
            <div className="rounded-xl border border-line p-3"><span className="block text-sm text-muted">Ginti ki tareekh</span><strong className="text-lg">{dailyClosing.data.latest_count_date ?? "Abhi tak ginti nahi hui"}</strong></div>
          </div>
          {dailyClosing.data.latest_count_is_stale && <p role="alert" className="mt-3 text-udhaar">Is cash ginti ke baad us tareekh ka ledger badla hai. Purani ginti waise hi mehfooz hai; nayi ginti darj karein.</p>}
          {dailyClosing.data.latest_count_reason && <p className="mt-2 text-sm text-muted">Pichli ginti ki wajah: {dailyClosing.data.latest_count_reason}</p>}
          <div className="mt-4 border-t border-line pt-4"><h3 className="font-semibold">Is din ka hisaab</h3><p className="mt-1 text-xs text-muted">Aaya aur gaya total ledger se hai; transfer ki qismein neeche isi total ka hissa dikhati hain.</p>
            <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[["Shuru ka balance", dailyClosing.data.opening_balance], ["Kul paisa aaya", dailyClosing.data.money_received], ["Kul paisa gaya", dailyClosing.data.money_paid], ["Owner deposits", dailyClosing.data.owner_deposits], ["Owner withdrawals", dailyClosing.data.owner_withdrawals], ["Internal transfer in", dailyClosing.data.internal_transfers_in], ["Internal transfer out", dailyClosing.data.internal_transfers_out], ["Doosre transfer in", dailyClosing.data.other_transfers_in], ["Doosre transfer out", dailyClosing.data.other_transfers_out], ["Expected closing", dailyClosing.data.expected_closing]].map(([label, value]) => <div key={label} className="rounded-xl bg-berseem-soft/50 p-3"><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 font-semibold">{money(Number(value))}</dd></div>)}
            </dl>
          </div>
        </>}
      </Panel>}
      {show("ledger") && selected && validMonth && <Panel title={`${selected.name} ka register`}>
        <p className="mb-2 text-sm text-muted">{formatMonth(monthBounds(month).start)} · Shuru {money(current?.opening)} · {selected.kind === "person" ? personBalance(selected.name, amount(current?.closing)) : `Aakhir ${money(current?.closing)}`}</p>
        {entries.isPending && <p role="status">Entries load ho rahi hain…</p>}
        {entries.isError && <p role="alert" className="text-udhaar">Entries nahi khuleen: {friendlyError(entries.error)} <button type="button" onClick={() => void entries.refetch()} className="underline">Dobara koshish</button></p>}
        {autoCashIds.isError && <p role="alert" className="text-udhaar">Naqd tafseel nahi khuli: {friendlyError(autoCashIds.error)} <button type="button" onClick={() => void autoCashIds.refetch()} className="underline">Dobara koshish</button></p>}
        {entries.data && <ul className="divide-y divide-line">{displayLedger.map((entry) => <li key={entry.key} className="py-3 text-sm">
          {entry.children ? <details><summary className="grid cursor-pointer gap-1 sm:grid-cols-[5rem_minmax(0,1fr)_7rem_7rem_7rem] sm:items-center"><span className="text-muted">{shortDate(entry.entry_date)}</span><span className="font-semibold">{entry.description}: {money(entry.money_in)}</span><span /><span /><strong>{selected.kind === "person" ? personBalance(selected.name, entry.running) : `Baaki ${money(entry.running)}`}</strong></summary>
            <ul className="ml-4 mt-2 border-l border-line pl-3">{entry.children.map((child) => <li key={child.ref_id} className="flex flex-wrap justify-between gap-2 py-1"><span>{child.description}</span><span>{money(child.money_in)}</span></li>)}</ul>
          </details> : <div className="grid gap-1 sm:grid-cols-[5rem_minmax(0,1fr)_7rem_7rem_7rem] sm:items-center"><span className="text-muted">{shortDate(entry.entry_date)}</span><span>{entry.description}</span><span className="text-berseem">{amount(entry.money_in) ? `+ ${money(entry.money_in)}` : ""}</span><span className="text-udhaar">{amount(entry.money_out) ? `− ${money(entry.money_out)}` : ""}</span><strong>{selected.kind === "person" ? personBalance(selected.name, entry.running) : `Baaki ${money(entry.running)}`}</strong></div>}
        </li>)}{!ledger.length && <li className="py-3 text-muted">Is maheene koi entry nahi.</li>}</ul>}
        {entries.data && current && Math.abs(Math.round(endingBalance * 100) - Math.round(amount(current.closing) * 100)) > 1 && <p role="alert" className="mt-2 text-udhaar">Ledger aur khulasa nahi mil rahe. Page reload karein; phir bhi farq ho to entry check karein.</p>}
      </Panel>}
      {show("transfer") && <Panel title="Account se account transfer">
        <form onSubmit={onTransfer} className="grid gap-2" key={accountId}>
          <label className="text-sm">Tareekh<input name="date" type="date" max={today} defaultValue={today} required className={field} /></label>
          <label className="text-sm">Kis account se<select name="from" defaultValue={selected?.active ? accountId : ""} required className={field}><option value="" disabled>Account chunein</option>{activeAccounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="text-sm">Kis account mein<select name="to" defaultValue="" required className={field}><option value="" disabled>Doosra account chunein</option>{activeAccounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Raqam Rs" aria-label="Transfer raqam" className={field} />
          <input name="note" placeholder="Wajah (optional)" aria-label="Transfer note" className={field} />
          <button disabled={busy || activeAccounts.length < 2} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">Transfer save karein</button>
        </form>
        {activeAccounts.length < 2 && <p className="mt-2 text-sm text-muted">Transfer ke liye do active accounts chahiye.</p>}
      </Panel>}
      {show("owner") && <Panel title="Owner deposit ya withdrawal">
        {!ownerAccounts.length && <p className="text-sm text-muted">Pehle Settings → Accounts mein Person account banayein aur “Yeh account farm ke malik ka hai” ka nishan lagayein. Ghair-owner Person accounts report mein shamil nahi honge. <Link href="/settings/" className="font-semibold text-berseem underline">Settings kholein</Link></p>}
        {ownerAccounts.length > 0 && <form onSubmit={onOwnerTransfer} className="grid gap-2" key={ownerDirection}>
          <fieldset><legend className="mb-2 text-sm font-semibold">Transaction ki qism</legend><div className="grid gap-2 sm:grid-cols-2">
            <label className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border p-3 ${ownerDirection === "withdrawal" ? "border-berseem bg-berseem-soft" : "border-line"}`}><input type="radio" name="owner-direction" value="withdrawal" checked={ownerDirection === "withdrawal"} disabled={busy} onChange={() => setOwnerDirection("withdrawal")} />Owner ne Farm Galla se paisay nikale</label>
            <label className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border p-3 ${ownerDirection === "deposit" ? "border-berseem bg-berseem-soft" : "border-line"}`}><input type="radio" name="owner-direction" value="deposit" checked={ownerDirection === "deposit"} disabled={busy} onChange={() => setOwnerDirection("deposit")} />Owner ne farm mein paisay jama karwaye</label>
          </div></fieldset>
          <p className="rounded-xl bg-berseem-soft/50 p-3 text-sm">{ownerDirection === "withdrawal" ? "Farm Galla se chune huay owner account mein raqam jayegi." : "Chune huay owner account se Farm Galla mein raqam ayegi."}</p>
          <label className="text-sm">Tareekh<input name="date" type="date" max={today} defaultValue={today} required className={field} /></label>
          <label className="text-sm">Owner account<select name="owner_account" defaultValue="" required className={field}><option value="" disabled>Owner account chunein</option>{ownerAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
          <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Raqam Rs" aria-label="Owner transaction raqam" className={field} />
          <input name="note" maxLength={500} required placeholder="Maqsad / wajah" aria-label="Owner transaction note" className={field} />
          <button disabled={busy || !farmCash?.active} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">{ownerDirection === "withdrawal" ? "Withdrawal darj karein" : "Deposit darj karein"}</button>
          {!farmCash?.active && <p role="alert" className="text-sm text-udhaar">Owner transaction ke liye active Farm Galla zaroori hai.</p>}
        </form>}
      </Panel>}
      {show("closing") && <Panel title="Cash ginti aur farq">
        <form onSubmit={onCount} className="grid gap-2">
          <label className="text-sm">Cash account<select name="account" value={selected?.kind === "cash" ? accountId : ""} onChange={(event) => setSelectedAccountId(event.target.value)} required className={field}><option value="" disabled>Cash account chunein</option>{activeAccounts.filter((item) => item.kind === "cash").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="text-sm">Ginti ki tareekh<input name="date" type="date" max={today} value={countDate} onChange={(event) => setSelectedCountDate(event.target.value)} required className={field} /></label>
          <p className="text-sm text-muted">{expected.isPending ? "Hisaab load ho raha hai…" : expected.isError ? `Hisaab nahi mila: ${friendlyError(expected.error)}` : `Hisaab ke mutabiq: ${money(expected.data)}`}</p>
          <input name="amount" type="number" min="0" step="0.01" required placeholder="Gini hui cash Rs (0 bhi likh sakte hain)" aria-label="Gini hui cash" className={field} />
          <input name="reason" placeholder="Farq ho to wajah zaroor likhein" aria-label="Cash farq ki wajah" className={field} />
          <button disabled={busy || !activeAccounts.some((item) => item.kind === "cash") || expected.isPending || expected.isError} className="min-h-11 rounded-xl bg-berseem font-bold text-white disabled:opacity-50">Cash ginti save karein</button>
        </form>
        <p className="mt-2 text-xs text-muted">Din ke aakhir mein cash ginein. Ginti sirf tasdeeq hai; is se ledger ka balance nahi badalta. Baad mein us din ki entry badle to nayi ginti likhein.</p>
        {counts.isError && <p role="alert" className="mt-2 text-udhaar">Ginti ki list nahi khuli: {friendlyError(counts.error)} <button type="button" onClick={() => void counts.refetch()} className="underline">Dobara koshish</button></p>}
        {selected?.kind === "cash" && counts.data && <ul className="mt-3 divide-y divide-line text-sm">{counts.data.map((item) => <li key={item.id} className="py-2"><span>{shortDate(item.count_date)} · Gina {money(item.counted_amount)} · Hisaab {money(item.expected_balance)} · Farq <strong className={amount(item.difference) ? "text-udhaar" : "text-berseem"}>{money(item.difference)}</strong></span>{item.reason && <p className="text-muted">{item.reason}</p>}</li>)}{!counts.data.length && <li className="py-2 text-muted">Is maheene koi cash ginti nahi.</li>}</ul>}
        {latestCount?.count_date === countDate && expected.data != null && Math.abs(amount(latestCount.expected_balance) - amount(expected.data)) > 0.009 && <p role="alert" className="mt-2 text-udhaar">Is ginti ke baad purani entry badli hai; nayi ginti karein.</p>}
      </Panel>}
      {success && <p role="status" className="text-berseem-deep">{success}</p>}
      {error && <SaveErrorDialog error={error} onClose={() => setError("")} />}
      </main>
      <aside className="h-fit rounded-2xl border border-line bg-paper p-3 shadow-sm lg:sticky lg:top-4">
        <h2 className="px-2 pb-2 font-display text-lg font-bold">Sections</h2>
        <nav aria-label="Galla sections" className="grid gap-1">{menu.map(({ key, label, Icon }) => <button key={key} type="button" onClick={() => setSection(key)} aria-current={section === key ? "page" : undefined} className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold ${section === key ? "bg-berseem-soft text-berseem-deep" : "hover:bg-ground"}`}><Icon width={20} height={20} />{label}<span className="ml-auto text-muted">›</span></button>)}</nav>
      </aside>
    </Body>
  </>;
}
