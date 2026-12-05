"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays } from "@/lib/dates";
import { loadMilkReportDistributionDaily } from "@/lib/reporting";
import { shortDate } from "@/lib/farm-data";
import { friendlyError } from "@/lib/errors";
import { ChartIcon } from "./icons";

const periods = [
  { days: 7, label: "7 Days" }, { days: 30, label: "30 Days" },
  { days: 90, label: "3 Months" }, { days: 365, label: "1 Year" },
] as const;

export default function DashboardMilkTrend({ today }: { today: string }) {
  const [days, setDays] = useState<number>(7);
  const from = addDays(today, -(days - 1));
  const query = useQuery({
    queryKey: ["dashboard-milk-trend", today, days],
    queryFn: () => loadMilkReportDistributionDaily(from, today),
    staleTime: 60_000,
  });
  const rows = query.data ?? [];
  const max = Math.max(1, ...rows.map((row) => Math.max(Number(row.produced_litres), Number(row.cash_litres) + Number(row.khata_litres))));
  const plot = { left: 48, right: 12, top: 16, bottom: 32, width: 720, height: 220 };
  const x = (index: number) => plot.left + (rows.length <= 1 ? 0 : index / (rows.length - 1)) * (plot.width - plot.left - plot.right);
  const y = (value: number) => plot.top + (1 - value / max) * (plot.height - plot.top - plot.bottom);
  const linePath = (values: number[]) => values.map((value, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const tickRows = Array.from({ length: 5 }, (_, index) => max * (1 - index / 4));
  const labelStep = Math.max(1, Math.ceil(rows.length / (days === 7 ? 7 : 6)));

  return <section aria-labelledby="dashboard-milk-trend-title" className="min-w-0 rounded-2xl border border-line bg-white shadow-sm xl:col-span-7">
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-line bg-ground px-3 py-1.5 text-ink sm:px-4">
      <h2 id="dashboard-milk-trend-title" className="flex items-center gap-2 font-display text-sm font-bold sm:text-base"><ChartIcon width={19} height={19} />Milk Production Trend</h2>
      <div role="group" aria-label="Milk trend period" className="flex items-center gap-0.5 rounded-full border border-line bg-white p-0.5">
        {periods.map((period) => <button key={period.days} type="button" aria-pressed={days === period.days} onClick={() => setDays(period.days)} className={`min-h-10 rounded-full px-2 text-[11px] font-bold sm:min-h-8 sm:px-2.5 ${days === period.days ? "bg-berseem text-white" : "text-muted hover:bg-berseem-soft hover:text-berseem-deep"}`}>{period.label}</button>)}
      </div>
    </div>
    <div className="px-2 py-2 sm:px-3">
      <div className="mb-1 flex items-center justify-center gap-4 text-xs font-semibold">
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-emerald-600" />Production</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-sky-500" />Milk Sales</span>
      </div>
      {query.isPending ? <p role="status" className="flex h-[210px] items-center justify-center text-sm text-muted">Milk trend load ho raha hai…</p>
        : query.isError ? <p role="alert" className="flex h-[210px] flex-col items-center justify-center gap-2 px-4 text-center text-sm text-udhaar">Trend nahi khula: {friendlyError(query.error)} <button type="button" onClick={() => void query.refetch()} className="font-semibold underline">Dobara koshish</button></p>
          : rows.length === 0 ? <p className="flex h-[210px] items-center justify-center text-sm text-muted">Is muddat ka koi record nahi mila.</p>
            : <svg viewBox={`0 0 ${plot.width} ${plot.height}`} className="h-[210px] w-full overflow-visible" role="img" aria-label={`Milk production and sales trend for ${days} days`}>
              {tickRows.map((value, index) => <g key={index}>
                <line x1={plot.left} x2={plot.width - plot.right} y1={y(value)} y2={y(value)} stroke="#e5ece7" strokeWidth="1" />
                <text x={plot.left - 7} y={y(value) + 4} textAnchor="end" fill="#536058" fontSize="10">{Math.round(value).toLocaleString("en-PK")}</text>
              </g>)}
              <text x="11" y={plot.height / 2} transform={`rotate(-90 11 ${plot.height / 2})`} textAnchor="middle" fill="#536058" fontSize="10">Litres</text>
              <line x1={plot.left} x2={plot.width - plot.right} y1={plot.height - plot.bottom} y2={plot.height - plot.bottom} stroke="#b9c9be" />
              <path d={linePath(rows.map((row) => Number(row.produced_litres)))} fill="none" stroke="#169447" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <path d={linePath(rows.map((row) => Number(row.cash_litres) + Number(row.khata_litres)))} fill="none" stroke="#258ee8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              {rows.map((row, index) => <g key={row.report_date}>
                <circle cx={x(index)} cy={y(Number(row.produced_litres))} r="3.2" fill="#169447" tabIndex={0} aria-label={`${shortDate(row.report_date)} production ${Number(row.produced_litres).toLocaleString("en-PK")} litres`}><title>{shortDate(row.report_date)} · Production {Number(row.produced_litres).toLocaleString("en-PK")} L</title></circle>
                <circle cx={x(index)} cy={y(Number(row.cash_litres) + Number(row.khata_litres))} r="3.2" fill="#258ee8" tabIndex={0} aria-label={`${shortDate(row.report_date)} sales ${(Number(row.cash_litres) + Number(row.khata_litres)).toLocaleString("en-PK")} litres`}><title>{shortDate(row.report_date)} · Sales {(Number(row.cash_litres) + Number(row.khata_litres)).toLocaleString("en-PK")} L</title></circle>
                {index % labelStep === 0 && <text x={x(index)} y={plot.height - 9} textAnchor="middle" fill="#536058" fontSize="10">{shortDate(row.report_date)}</text>}
              </g>)}
            </svg>}
    </div>
  </section>;
}
