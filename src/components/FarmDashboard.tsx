"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { amount, loadMilkDayDistribution, longDate, money, shortDate, useFarmData } from "@/lib/farm-data";
import { addDays, monthStart } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { litres } from "@/lib/format";
import { sumMilkLitres, remainingMilk } from "@/lib/milk-entry";
import { getMonthLocks, shouldRemindCloseMonth } from "@/lib/month-close";
import { Body, Panel } from "./ui";
import { PlusIcon } from "./icons";
import MilkCan from "./MilkCan";
import ProfitChart from "./ProfitChart";
import { FarmObservances } from "./FarmObservances";
import { expectedShifts, noonEnabledOn } from "@/lib/milk-shifts";

export function FarmLoading({ error, retry }: { error?: Error | null; retry?: () => void }) {
  return <Body className="py-8"><div role={error ? "alert" : "status"} className="rounded-2xl border border-line bg-paper p-5 text-muted">
    {error ? <>Data nahi khula: {friendlyError(error)} <button onClick={retry} className="font-semibold text-berseem underline">Dobara koshish</button></> : "Data khul raha hai…"}
  </div></Body>;
}

function MonthCloseReminder({ today, goLiveDate }: { today: string; goLiveDate: string }) {
  const locks = useQuery({ queryKey: ["month-locks"], queryFn: getMonthLocks, enabled: shouldRemindCloseMonth(today, [], goLiveDate) });
  if (locks.isError) return <p role="alert" className="rounded-2xl border border-line bg-paper p-4 text-sm lg:col-span-3">Band maheenay check nahi huay: {friendlyError(locks.error)} <button onClick={() => void locks.refetch()} className="font-semibold text-berseem underline">Dobara koshish</button></p>;
  if (!locks.data || !shouldRemindCloseMonth(today, locks.data, goLiveDate)) return null;
  return <p className="rounded-2xl border border-line bg-paper p-4 text-sm lg:col-span-3">Pichhla maheena abhi khula hai. Hisaab milane ke baad <Link href="/settings/" className="font-semibold text-berseem underline">Settings mein band karein</Link>.</p>;
}

export default function FarmDashboard() {
  const query = useFarmData("dashboard");
  const today = query.data?.today;
  const milkStock = useQuery({
    queryKey: ["milk-day-distribution", today],
    queryFn: () => loadMilkDayDistribution(today!),
    enabled: Boolean(today),
    staleTime: 15_000,
  });
  if (!query.data) return <FarmLoading error={query.error} retry={() => void query.refetch()} />;
  const d = query.data;
  const shifts = d.shifts.filter((s) => s.milk_date === d.today);
  const morning = amount(shifts.find((s) => s.shift === "morning")?.total_litres);
  const noon = amount(shifts.find((s) => s.shift === "noon")?.total_litres);
  const evening = amount(shifts.find((s) => s.shift === "evening")?.total_litres);
  const expectedToday = expectedShifts(d.today, d.milkShiftConfig);
  const missingToday = expectedToday.filter((name) => !shifts.some((s) => s.shift === name));
  const yDate = addDays(d.today, -1);
  const yesterdayShifts = d.shifts.filter((s) => s.milk_date === yDate);
  const yesterdayComplete = expectedShifts(yDate, d.milkShiftConfig).every((name) => yesterdayShifts.some((s) => s.shift === name));
  const yMilk = sumMilkLitres(yesterdayShifts.map((s) => amount(s.total_litres)));
  const todayMilk = sumMilkLitres([morning, noon, evening]);
  const sale = d.deliveries.filter((x) => x.delivery_date === d.today).reduce((n, x) => n + amount(x.amount), 0)
    + d.companyBills.filter((x) => x.to_date === d.today).reduce((n, x) => n + amount(x.amount), 0)
    + d.otherIncome.filter((x) => x.income_date === d.today).reduce((n, x) => n + amount(x.amount), 0);
  const expense = d.expenses.filter((x) => x.expense_date === d.today && d.categories.find((c) => c.id === x.category_id)?.is_farm_cost).reduce((n, x) => n + amount(x.amount), 0);
  const active = d.animals.filter((a) => a.life_status === "active");
  const firstDay = monthStart(d.today);
  const days = Array.from({ length: Number(d.today.slice(8)) }, (_, i) => `${d.today.slice(0, 8)}${String(i + 1).padStart(2, "0")}`);
  const daily = days.map((date) => ({ label: String(Number(date.slice(8))), note: shortDate(date), value:
    d.deliveries.filter((x) => x.delivery_date === date).reduce((n, x) => n + amount(x.amount), 0)
    + d.companyBills.filter((x) => x.to_date === date).reduce((n, x) => n + amount(x.amount), 0)
    + d.otherIncome.filter((x) => x.income_date === date).reduce((n, x) => n + amount(x.amount), 0)
    - d.expenses.filter((x) => x.expense_date === date && d.categories.find((c) => c.id === x.category_id)?.is_farm_cost).reduce((n, x) => n + amount(x.amount), 0),
  }));
  const monthly = d.monthlyPnl.map((x) => ({ label: longDate(x.month).split(" ")[1], value: amount(x.data?.profit) }));
  const yearSales = d.monthlyPnl.reduce((n, x) => n + amount(x.data?.total_income), 0);
  const yearExpenses = d.monthlyPnl.reduce((n, x) => n + amount(x.data?.farm_expenses), 0);
  return <>
    <header className="flex items-center justify-between gap-3 px-4 pt-5 pb-2 sm:px-6 lg:px-8 lg:pt-8">
      <div><p className="text-[15px] text-muted">{longDate(d.today)}</p><h1 className="font-display text-[24px] font-bold leading-tight lg:text-[30px]">Assalam o Alaikum, {d.settings.owner_name || "Maalik"}</h1></div>
    </header>
    <Body className="mt-2 grid gap-4 lg:grid-cols-3 lg:gap-5 2xl:gap-6">
      <FarmObservances today={d.today} settings={d.settings} className="lg:col-span-3" />
      <MonthCloseReminder today={d.today} goLiveDate={d.settings.go_live_date} />
      <section className="rounded-3xl bg-berseem-deep p-5 text-white lg:col-span-2 lg:p-7 2xl:p-8"><div className="flex items-end justify-between gap-4"><div className="min-w-0">
        <p className="text-[15px] text-[#cfe3cf]">Aaj ka doodh</p><p className="font-display text-[64px] font-extrabold leading-[0.95] tracking-[-0.03em] tnum lg:text-[84px]">{litres(todayMilk).replace(/ L$/, "")}<span className="ml-2 text-[24px] font-bold tracking-normal text-[#cfe3cf]">litre</span></p>
        {missingToday.length === 0 && yesterdayComplete
          ? <p className="mt-2 text-[15px] text-[#cfe3cf]">Kal se {litres(Math.abs(remainingMilk(todayMilk, yMilk)))} {todayMilk < yMilk ? "kam" : "zyada"}</p>
          : missingToday.length > 0 ? <div className="mt-2 text-[15px] text-[#cfe3cf]"><p>{shifts.length === 0 ? "Aaj ka doodh abhi nahi likha" : `${missingToday.map((name) => ({ morning: "Subah", noon: "Dopehr", evening: "Shaam" })[name]).join(", ")} ka doodh abhi nahi likha`}</p><Link href="/doodh/" className="mt-2 inline-flex min-h-10 items-center rounded-xl border border-white px-3 font-semibold text-white">Doodh likhein</Link></div> : null}
        <dl className="mt-5 flex gap-6"><div><dt className="text-[14px] text-[#cfe3cf]">Subah</dt><dd className="font-display text-[24px] font-bold tnum">{litres(morning)}</dd></div>{(noonEnabledOn(d.today,d.milkShiftConfig) || noon > 0) && <div><dt className="text-[14px] text-[#cfe3cf]">Dopehr</dt><dd className="font-display text-[24px] font-bold tnum">{litres(noon)}</dd></div>}<div><dt className="text-[14px] text-[#cfe3cf]">Shaam</dt><dd className="font-display text-[24px] font-bold tnum">{litres(evening)}</dd></div></dl>
        <div className="mt-5 grid gap-2 border-t border-white/20 pt-4 sm:grid-cols-2">
          {milkStock.data ? <><p><span className="block text-sm text-[#cfe3cf]">Chiller ka pichla doodh (income nahi)</span><strong className="text-xl">{litres(milkStock.data.opening_litres)}</strong></p><p><span className="block text-sm text-[#cfe3cf]">Aaj kul available</span><strong className="text-xl">{litres(milkStock.data.available_litres)}</strong></p></>
            : milkStock.isError ? <p role="alert" className="text-sm text-[#ffe2d8] sm:col-span-2">Chiller ka balance nahi khula: {friendlyError(milkStock.error)} <button type="button" onClick={() => void milkStock.refetch()} className="underline">Dobara koshish</button></p>
              : <p role="status" className="text-sm text-[#cfe3cf] sm:col-span-2">Chiller ka pichla balance load ho raha hai…</p>}
        </div>
      </div><MilkCan morning={morning} noon={noon} evening={evening} noonEnabled={noonEnabledOn(d.today,d.milkShiftConfig)} /></div></section>
      <Panel title="Aaj ka hisaab"><dl className="divide-y divide-line"><div className="flex justify-between py-2.5"><dt>Kamai</dt><dd className="font-bold tnum">{money(sale)}</dd></div><div className="flex justify-between py-2.5"><dt>Farm kharcha</dt><dd className="font-bold tnum">{money(expense)}</dd></div><div className="flex justify-between py-2.5"><dt>Munafa</dt><dd className="font-bold tnum">{money(sale - expense)}</dd></div></dl><div className="mt-3 grid grid-cols-2 gap-2"><Link href="/doodh/" className="flex min-h-12 items-center justify-center gap-1 rounded-xl bg-berseem font-semibold text-white"><PlusIcon width={18} />Doodh</Link><Link href="/kharcha/" className="flex min-h-12 items-center justify-center gap-1 rounded-xl border border-berseem font-semibold text-berseem"><PlusIcon width={18} />Kharcha</Link></div></Panel>
      <div className="lg:col-span-2"><ProfitChart daily={daily} monthly={monthly} dailyLabel={`${shortDate(firstDay)} se ${shortDate(d.today)}`} monthlyLabel={`${d.today.slice(0, 4)}, January se ab tak`} year={{ label: `${d.today.slice(0, 4)}, January se ab tak`, sales: yearSales, expenses: yearExpenses }} /></div>
      <div className="grid gap-4"><Panel title={`Janwar (${active.length})`} aside={<Link href="/janwar/" className="text-sm font-semibold text-berseem underline">Sab dekhein</Link>}><dl className="grid grid-cols-2 gap-3">{[["Doodh de rahe", active.filter((a) => a.milking_status === "milking").length],["Gaabhan", d.animalStatus.filter((s) => active.some((a) => a.id === s.id) && s.breeding_status === "pregnant").length],["Khushk", active.filter((a) => a.milking_status === "dry").length],["Bachay", active.filter((a) => a.category === "calf").length]].map(([label,value]) => <div key={label}><dt className="text-sm text-muted">{label}</dt><dd className="font-display text-2xl font-bold tnum">{value}</dd></div>)}</dl></Panel>
        <section id="alerts" className="rounded-2xl border border-line bg-paper p-4"><h2 className="font-display text-[17px] font-bold">Tawajju dein</h2>{d.alerts.length ? <ul className="mt-2 divide-y divide-line">{d.alerts.map((a, i) => <li key={`${a.animal_id}-${a.alert_kind}-${i}`}><Link href={`/janwar/?id=${a.animal_id}`} className="block py-2 text-sm hover:text-berseem">{a.message}</Link></li>)}</ul> : <p className="mt-2 text-sm text-muted">Abhi koi alert nahi.</p>}</section></div>
      <section aria-labelledby="milk-flow-title" className="rounded-2xl border border-line bg-paper p-4 sm:p-5 lg:col-span-3 2xl:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="milk-flow-title" className="font-display text-[17px] font-bold">Aaj ke doodh ka hisaab</h2>
            <p className="mt-1 text-sm text-muted">Khata aur naqad sale, doosre istemal, aur chiller ka stock.</p>
          </div>
          <Link href="/reports/milk/" className="inline-flex min-h-10 items-center rounded-xl px-3 font-semibold text-berseem underline underline-offset-2 hover:bg-berseem-soft">Milk report dekhein</Link>
        </div>
        {milkStock.data ? <dl className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3">
          {[
            ["Khata par diya", milkStock.data.khata_litres],
            ["Naqd sale", milkStock.data.cash_litres],
            ["Muft / khairat", milkStock.data.free_litres],
            ["Ghar / farm", milkStock.data.farm_use_litres],
            ["Zaya", milkStock.data.wasted_litres],
            ["Chiller mein baqi", milkStock.data.remaining_litres],
          ].map(([label, value]) => <div key={label} className="min-w-0 rounded-xl bg-ground px-3 py-3">
            <dt className="text-sm leading-snug text-muted">{label}</dt>
            <dd className="mt-1 font-display text-xl font-bold tnum">{litres(Number(value))}</dd>
          </div>)}
        </dl> : milkStock.isError ? <p role="alert" className="mt-4 rounded-xl bg-udhaar-soft p-3 text-sm text-udhaar">Doodh ka tafseeli hisaab nahi khula: {friendlyError(milkStock.error)} <button type="button" onClick={() => void milkStock.refetch()} className="font-semibold underline">Dobara koshish</button></p>
          : <p role="status" className="mt-4 rounded-xl bg-ground p-3 text-sm text-muted">Doodh ka tafseeli hisaab load ho raha hai…</p>}
      </section>
    </Body>
  </>;
}
