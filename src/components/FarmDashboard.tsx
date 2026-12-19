"use client";

import Link from "next/link";
import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { amount, loadMilkDayDistribution, loadMilkWithdrawalOverview, longDate, money, shortDate, useFarmData, type Animal } from "@/lib/farm-data";
import { friendlyError } from "@/lib/errors";
import { litres } from "@/lib/format";
import { expectedShifts } from "@/lib/milk-shifts";
import { getInventoryStock } from "@/lib/farm-inventory";
import { loadDashboardTransactions } from "@/lib/farm-dashboard";
import { sortedAlerts } from "@/lib/reminders";
import { getMonthLocks, shouldRemindCloseMonth } from "@/lib/month-close";
import DashboardMilkTrend from "./DashboardMilkTrend";
import DashboardFinancialOverview from "./DashboardFinancialOverview";
import { CanIcon, ChartIcon, CoinsIcon, CowIcon, WalletIcon, BoxesIcon, CheckIcon, ReportIcon } from "./icons";
import { Body } from "./ui";
import { FarmObservances } from "./FarmObservances";
import { signedAnimalPhotoUrl } from "@/lib/animal-photos";
import { HerdReminders } from "./HerdReminders";
import { InventoryStockPill } from "./InventoryAlertBar";
import { dashboardMessage, romanUrduDay, titleCaseName } from "@/lib/dashboard";
import { loadKhataCollections } from "@/lib/khata-milk";

export function FarmLoading({ error, retry }: { error?: Error | null; retry?: () => void }) {
  return <Body className="py-8"><div role={error ? "alert" : "status"} className="rounded-2xl border border-line bg-paper p-5 text-muted">
    {error ? <>Data nahi khula: {friendlyError(error)} <button onClick={retry} className="font-semibold text-berseem underline">Dobara koshish</button></> : "Data khul raha hai…"}
  </div></Body>;
}

function MonthCloseReminder({ today, goLiveDate }: { today: string; goLiveDate: string }) {
  const locks = useQuery({ queryKey: ["month-locks"], queryFn: getMonthLocks, enabled: shouldRemindCloseMonth(today, [], goLiveDate) });
  if (locks.isError) return <p role="alert" className="rounded-xl border border-line bg-paper p-3 text-sm lg:col-span-12">Band maheenay check nahi huay: {friendlyError(locks.error)} <button onClick={() => void locks.refetch()} className="font-semibold underline">Dobara koshish</button></p>;
  if (!locks.data || !shouldRemindCloseMonth(today, locks.data, goLiveDate)) return null;
  return <p className="rounded-xl border border-line bg-paper p-3 text-sm lg:col-span-4">Pichhla maheena abhi khula hai. <Link href="/settings/" className="font-semibold text-berseem underline">Settings mein band karein</Link>.</p>;
}

function CardTitle({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return <div className="flex min-h-10 items-center gap-2 rounded-t-2xl border-b border-line bg-ground px-3 py-2 text-sm font-bold text-ink">{icon}{children}</div>;
}

function AnimalAlertPhoto({ animal }: { animal?: Animal }) {
  const photo = useQuery({ queryKey: ["animal-photo-url", animal?.id, animal?.photo_path], queryFn: () => signedAnimalPhotoUrl(animal!.photo_path!), enabled: Boolean(animal?.photo_path), staleTime: 50 * 60 * 1000 });
  return <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-berseem-soft ring-1 ring-line"><Image src={photo.data || "/brand/holstein-dashboard.webp"} alt={animal ? `${animal.tag} ki tasveer` : "Dairy cow"} fill unoptimized sizes="40px" className={photo.data ? "object-cover" : "object-cover object-[70%_40%]"} /></span>;
}

function HerdDonut({ animals }: { animals: Animal[] }) {
  const active = animals.filter((animal) => animal.life_status === "active");
  const counts = [
    { key: "cow", label: "Milking animals", value: active.filter((a) => a.category === "cow" && a.milking_status === "milking").length, color: "#2d6a39", filter: "milking" },
    { key: "heifer", label: "Heifer", value: active.filter((a) => a.category === "heifer").length, color: "#f59e0b", filter: "heifer" },
    { key: "calf", label: "Bachray", value: active.filter((a) => a.category === "calf").length, color: "#38bdf8", filter: "calf" },
    { key: "other", label: "Other active", value: active.filter((a) => !(a.category === "cow" && a.milking_status === "milking") && a.category !== "heifer" && a.category !== "calf").length, color: "#94a3b8", filter: "active" },
  ];
  const total = active.length;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
    <CardTitle icon={<CowIcon width={19} height={19} />}>Herd Asset Allocation</CardTitle>
    <div className="relative flex min-h-[188px] items-center justify-between gap-1 overflow-hidden bg-gradient-to-br from-white via-[#f8fcf8] to-[#e8f4e7] p-2 sm:p-3">
      <div className="relative z-10 h-28 w-28 shrink-0 sm:h-32 sm:w-32">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-label={`Active herd total ${total}`} role="img">
          <circle cx="50" cy="50" r={radius} fill="none" stroke="#e8eee9" strokeWidth="13" />
          {counts.map((part) => { const dash = total ? circumference * part.value / total : 0; const currentOffset = offset; offset += dash; return <circle key={part.key} cx="50" cy="50" r={radius} fill="none" stroke={part.color} strokeWidth="13" strokeDasharray={`${dash} ${circumference - dash}`} strokeDashoffset={-currentOffset} />; })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-xs text-muted">Total</span><strong className="font-display text-2xl">{total}</strong></div>
      </div>
      <ul className="relative z-10 min-w-0 flex-1 space-y-1 text-[11px] sm:text-xs">{counts.filter((part) => part.value > 0 || part.key !== "other").map((part) => <li key={part.key}><Link href={`/janwar/?filter=${part.filter}`} className="flex items-center gap-1.5 rounded-lg py-1 hover:bg-white/70"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: part.color }} /><span className="min-w-0 flex-1 truncate">{part.label}</span><strong>{part.value}</strong><span className="w-8 text-right text-muted">{total ? Math.round(part.value / total * 100) : 0}%</span></Link></li>)}<li className="border-t border-line pt-1 text-muted">Kul active: <strong className="text-ink">{total}</strong></li></ul>
      <div className="absolute bottom-0 right-0 top-0 hidden w-[30%] opacity-95 sm:block"><Image src="/brand/holstein-dashboard.webp" alt="Holstein dairy cow" fill sizes="240px" className="object-cover object-[70%_center] [mask-image:linear-gradient(to_right,transparent,black_24%)]" /></div>
    </div>
  </section>;
}

export default function FarmDashboard() {
  const query = useFarmData("dashboard");
  const d = query.data;
  const collections = useQuery({ queryKey: ["khata-collections", d?.today], queryFn: () => loadKhataCollections(d!.today), enabled: Boolean(d?.today) });
  const milkStock = useQuery({ queryKey: ["milk-day-distribution", d?.today], queryFn: () => loadMilkDayDistribution(d!.today), enabled: Boolean(d?.today), staleTime: 15_000 });
  const milkHolds = useQuery({ queryKey: ["milk-withdrawal-overview", d?.today], queryFn: () => loadMilkWithdrawalOverview(d!.today), enabled: Boolean(d?.today), staleTime: 15_000, retry: false });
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
  const stockItems = (inventory.data ?? []).filter((item) => item.active).sort((a, b) => Number(b.out_of_stock || b.low_stock) - Number(a.out_of_stock || a.low_stock)).slice(0, 5);
  const dateLabel = longDate(d.today);
  const displayDate = `${romanUrduDay(d.today)}, ${dateLabel}`;
  const overdueCount = d.alerts.filter((alert) => alert.severity === "overdue").length;
  const message = dashboardMessage({ expected, completed: todayShifts.map((row) => row.shift), overdueCount });
  const sales = milkStock.data ? milkStock.data.cash_litres + milkStock.data.khata_litres : 0;
  const kpis = [
    { label: "Today's Milk Production", value: litres(produced), Icon: CanIcon, tone: "green" },
    { label: "Milk Sold Today", value: litres(sales), Icon: ChartIcon, tone: "blue" },
    { label: "Remaining Milk", value: milkStock.data ? litres(milkStock.data.remaining_litres) : "—", Icon: CanIcon, tone: "amber" },
    { label: "Today's Cash Sale", value: money(cashSale), Icon: WalletIcon, tone: "green" },
    { label: "Aaj ki Khata wusooli", value: collections.data ? money(collections.data.received) : collections.isError ? "Load nahi hui" : "Load ho rahi hai", Icon: CoinsIcon, tone: "green" },
    { label: "Today's Expenses", value: money(expenses), Icon: BoxesIcon, tone: "red" },
  ] as const;
  return <div className="min-h-screen bg-[#f3f8f5] text-ink">
    <header className="flex flex-wrap items-center justify-between gap-2 px-3 pb-1 pt-2 sm:px-5 lg:px-6">
      <div className="min-w-0"><p className="text-xs font-semibold text-berseem">Dairy farm dashboard</p><h1 className="font-display text-xl font-extrabold leading-tight sm:text-2xl">Assalam o Alaikum, {titleCaseName(d.settings.owner_name || "Farm Owner")}!</h1><p className="text-xs text-muted sm:text-sm">Aaj aap ke farm mein kya ho raha hai · {displayDate}</p><div className="mt-1 flex flex-wrap items-center gap-1.5"><p className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-haldi bg-haldi-soft px-2 py-1 text-xs font-semibold text-haldi-ink"><span aria-hidden="true" className="text-[15px] leading-none">ⓘ</span><span>{message}</span></p><InventoryStockPill /></div></div>
      <div className="flex shrink-0 items-center gap-2"><HerdReminders /><Link href="/reports/" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white px-3 text-sm font-semibold shadow-sm"><span aria-hidden="true">▦</span>{dateLabel}</Link></div>
    </header>
    <Body className="mt-1 grid gap-2 px-3 pb-4 sm:px-5 lg:grid-cols-12 lg:gap-2 lg:px-6">
      <FarmObservances today={d.today} settings={d.settings} className="lg:col-span-12" />
      <MonthCloseReminder today={d.today} goLiveDate={d.settings.go_live_date} />
      {!!milkHolds.data?.length && <section aria-label="Aaj doodh hold par janwar" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-950 lg:col-span-12">
        <h2 className="font-semibold">Aaj {milkHolds.data.length} janwar doodh hold par</h2>
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">{milkHolds.data.map((hold) => <li key={hold.animal_id}>
          <Link href="/doodh/" className="font-semibold underline">{hold.tag} · {shortDate(hold.withdrawal_until)} tak</Link>
          {hold.withdrawal_until === d.today && <span className="ml-2">{hold.tag}: kal se doodh bech sakte hain</span>}
        </li>)}</ul>
      </section>}
      <div className="dashboard-summary-grid grid gap-2 lg:col-span-12">
        {kpis.map(({ label, value, Icon, tone }) => <section key={label} className={`dashboard-summary-card relative min-w-0 overflow-hidden rounded-xl border bg-white p-2 shadow-sm ${tone === "green" ? "border-berseem" : tone === "blue" ? "border-sky-200" : tone === "amber" ? "border-amber-200" : "border-rose-200"}`}>
          <div className="flex items-center gap-1.5"><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone === "green" ? "bg-berseem-soft text-berseem-deep" : tone === "blue" ? "bg-sky-50 text-sky-700" : tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}><Icon width={18} height={18} /></span><div className="min-w-0"><p className="truncate text-[10px] font-semibold text-muted">{label}</p><p className="dashboard-summary-value font-display text-lg font-extrabold leading-tight sm:text-xl">{value}</p></div></div>
        </section>)}
        <section className="dashboard-summary-card min-w-0 rounded-xl border border-line bg-white p-2 shadow-sm"><div className="flex items-center gap-1.5 text-berseem"><CowIcon width={20} height={20} /><h2 className="text-xs font-bold text-ink">Herd Overview</h2></div><p className="font-display text-xl font-extrabold">Total: {active.length}</p><p className="text-[10px] leading-tight text-muted">Milking: {active.filter((a) => a.milking_status === "milking").length} · Heifers: {active.filter((a) => a.category === "heifer").length} · Calves: {active.filter((a) => a.category === "calf").length}</p><Link href="/janwar/" className="text-[10px] font-bold text-berseem underline">Herd dekhein →</Link></section>
      </div>

      <div className="dashboard-chart-grid grid items-start gap-2 lg:col-span-12"><DashboardMilkTrend today={d.today} recordedDates={new Set(d.shifts.map((shift) => shift.milk_date))} /><HerdDonut animals={d.animals} /></div>

      <section aria-label="Aaj ke doodh ka hisaab" className="rounded-2xl border border-line bg-white p-3 shadow-sm lg:col-span-12">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold">Milk Stock Summary</h2>
          <Link href="/reports/milk/" className="text-xs font-bold text-berseem underline">Milk report dekhein</Link>
        </div>
        {milkStock.data ? <><p className="sr-only">{`${litres(milkStock.data.opening_litres)} + ${litres(milkStock.data.produced_litres)} = ${litres(milkStock.data.available_litres)}, minus ${litres(milkStock.data.allocated_litres)} = ${litres(milkStock.data.remaining_litres)} chiller mein baqi`}</p><dl className="mt-1 grid grid-cols-2 gap-1.5 md:flex md:items-stretch md:gap-2">
          {[["Chiller ka pichla doodh (income nahi)", milkStock.data.opening_litres, ""], ["Aaj ki production", milkStock.data.produced_litres, "+"], ["Kul available", milkStock.data.available_litres, "="], ["Kul allocated", milkStock.data.allocated_litres, "−"], ["Chiller mein baqi", milkStock.data.remaining_litres, "="], ["Naqd sale", milkStock.data.cash_litres, ""]].map(([label, value, sign], index) => <div key={String(label)} className={`contents ${index === 5 ? "md:ml-3" : ""}`}>{sign ? <span aria-hidden="true" className="hidden self-center text-lg font-semibold text-muted md:inline">{sign}</span> : null}<div className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 ${label === "Chiller mein baqi" ? "bg-berseem-soft" : "bg-[#f3f8f5]"}`}><dt className="truncate text-[10px] text-muted">{label}</dt><dd className={`font-display text-base font-bold ${label === "Chiller mein baqi" ? "text-berseem-deep" : ""}`}>{litres(Number(value))}</dd></div></div>)}
        </dl></> : milkStock.isError ? <p role="alert" className="mt-2 text-xs text-udhaar">Milk stock nahi khula: {friendlyError(milkStock.error)} <button onClick={() => void milkStock.refetch()} className="underline">Dobara koshish</button></p> : <p role="status" className="mt-2 text-xs text-muted">Milk stock load ho raha hai…</p>}
      </section>

      <div className="dashboard-detail-grid grid gap-2 lg:col-span-12">
      <section className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
        <CardTitle icon={<ReportIcon width={18} height={18} />}>Recent Transactions</CardTitle>
        <div className="flex items-center justify-between px-3 pt-2"><p className="text-[11px] text-muted">Haal hi ke account ledger entries</p><Link href="/galla/" className="min-h-9 content-center text-xs font-bold text-berseem underline">View all →</Link></div>
        {transactions.isPending ? <p role="status" className="p-4 text-sm text-muted">Transactions load ho rahe hain…</p> : transactions.isError ? <p role="alert" className="p-3 text-xs text-udhaar">Ledger nahi khula: {friendlyError(transactions.error)} <button onClick={() => void transactions.refetch()} className="underline">Dobara</button></p> : !transactions.data?.length ? <p className="p-4 text-sm text-muted">Abhi koi transaction record nahi.</p> : <ul className="divide-y divide-line px-3">{transactions.data.slice(0, 4).map((item) => <li key={item.id} className="flex items-center gap-2 py-2 text-xs"><span className="w-14 shrink-0 text-muted">{item.date.slice(5)}</span><span className="min-w-0 flex-1 truncate font-semibold">{item.title}<span className="block truncate font-normal text-muted">{item.party}</span></span><strong className={item.direction === "out" ? "shrink-0 text-rose-700" : "shrink-0 text-berseem"}>{item.direction === "out" ? "−" : "+"} {money(item.amount)}</strong></li>)}</ul>}
      </section>

      <section className="min-w-0 rounded-2xl border border-line bg-white shadow-sm"><CardTitle icon={<CheckIcon width={18} height={18} />}>Today&apos;s Pending Tasks</CardTitle><div className="p-3">{missing.length ? <><ul className="divide-y divide-line">{missing.map((shift) => <li key={shift} className="flex items-center justify-between gap-2 py-2 text-sm"><span>{({ morning: "Subah ka doodh", noon: "Dopehr ka doodh", evening: "Shaam ka doodh" })[shift]} entry baqi</span><Link href="/doodh/" className="min-h-10 content-center rounded-lg bg-berseem px-3 text-xs font-bold text-white">Doodh likhein</Link></li>)}</ul>{todayShifts.length === 0 && <p className="pt-2 text-xs text-muted">Aaj ka doodh abhi nahi likha</p>}</> : <p className="flex items-center gap-2 py-3 text-sm text-berseem-deep"><CheckIcon width={18} height={18} />Aaj ki tamam expected milk entries darj hain.</p>}</div></section>

      <section className="min-w-0 rounded-2xl border border-line bg-white shadow-sm"><CardTitle icon={<CowIcon width={18} height={18} />}>Animal Health Alerts <Link href="/janwar/" className="ml-auto text-xs font-semibold underline">View all</Link></CardTitle><div className="p-2">{alerts.length ? <ul className="divide-y divide-line">{alerts.map((alert) => <li key={`${alert.animal_id}-${alert.alert_kind}-${alert.due_date}`}><Link href={`/janwar/?id=${alert.animal_id}`} className="flex items-center gap-2 py-1.5 text-xs hover:text-berseem"><AnimalAlertPhoto animal={d.animals.find((animal) => animal.id === alert.animal_id)} /><span className="min-w-0 flex-1"><strong className="block truncate">{alert.tag}</strong><span className="block truncate">{alert.message}</span><span className="text-[10px] text-muted">{alert.alert_kind.replaceAll("_", " ")}</span></span><span className={`shrink-0 rounded-lg px-2 py-1 font-bold ${alert.severity === "overdue" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>{alert.due_date.slice(5)}</span></Link></li>)}</ul> : <p className="py-3 text-sm text-muted">Koi health alert record nahi.</p>}</div></section>

      <section className="min-w-0 rounded-2xl border border-line bg-white shadow-sm"><CardTitle icon={<BoxesIcon width={18} height={18} />}>Feed &amp; Stock</CardTitle>{inventory.isPending ? <p role="status" className="p-3 text-sm text-muted">Stock load ho raha hai…</p> : inventory.isError ? <p role="alert" className="p-3 text-xs text-udhaar">Stock nahi khula: {friendlyError(inventory.error)} <button onClick={() => void inventory.refetch()} className="underline">Dobara</button></p> : <><ul className="divide-y divide-line px-3">{stockItems.length ? stockItems.map((item) => <li key={item.item_id} className="flex items-center justify-between gap-2 py-1.5 text-xs"><span className="min-w-0 truncate">{item.item_name}</span><span className="shrink-0 text-right"><strong>{Number(item.current_stock).toLocaleString("en-PK")} {item.base_unit}</strong><span className={`ml-1 ${item.out_of_stock ? "text-rose-700" : item.low_stock ? "text-amber-700" : "text-berseem"}`}>{item.out_of_stock ? "· Khatam" : item.low_stock ? "· Low" : "· OK"}</span></span></li>) : <li className="py-3 text-sm text-muted">Inventory mein koi active item nahi.</li>}</ul><Link href="/inventory/" className="mx-3 mb-2 inline-block text-xs font-bold text-berseem underline">Inventory dekhein →</Link></>}</section>
      </div>

      <section className="rounded-2xl border border-line bg-white p-4 shadow-sm lg:col-span-12">
        <h2 className="font-display text-lg font-bold">Aaj ke kaam</h2>
        <p className="mt-1 text-sm text-muted">Rozana checklist aur mulazmeen ke kaam dekhein.</p>
        <Link href="/workers/checklist/" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-semibold text-white">Checklist dekhein →</Link>
      </section>
      <div className="lg:col-span-12"><DashboardFinancialOverview today={d.today} monthlyPnl={d.monthlyPnl} /></div>
      {milkStock.isError && <p role="alert" className="rounded-xl border border-rose-200 bg-white p-3 text-sm text-rose-700 lg:col-span-12">Milk stock nahi khula: {friendlyError(milkStock.error)} <button onClick={() => void milkStock.refetch()} className="underline">Dobara koshish</button></p>}
    </Body>
  </div>;
}
