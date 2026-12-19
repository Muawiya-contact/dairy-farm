"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CircleCheckIcon } from "../icons";
import { todayPK } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { can, useFarmAccess } from "@/lib/farm-access";
import { STAFF_TASK_QUERY_KEYS, ensureStaffTasks, formatTime12, loadStaffChecklistSummary } from "@/lib/staff-checklists";

/** Home "Aaj ke kaam" card: progress, late count and the next task. */
export function TodayTasksCard({ className = "" }: { className?: string }) {
  const access = useFarmAccess();
  const allowed = can(access, "tasks.view");
  const mine = !can(access, "workers.view");
  const today = todayPK();
  const ensure = useQuery({ queryKey: ["staff-tasks", "ensure", today], queryFn: ensureStaffTasks, staleTime: 5 * 60_000, retry: false, enabled: allowed });
  const summary = useQuery({ queryKey: STAFF_TASK_QUERY_KEYS.summary(today, mine), queryFn: () => loadStaffChecklistSummary(today, mine), enabled: allowed && !ensure.isPending, refetchInterval: 60_000 });
  if (!allowed) return null;
  const s = summary.data;
  const percent = s && s.total ? Math.round((s.done / s.total) * 100) : 0;
  return <section className={`rounded-2xl border border-line bg-white p-4 shadow-sm ${className}`}>
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold"><CircleCheckIcon width={18} height={18} className="text-berseem" />{mine ? "Mere aaj ke kaam" : "Aaj ke kaam"}</h2>
      {s && s.late > 0 && <span className="rounded-full bg-udhaar-soft px-2.5 py-0.5 text-sm font-bold text-udhaar">{s.late} late</span>}
    </div>
    {summary.isPending ? <p role="status" className="mt-2 text-sm text-muted">Load ho raha hai…</p>
      : summary.isError ? <p role="alert" className="mt-2 text-sm text-udhaar">Kaam nahi khule: {friendlyError(summary.error)} <button type="button" onClick={() => void summary.refetch()} className="underline">Dobara</button></p>
      : !s || s.total === 0 && s.late === 0 ? <p className="mt-2 text-sm text-muted">Aaj ke liye koi kaam nahi.{mine ? "" : " Roz ke kaam ka template banayein."}</p>
      : <>
        <p className="mt-2 text-sm"><strong className="text-xl">{s.done}</strong> / {s.total} mukammal{s.pending ? ` · ${s.pending} baqi` : ""}</p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-ground"><div className="h-full bg-berseem" style={{ width: `${percent}%` }} /></div>
        {s.next_title && <p className="mt-2 text-sm text-muted">Agla: <span className="font-semibold text-ink">{s.next_title}</span> · {formatTime12(s.next_due)}</p>}
      </>}
    <Link href="/workers/checklist/" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-berseem px-4 font-semibold text-white">Checklist kholein →</Link>
  </section>;
}
