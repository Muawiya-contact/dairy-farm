"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { monthStart } from "@/lib/dates";
import { loadFinancialTrends } from "@/lib/financial-report";
import { amount, type Pnl } from "@/lib/farm-data";
import { friendlyError } from "@/lib/errors";
import { ChartIcon } from "./icons";

type MonthlyPnl = { month: string; data: Pnl }[];
type Bucket = { label: string; income: number; expenses: number; description: string };
const formatPKR = (value: number) => `Rs ${Math.round(value).toLocaleString("en-PK")}`;

export default function DashboardFinancialOverview({ today, monthlyPnl }: { today: string; monthlyPnl: MonthlyPnl }) {
  const [view, setView] = useState<"monthly" | "yearly">("monthly");
  const month = useQuery({
    queryKey: ["dashboard-financial-month", today.slice(0, 7)],
    queryFn: () => loadFinancialTrends(monthStart(today), today),
    enabled: view === "monthly",
    staleTime: 60_000,
  });
  const rows: Bucket[] = view === "monthly"
    ? (month.data ?? []).map((row) => ({
      label: String(Number(row.bucket_start.slice(8))), income: amount(row.total_income),
      expenses: amount(row.farm_expenses) + amount(row.home_expenses),
      description: new Date(`${row.bucket_start}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
    }))
    : monthlyPnl.filter((row) => row.month.startsWith(today.slice(0, 4))).map((row) => ({
      label: new Date(`${row.month}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
      income: amount(row.data.total_income), expenses: amount(row.data.farm_expenses) + amount(row.data.personal_expenses),
      description: new Date(`${row.month}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
    }));
  const max = Math.max(1, ...rows.map((row) => Math.max(row.income, row.expenses)));
  const chart = { width: 720, height: 190, left: 44, right: 8, top: 10, bottom: 30 };
  const groupWidth = (chart.width - chart.left - chart.right) / Math.max(rows.length, 1);
  const plotHeight = chart.height - chart.top - chart.bottom;
  const yTicks = Array.from({ length: 4 }, (_, index) => max * (1 - index / 3));
  const loading = view === "monthly" && month.isPending;
  const error = view === "monthly" ? month.error : null;

  return <section aria-labelledby="dashboard-financial-title" className="min-w-0 rounded-2xl border border-line bg-white shadow-sm">
    <div className="flex min-h-10 items-center justify-between gap-2 rounded-t-2xl border-b border-line bg-ground px-3 py-1.5 text-ink sm:px-4">
      <h2 id="dashboard-financial-title" className="flex items-center gap-2 font-display text-sm font-bold sm:text-base"><ChartIcon width={18} height={18} />Financial Overview</h2>
      <div role="group" aria-label="Financial overview period" className="flex gap-0.5 rounded-full border border-line bg-white p-0.5">
        {(["monthly", "yearly"] as const).map((key) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={`min-h-8 rounded-full px-2.5 text-[11px] font-bold capitalize ${view === key ? "bg-berseem text-white" : "text-muted hover:bg-berseem-soft hover:text-berseem-deep"}`}>{key === "monthly" ? "Monthly" : "Yearly"}</button>)}
      </div>
    </div>
    <div className="px-2 py-2 sm:px-3">
      <div className="mb-1 flex items-center justify-center gap-4 text-[11px] font-semibold">
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Income</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-amber-400" />Expenses</span>
      </div>
      {loading ? <p role="status" className="flex h-36 items-center justify-center text-sm text-muted">Financial data load ho raha hai…</p>
        : error ? <p role="alert" className="flex h-36 flex-col items-center justify-center gap-2 px-3 text-center text-sm text-udhaar">Financial chart nahi khula: {friendlyError(error)} <button type="button" onClick={() => void month.refetch()} className="font-semibold underline">Dobara koshish</button></p>
          : rows.length === 0 ? <p className="flex h-36 items-center justify-center text-sm text-muted">Abhi financial records nahi hain.</p>
            : <svg viewBox={`0 0 ${chart.width} ${chart.height}`} className="h-36 w-full" role="img" aria-label={view === "monthly" ? "Current month daily income and expenses" : "Year to date monthly income and expenses"}>
              {yTicks.map((value, index) => {
                const y = chart.top + (index / (yTicks.length - 1)) * plotHeight;
                return <g key={index}><line x1={chart.left} x2={chart.width - chart.right} y1={y} y2={y} stroke="#e5ece7" />
                  <text x={chart.left - 5} y={y + 3} textAnchor="end" fill="#536058" fontSize="9">{value >= 1000 ? `${Math.round(value / 1000)}k` : Math.round(value)}</text></g>;
              })}
              {rows.map((row, index) => {
                const x = chart.left + index * groupWidth + groupWidth * 0.17;
                const barWidth = Math.max(3, Math.min(12, groupWidth * 0.27));
                const incomeHeight = row.income / max * plotHeight;
                const expenseHeight = row.expenses / max * plotHeight;
                return <g key={`${row.label}-${index}`}>
                  <rect x={x} y={chart.top + plotHeight - incomeHeight} width={barWidth} height={incomeHeight} rx="2" fill="#28b652"><title>{row.description} · Income {formatPKR(row.income)}</title></rect>
                  <rect x={x + barWidth + 3} y={chart.top + plotHeight - expenseHeight} width={barWidth} height={expenseHeight} rx="2" fill="#f5b21d"><title>{row.description} · Expenses {formatPKR(row.expenses)}</title></rect>
                  {(index % Math.max(1, Math.ceil(rows.length / 6)) === 0 || index === rows.length - 1) && <text x={chart.left + index * groupWidth + groupWidth / 2} y={chart.height - 10} textAnchor="middle" fill="#536058" fontSize="9">{row.label}</text>}
                </g>;
              })}
            </svg>}
      <p className="px-1 text-[10px] text-muted">{view === "monthly" ? "Current month · recorded income and expenses" : `${today.slice(0, 4)} · monthly totals from the farm ledger`}</p>
    </div>
  </section>;
}
