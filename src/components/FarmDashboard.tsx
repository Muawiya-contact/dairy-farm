"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { amount, loadMilkDayDistribution, longDate, money, useFarmData, type Animal } from "@/lib/farm-data";
import { friendlyError } from "@/lib/errors";
import { litres } from "@/lib/format";
import { expectedShifts } from "@/lib/milk-shifts";
import { getInventoryStock } from "@/lib/farm-inventory";
import { loadDashboardTransactions } from "@/lib/farm-dashboard";
import { sortedAlerts } from "@/lib/reminders";
import { getMonthLocks, shouldRemindCloseMonth } from "@/lib/month-close";
import DashboardMilkTrend from "./DashboardMilkTrend";
import DashboardFinancialOverview from "./DashboardFinancialOverview";
import { CanIcon, ChartIcon, CowIcon, WalletIcon, BoxesIcon, CheckIcon, ReportIcon } from "./icons";
import { Body } from "./ui";
import { FarmObservances } from "./FarmObservances";

export function FarmLoading({ error, retry }: { error?: Error | null; retry?: () => void }) {
  return <Body className="py-8"><div role={error ? "alert" : "status"} className="rounded-2xl border border-line bg-paper p-5 text-muted">
    {error ? <>Data nahi khula: {friendlyError(error)} <button onClick={retry} className="font-semibold text-berseem underline">Dobara koshish</button></> : "Data khul raha hai…"}
  </div></Body>;
}

function MonthCloseReminder({ today, goLiveDate }: { today: string; goLiveDate: string }) {
  const locks = useQuery({ queryKey: ["month-locks"], queryFn: getMonthLocks, enabled: shouldRemindCloseMonth(today, [], goLiveDate) });
  if (locks.isError) return <p role="alert" className="rounded-xl border border-line bg-paper p-3 text-sm lg:col-span-4">Band maheenay check nahi huay: {friendlyError(locks.error)} <button onClick={() => void locks.refetch()} className="font-semibold underline">Dobara koshish</button></p>;
  if (!locks.data || !shouldRemindCloseMonth(today, locks.data, goLiveDate)) return null;
  return <p className="rounded-xl border border-line bg-paper p-3 text-sm lg:col-span-4">Pichhla maheena abhi khula hai. <Link href="/settings/" className="font-semibold text-berseem underline">Settings mein band karein</Link>.</p>;
}

function CardTitle({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return <div className="flex min-h-10 items-center gap-2 rounded-t-2xl bg-berseem-deep px-3 py-2 text-sm font-bold text-white">{icon}{children}</div>;
}

function HerdDonut({ animals }: { animals: Animal[] }) {
  const active = animals.filter((animal) => animal.life_status === "active");
  const counts = [
    { key: "cow", label: "Doodh wali gai / bhains", value: active.filter((a) => a.category === "cow" && a.milking_status === "milking").length, color: "#22c55e", filter: "milking" },
    { key: "heifer", label: "Heifer", value: active.filter((a) => a.category === "heifer").length, color: "#f59e0b", filter: "heifer" },
    { key: "calf", label: "Bachray", value: active.filter((a) => a.category === "calf").length, color: "#38bdf8", filter: "calf" },
  ];
  const total = active.length;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
    <CardTitle icon={<CowIcon width={19} height={19} />}>Herd Asset Allocation</CardTitle>
    <div className="flex min-h-[170px] items-center justify-around gap-2 p-3">
      <div className="relative h-32 w-32 shrink-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-label={`Active herd total ${total}`} role="img">
          <circle cx="50" cy="50" r={radius} fill="none" stroke="#e8eee9" strokeWidth="13" />
          {counts.map((part) => { const dash = total ? circumference * part.value / total : 0; const currentOffset = offset; offset += dash; return <circle key={part.key} cx="50" cy="50" r={radius} fill="none" stroke={part.color} strokeWidth="13" strokeDasharray={`${dash} ${circumference - dash}`} strokeDashoffset={-currentOffset} />; })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-xs text-muted">Total</span><strong className="font-display text-2xl">{total}</strong></div>
      </div>
      <ul className="min-w-0 space-y-2 text-xs sm:text-sm">{counts.map((part) => <li key={part.key}><Link href={`/janwar/?filter=${part.filter}`} className="flex items-center gap-2 rounded-lg py-1 hover:bg-ground"><i className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: part.color }} /><span className="min-w-0 flex-1">{part.label}</span><strong>{part.value}</strong></Link></li>)}<li className="border-t border-line pt-1 text-muted">Kul active: <strong className="text-ink">{total}</strong></li></ul>
    </div>
  </section>;
}

export default function FarmDashboard() {
  const query = useFarmData("dashboard");
  const d = query.data;
  const milkStock = useQuery({ queryKey: ["milk-day-distribution", d?.today], queryFn: () => loadMilkDayDistribution(d!.today), enabled: Boolean(d?.today), staleTime: 15_000 });
  const inventory = useQuery({ queryKey: ["dashboard-inventory-stock", d?.today], queryFn: () => getInventoryStock(d!.today), enabled: Boolean(d?.today), staleTime: 60_000 });
  const transactions = useQuery({
    queryKey: ["dashboard-transactions", d?.today],
    queryFn: () => loadDashboardTransactions({ date: d!.today, accounts: d!.accounts, animals: d!.animals, customers: d!.customers, payments: d!.payments, deliveries: d!.deliveries, expenses: d!.expenses, categories: d!.categories, otherIncome: d!.otherIncome }),
    enabled: Boolean(d?.today), staleTime: 30_000,
  });
  if (!d) return <FarmLoading error={query.error} retry={() => void query.refetch()} />;
  const todayShifts = d.shifts.filter((row) => row.milk_date === d.today);
  const produced = todayShifts.reduce((sum, row) => sum + amount(row.total_litres), 0);
  const expected = expectedShifts(d.today, d.milkShiftConfig);
  const missing = expected.filter((shift) => !todayShifts.some((row) => row.shift === shift));
  const cashSale = milkStock.data?.cash_sale_amount ?? 0;
  const expenses = d.expenses.filter((row) => row.expense_date === d.today).reduce((sum, row) => sum + amount(row.amount), 0);
  const active = d.animals.filter((animal) => animal.life_status === "active");
  const alerts = sortedAlerts(d.alerts).slice(0, 3);
  const lowStock = (inventory.data ?? []).filter((item) => item.active && (item.low_stock || item.out_of_stock)).slice(0, 4);
  const dateLabel = longDate(d.today);
  const sales = milkStock.data ? milkStock.data.cash_litres + milkStock.data.khata_litres : 0;
  const kpis = [
    { label: "Today's Milk Production", value: litres(produced), Icon: CanIcon, tone: "green" },
    { label: "Milk Sold Today", value: litres(sales), Icon: ChartIcon, tone: "blue" },
    { label: "Remaining Milk", value: milkStock.data ? litres(milkStock.data.remaining_litres) : "—", Icon: CanIcon, tone: "amber" },
    { label: "Today's Cash Sale", value: money(cashSale), Icon: WalletIcon, tone: "green" },
    { label: "Today's Expenses", value: money(expenses), Icon: BoxesIcon, tone: "red" },
  ] as const;
  return <div className="min-h-screen bg-[#f3f8f5] text-ink">
    <header className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-4 sm:px-5 lg:px-6">
      <div className="min-w-0"><p className="text-xs font-semibold text-berseem">Dairy farm dashboard</p><h1 className="font-display text-xl font-extrabold leading-tight sm:text-2xl">Assalam-o-Alaikum, {d.settings.owner_name || "Farm Owner"}!</h1><p className="text-xs text-muted sm:text-sm">Aaj aap ke farm mein kya ho raha hai · {dateLabel}</p></div>
      <Link href="/reports/" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white px-3 text-sm font-semibold shadow-sm"><span aria-hidden="true">▦</span>{dateLabel}</Link>
    </header>
    <Body className="mt-1 grid gap-3 px-3 pb-4 sm:px-5 lg:grid-cols-12 lg:gap-3 lg:px-6">
      <FarmObservances today={d.today} settings={d.settings} className="lg:col-span-12" />
      <MonthCloseReminder today={d.today} goLiveDate={d.settings.go_live_date} />
      {kpis.map(({ label, value, Icon, tone }) => <section key={label} className={`relative min-w-0 overflow-hidden rounded-2xl border bg-white p-3 shadow-sm lg:col-span-2 ${tone === "green" ? "border-emerald-200" : tone === "blue" ? "border-sky-200" : tone === "amber" ? "border-amber-200" : "border-rose-200"}`}>
        <div className="flex items-center gap-2"><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone === "green" ? "bg-emerald-50 text-emerald-700" : tone === "blue" ? "bg-sky-50 text-sky-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}><Icon width={20} height={20} /></span><div className="min-w-0"><p className="truncate text-[11px] font-semibold text-muted">{label}</p><p className="font-display text-xl font-extrabold leading-tight sm:text-2xl">{value}</p></div></div>
      </section>)}
      <section className="rounded-2xl bg-berseem-deep p-3 text-white shadow-sm lg:col-span-2"><div className="flex items-center gap-2"><CowIcon width={24} height={24} /><h2 className="text-sm font-bold">Herd Overview</h2></div><p className="mt-1 font-display text-2xl font-extrabold">Total: {active.length}</p><p className="text-xs text-white/85">Milking: {active.filter((a) => a.milking_status === "milking").length} · Heifers: {active.filter((a) => a.category === "heifer").length} · Calves: {active.filter((a) => a.category === "calf").length}</p><Link href="/janwar/" className="mt-1 inline-block text-xs font-bold underline">Herd dekhein →</Link></section>

      <div className="lg:col-span-7"><DashboardMilkTrend today={d.today} /></div>
      <div className="lg:col-span-5"><HerdDonut animals={d.animals} /></div>

      <section aria-label="Aaj ke doodh ka hisaab" className="rounded-2xl border border-line bg-white p-3 shadow-sm lg:col-span-12">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold">Milk Stock Summary</h2>
          <Link href="/reports/milk/" className="text-xs font-bold text-berseem underline">Milk report dekhein</Link>
        </div>
        {milkStock.data ? <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {[["Chiller ka pichla doodh (income nahi)", milkStock.data.opening_litres], ["Aaj ki production", milkStock.data.produced_litres], ["Kul available", milkStock.data.available_litres], ["Kul allocated", milkStock.data.allocated_litres], ["Chiller mein baqi", milkStock.data.remaining_litres], ["Naqd sale", milkStock.data.cash_litres]].map(([label, value]) => <div key={label} className="rounded-xl bg-[#f3f8f5] px-3 py-2"><dt className="text-[11px] text-muted">{label}</dt><dd className="font-display text-lg font-bold">{litres(Number(value))}</dd></div>)}
        </dl> : milkStock.isError ? <p role="alert" className="mt-2 text-xs text-udhaar">Milk stock nahi khula: {friendlyError(milkStock.error)} <button onClick={() => void milkStock.refetch()} className="underline">Dobara koshish</button></p> : <p role="status" className="mt-2 text-xs text-muted">Milk stock load ho raha hai…</p>}
      </section>

      <section className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-sm lg:col-span-5">
        <CardTitle icon={<ReportIcon width={18} height={18} />}>Recent Transactions</CardTitle>
        <div className="flex items-center justify-between px-3 pt-2"><p className="text-[11px] text-muted">Haal hi ke account ledger entries</p><Link href="/galla/" className="min-h-9 content-center text-xs font-bold text-berseem underline">View all →</Link></div>
        {transactions.isPending ? <p role="status" className="p-4 text-sm text-muted">Transactions load ho rahe hain…</p> : transactions.isError ? <p role="alert" className="p-3 text-xs text-udhaar">Ledger nahi khula: {friendlyError(transactions.error)} <button onClick={() => void transactions.refetch()} className="underline">Dobara</button></p> : !transactions.data?.length ? <p className="p-4 text-sm text-muted">Abhi koi transaction record nahi.</p> : <ul className="divide-y divide-line px-3">{transactions.data.slice(0, 4).map((item) => <li key={item.id} className="flex items-center gap-2 py-2 text-xs"><span className="w-14 shrink-0 text-muted">{item.date.slice(5)}</span><span className="min-w-0 flex-1 truncate font-semibold">{item.title}<span className="block truncate font-normal text-muted">{item.party}</span></span><strong className={item.direction === "out" ? "shrink-0 text-rose-700" : "shrink-0 text-emerald-700"}>{item.direction === "out" ? "−" : "+"} {money(item.amount)}</strong></li>)}</ul>}
      </section>

      <section className="rounded-2xl border border-line bg-white shadow-sm lg:col-span-4"><CardTitle icon={<CheckIcon width={18} height={18} />}>Today&apos;s Pending Tasks</CardTitle><div className="p-3">{missing.length ? <><ul className="divide-y divide-line">{missing.map((shift) => <li key={shift} className="flex items-center justify-between gap-2 py-2 text-sm"><span>{({ morning: "Subah ka doodh", noon: "Dopehr ka doodh", evening: "Shaam ka doodh" })[shift]} entry baqi</span><Link href="/doodh/" className="min-h-10 content-center rounded-lg bg-berseem px-3 text-xs font-bold text-white">Doodh likhein</Link></li>)}</ul>{todayShifts.length === 0 && <p className="pt-2 text-xs text-muted">Aaj ka doodh abhi nahi likha</p>}</> : <p className="flex items-center gap-2 py-3 text-sm text-emerald-800"><CheckIcon width={18} height={18} />Aaj ki tamam expected milk entries darj hain.</p>}</div></section>

      <section className="rounded-2xl border border-line bg-white shadow-sm lg:col-span-4"><CardTitle icon={<CowIcon width={18} height={18} />}>Animal Health Alerts <span className="ml-auto rounded-full bg-white/15 px-2 py-0.5 text-xs">{d.alerts.length}</span></CardTitle><div className="p-3">{alerts.length ? <ul className="divide-y divide-line">{alerts.map((alert) => <li key={`${alert.animal_id}-${alert.alert_kind}-${alert.due_date}`}><Link href={`/janwar/?id=${alert.animal_id}`} className="flex items-center justify-between gap-2 py-2 text-xs hover:text-berseem"><span className="min-w-0"><strong className="block">{alert.tag}</strong>{alert.message}</span><span className={`shrink-0 rounded-lg px-2 py-1 font-bold ${alert.severity === "overdue" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>{alert.due_date.slice(5)}</span></Link></li>)}</ul> : <p className="py-3 text-sm text-muted">Koi health alert record nahi.</p>}</div></section>

      <section className="rounded-2xl border border-line bg-white shadow-sm lg:col-span-4"><CardTitle icon={<BoxesIcon width={18} height={18} />}>Feed &amp; Stock</CardTitle>{inventory.isPending ? <p role="status" className="p-3 text-sm text-muted">Stock load ho raha hai…</p> : inventory.isError ? <p role="alert" className="p-3 text-xs text-udhaar">Stock nahi khula: {friendlyError(inventory.error)} <button onClick={() => void inventory.refetch()} className="underline">Dobara</button></p> : <><ul className="divide-y divide-line px-3">{lowStock.length ? lowStock.map((item) => <li key={item.item_id} className="flex justify-between gap-2 py-2 text-xs"><span className="truncate">{item.item_name}</span><strong className={item.out_of_stock ? "text-rose-700" : "text-amber-700"}>{Number(item.current_stock).toLocaleString("en-PK")} {item.base_unit} · {item.out_of_stock ? "Khatam" : "Kam stock"}</strong></li>) : <li className="py-3 text-sm text-muted">Koi item low stock par nahi.</li>}</ul><Link href="/inventory/" className="mx-3 mb-2 inline-block text-xs font-bold text-berseem underline">Inventory dekhein →</Link></>}</section>

      <div className="lg:col-span-12"><DashboardFinancialOverview today={d.today} monthlyPnl={d.monthlyPnl} /></div>
      {milkStock.isError && <p role="alert" className="rounded-xl border border-rose-200 bg-white p-3 text-sm text-rose-700 lg:col-span-12">Milk stock nahi khula: {friendlyError(milkStock.error)} <button onClick={() => void milkStock.refetch()} className="underline">Dobara koshish</button></p>}
    </Body>
  </div>;
}
