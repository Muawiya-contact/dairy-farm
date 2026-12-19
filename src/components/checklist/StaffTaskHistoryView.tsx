"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DownloadIcon } from "../icons";
import { addDays, todayPK } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { downloadBlob } from "@/lib/export-data";
import { useFarmAccess } from "@/lib/farm-access";
import {
  STAFF_TASK_CATEGORIES, STAFF_TASK_QUERY_KEYS, categoryLabel, formatTime12, historyCsv, loadActiveWorkers,
  loadStaffTaskHistory, loadStaffTaskWorkerStats, type StaffTaskHistoryRow,
} from "@/lib/staff-checklists";
import { field, secondaryButton } from "./TaskSheet";

const PAGE = 50;
const MAX_EXPORT = 5000;

function rangeError(from: string, to: string): string {
  if (!from || !to || from > to) return "Sahi tareekh ka range chunein.";
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 366) return "Ek waqt mein zyada se zyada 1 saal ki history dekhein.";
  return "";
}

const statusText = (row: StaffTaskHistoryRow) => row.status === "done" ? (row.was_late ? "Late mukammal" : "Mukammal") : row.status === "skipped" ? "Skip" : "Baqi";
const statusTone = (row: StaffTaskHistoryRow) => row.status === "done" ? (row.was_late ? "bg-haldi-soft text-haldi-ink" : "bg-berseem-soft text-berseem-deep") : row.status === "skipped" ? "bg-ground text-muted" : "bg-udhaar-soft text-udhaar";

export function StaffTaskHistoryView() {
  const access = useFarmAccess();
  const isOwner = access.role === "admin";
  const today = todayPK();
  const [from, setFrom] = useState(() => addDays(today, -6));
  const [to, setTo] = useState(today);
  const [staffId, setStaffId] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState("");
  const invalid = rangeError(from, to);
  const filters = { from, to, staffId, category, status };
  const history = useQuery({ queryKey: STAFF_TASK_QUERY_KEYS.history({ ...filters, page }), queryFn: () => loadStaffTaskHistory({ ...filters, page, pageSize: PAGE }), enabled: !invalid });
  const stats = useQuery({ queryKey: STAFF_TASK_QUERY_KEYS.stats(from, to), queryFn: () => loadStaffTaskWorkerStats(from, to), enabled: !invalid && isOwner });
  const workers = useQuery({ queryKey: ["staff-tasks", "workers"], queryFn: loadActiveWorkers, enabled: isOwner, staleTime: 60_000 });
  const reset = <T,>(set: (value: T) => void) => (value: T) => { set(value); setPage(0); };
  const total = history.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));

  const exportCsv = async () => {
    setExporting("CSV ban rahi hai…");
    try {
      const rows: StaffTaskHistoryRow[] = [];
      for (let index = 0; rows.length < MAX_EXPORT; index++) {
        const part = await loadStaffTaskHistory({ ...filters, page: index, pageSize: 200 });
        rows.push(...part.items);
        if (part.items.length < 200 || rows.length >= part.total) break;
      }
      downloadBlob(`rozana-kaam-${from}-${to}.csv`, new Blob([historyCsv(rows)], { type: "text/csv;charset=utf-8" }));
      setExporting(rows.length >= MAX_EXPORT ? `Sirf pehli ${MAX_EXPORT} lines export hui. Chhota range chunein.` : "");
    } catch (error) { setExporting(`CSV nahi bani: ${friendlyError(error)}`); }
  };

  return <div className="mt-4 space-y-4">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <label className="text-sm font-semibold">Shuru<input type="date" value={from} max={today} onChange={(event) => reset(setFrom)(event.target.value)} className={field + " mt-1"} /></label>
      <label className="text-sm font-semibold">Aakhir<input type="date" value={to} max={today} onChange={(event) => reset(setTo)(event.target.value)} className={field + " mt-1"} /></label>
      {isOwner && <label className="text-sm font-semibold">Worker<select value={staffId} onChange={(event) => reset(setStaffId)(event.target.value)} className={field + " mt-1"}>
        <option value="">Sab</option>{(workers.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <label className="text-sm font-semibold">Category<select value={category} onChange={(event) => reset(setCategory)(event.target.value)} className={field + " mt-1"}>
        <option value="">Sab</option>{STAFF_TASK_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
      <label className="text-sm font-semibold">Haalat<select value={status} onChange={(event) => reset(setStatus)(event.target.value)} className={field + " mt-1"}>
        <option value="">Sab</option><option value="done">Mukammal</option><option value="pending">Baqi</option><option value="skipped">Skip</option></select></label>
    </div>
    {invalid && <p role="alert" className="text-sm text-rose-700">{invalid}</p>}

    {isOwner && !invalid && stats.data && stats.data.length > 0 && <section aria-label="Worker khulasa" className="overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full min-w-[34rem] text-sm"><thead className="bg-ground text-left text-muted"><tr>
        <th className="p-2 font-semibold">Worker</th><th className="p-2 text-right font-semibold">Kul</th><th className="p-2 text-right font-semibold">Waqt par</th>
        <th className="p-2 text-right font-semibold">Late</th><th className="p-2 text-right font-semibold">Skip</th><th className="p-2 text-right font-semibold">Baqi</th></tr></thead>
        <tbody>{stats.data.map((row) => <tr key={row.staff_id ?? row.staff_name} className="border-t border-line">
          <td className="p-2 font-semibold">{row.staff_name}{row.staff_no ? <span className="ml-1 text-xs font-normal text-muted">{row.staff_no}</span> : null}</td>
          <td className="p-2 text-right">{row.total}</td><td className="p-2 text-right text-berseem">{row.done - row.done_late}</td>
          <td className="p-2 text-right">{row.done_late}</td><td className="p-2 text-right">{row.skipped}</td><td className={`p-2 text-right ${row.still_open ? "font-bold text-udhaar" : ""}`}>{row.still_open}</td></tr>)}</tbody></table>
    </section>}

    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted">{invalid ? "" : history.isPending ? "Load ho raha hai…" : `${total} kaam`}</p>
      <button type="button" onClick={() => void exportCsv()} disabled={!!invalid || total === 0 || exporting === "CSV ban rahi hai…"} className={secondaryButton}><DownloadIcon width={17} height={17} />CSV</button>
    </div>
    {exporting && <p role="status" className="text-sm text-muted">{exporting}</p>}
    {history.isError && <p role="alert" className="text-sm text-udhaar">History nahi khuli: {friendlyError(history.error)} <button type="button" onClick={() => void history.refetch()} className="underline">Dobara</button></p>}
    {!invalid && history.data && (history.data.items.length === 0
      ? <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">Is range mein koi kaam nahi.</p>
      : <ul className="divide-y divide-line rounded-xl border border-line bg-white">{history.data.items.map((row) => <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
          <div className="min-w-0"><p className="font-semibold">{row.title}</p>
            <p className="text-sm text-muted">{row.task_date} · {formatTime12(row.due_time)} · {row.assigned_staff_name} · {categoryLabel(row.category)}</p>
            {(row.skip_reason || row.note) && <p className="mt-0.5 text-sm">{row.skip_reason ? `Wajah: ${row.skip_reason}` : `Note: ${row.note}`}</p>}
            {row.completed_by_staff_name && row.completed_by_staff_name !== row.assigned_staff_name && <p className="mt-0.5 text-xs text-muted">Kiya: {row.completed_by_staff_name}</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${statusTone(row)}`}>{statusText(row)}</span>
            {row.reopened_count > 0 && <span className="text-xs text-muted">{row.reopened_count}× dobara khula</span>}</div>
        </li>)}</ul>)}
    {pages > 1 && !invalid && <nav aria-label="History pages" className="flex items-center justify-center gap-2">
      <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className={secondaryButton}>Pichla</button>
      <span className="text-sm">{page + 1} / {pages}</span>
      <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className={secondaryButton}>Agla</button>
    </nav>}
  </div>;
}
