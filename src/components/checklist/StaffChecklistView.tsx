"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, ClockIcon, MoreVerticalIcon, WarningIcon } from "../icons";
import { todayPK } from "@/lib/dates";
import { friendlyError } from "@/lib/errors";
import { can, useFarmAccess } from "@/lib/farm-access";
import {
  GROUP_LABELS, SKIP_REASONS, STAFF_TASK_QUERY_KEYS, categoryLabel, completeStaffTask, ensureStaffTasks, formatTime12,
  lateLabel, loadActiveWorkers, loadStaffChecklist, loadStaffChecklistSummary, reassignStaffTask, reopenStaffTask,
  skipOldStaffTasks, skipStaffTask, taskGroup, type StaffTask, type TaskGroup,
} from "@/lib/staff-checklists";
import { TaskSheet, field, primaryButton, secondaryButton } from "./TaskSheet";

const FILTERS = [
  { key: "all", label: "Sab" }, { key: "pending", label: "Baqi" }, { key: "late", label: "Late" },
  { key: "done", label: "Mukammal" }, { key: "skipped", label: "Skip" },
] as const;
type Filter = typeof FILTERS[number]["key"];
type Dialog =
  | { kind: "skip"; task: StaffTask } | { kind: "reopen"; task: StaffTask } | { kind: "reassign"; task: StaffTask }
  | { kind: "complete"; task: StaffTask } | { kind: "skipOld" };

const categoryTone: Record<string, string> = {
  doodh: "bg-neel-soft text-neel", safai: "bg-ground text-ink", chara: "bg-berseem-soft text-berseem-deep",
  nasl: "bg-haldi-soft text-haldi-ink", sehat: "bg-udhaar-soft text-udhaar", doosra: "bg-ground text-muted",
};

/** Detail of ALREADY_DONE is "name|time" so the farmer sees who beat him to it. */
function taskError(error: unknown): string {
  const detail = (error as { details?: string } | null)?.details;
  const base = friendlyError(error);
  if (/ALREADY_DONE/.test(String((error as { message?: string })?.message)) && detail?.includes("|")) {
    const [who, at] = detail.split("|");
    return `${base}${who ? ` ${who} ne` : ""}${at ? ` ${at} par` : ""} kiya.`;
  }
  return base;
}

export function StaffChecklistView() {
  const access = useFarmAccess();
  const isOwner = access.role === "admin";
  const mine = !can(access, "workers.view");
  const canAct = can(access, "tasks.edit");
  const today = todayPK();
  const client = useQueryClient();
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState<Filter>("all");
  const [worker, setWorker] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo?: StaffTask } | null>(null);
  const [problem, setProblem] = useState("");
  const isToday = day === today;

  // Lazily create today's rows from templates (idempotent, max 7 days back-fill).
  const ensure = useQuery({ queryKey: ["staff-tasks", "ensure", today], queryFn: ensureStaffTasks, staleTime: 5 * 60_000, retry: false });
  const ready = !ensure.isPending;
  const list = useQuery({ queryKey: STAFF_TASK_QUERY_KEYS.checklist(day, mine), queryFn: () => loadStaffChecklist(day, mine), enabled: ready, refetchInterval: isToday ? 60_000 : false });
  const summary = useQuery({ queryKey: STAFF_TASK_QUERY_KEYS.summary(day, mine), queryFn: () => loadStaffChecklistSummary(day, mine), enabled: ready, refetchInterval: isToday ? 60_000 : false });
  const workers = useQuery({ queryKey: ["staff-tasks", "workers"], queryFn: loadActiveWorkers, enabled: isOwner, staleTime: 60_000 });

  const refresh = () => client.invalidateQueries({ queryKey: STAFF_TASK_QUERY_KEYS.all });
  const fail = (error: unknown) => {
    setProblem(taskError(error));
    if (/STALE|ALREADY_DONE|NOT_FOUND|SKIPPED|NOT_PENDING/.test(String((error as { message?: string })?.message))) void refresh();
  };

  const complete = useMutation({
    mutationFn: (input: { task: StaffTask; doneBy?: string | null; note?: string }) => completeStaffTask(input.task, { doneByStaffId: input.doneBy, note: input.note }),
    onMutate: () => setProblem(""),
    onSuccess: (row, input) => { setDialog(null); setNotice({ text: `"${input.task.title}" mukammal ho gaya.`, undo: isToday ? { ...input.task, version: row.version } : undefined }); void refresh(); },
    onError: fail,
  });
  const action = useMutation({
    mutationFn: async (run: () => Promise<unknown>) => run(),
    onMutate: () => setProblem(""),
    onSuccess: () => { setDialog(null); void refresh(); },
    onError: fail,
  });

  const rows = useMemo(() => (list.data ?? [])
    .filter((task) => !worker || task.assigned_staff_id === worker)
    .filter((task) => filter === "all" ? true : filter === "late" ? task.status === "pending" && task.is_late
      : filter === "pending" ? task.status === "pending" && !task.is_late : task.status === filter), [list.data, filter, worker]);
  const grouped = useMemo(() => {
    const out: Record<TaskGroup, StaffTask[]> = { late: [], subah: [], dopehr: [], shaam: [] };
    for (const task of rows) out[taskGroup(task)].push(task);
    return out;
  }, [rows]);
  const s = summary.data;
  const percent = s && s.total ? Math.round((s.done / s.total) * 100) : 0;
  const carried = (list.data ?? []).filter((task) => task.carried_over && task.status === "pending").length;

  return <div className="mt-4 space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm font-semibold">Tareekh
        <input type="date" value={day} max={today} onChange={(event) => setDay(event.target.value || today)} className={field + " mt-1 w-44"} />
      </label>
      {!isToday && <button type="button" onClick={() => setDay(today)} className={secondaryButton}>Aaj par wapas</button>}
      {isOwner && <label className="text-sm font-semibold">Worker
        <select value={worker} onChange={(event) => setWorker(event.target.value)} className={field + " mt-1 w-52"}>
          <option value="">Sab workers</option>
          {(workers.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}{item.worker_no ? ` · ${item.worker_no}` : ""}</option>)}
        </select></label>}
      {mine && <p className="text-sm text-muted">Sirf aap ke kaam dikh rahe hain.</p>}
    </div>

    {ensure.isError && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Aaj ke naye kaam nahi ban sake: {friendlyError(ensure.error)} <button type="button" onClick={() => void ensure.refetch()} className="font-semibold underline">Dobara</button></p>}
    {problem && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{problem}</p>}
    {notice && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
      <span>{notice.text}</span>
      <span className="flex gap-2">
        {notice.undo && canAct && <button type="button" disabled={action.isPending} onClick={() => { const task = notice.undo!; setNotice(null); action.mutate(() => reopenStaffTask(task, "Ghalti se tick hua")); }} className="min-h-11 rounded-lg px-2 font-semibold underline">Wapas karein</button>}
        <button type="button" onClick={() => setNotice(null)} className="min-h-11 rounded-lg px-2 font-semibold">Theek hai</button>
      </span>
    </div>}

    <section aria-label="Aaj ka khulasa" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {[{ label: isToday ? "Aaj ke kaam" : "Kul kaam", value: s?.total }, { label: "Mukammal", value: s?.done, tone: "text-berseem" },
        { label: "Baqi", value: s?.pending }, { label: "Late", value: s?.late, tone: s?.late ? "text-udhaar" : "" }].map((card) =>
        <div key={card.label} className="rounded-xl border border-line bg-ground p-3"><p className="text-sm text-muted">{card.label}</p>
          <strong className={`text-2xl ${card.tone ?? ""}`}>{summary.isPending ? "…" : card.value ?? 0}</strong></div>)}
    </section>
    {s && s.total > 0 && <div>
      <div className="h-2 overflow-hidden rounded-full bg-ground" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Mukammal kaam"><div className="h-full bg-berseem" style={{ width: `${percent}%` }} /></div>
      <p className="mt-1 text-sm text-muted">{percent}% mukammal{s.next_title && isToday ? ` · Agla: ${s.next_title} ${formatTime12(s.next_due)}` : ""}</p>
    </div>}

    <div role="group" aria-label="Task status" className="flex flex-wrap gap-2">
      {FILTERS.map((item) => <button key={item.key} type="button" aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}
        className={"min-h-11 rounded-xl border px-3 text-sm font-semibold " + (filter === item.key ? "border-berseem bg-berseem text-white" : "border-line bg-white")}>{item.label}</button>)}
    </div>

    {isOwner && isToday && carried > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <span><WarningIcon width={16} height={16} className="mr-1 inline" />{carried} purane din ke kaam abhi baqi hain.</span>
      <button type="button" onClick={() => setDialog({ kind: "skipOld" })} className="min-h-11 rounded-lg px-2 font-semibold underline">Sab purane skip karein</button>
    </div>}

    {list.isPending ? <p role="status" className="text-sm text-muted">Kaam load ho rahe hain…</p>
      : list.isError ? <p role="alert" className="text-sm text-udhaar">Checklist nahi khuli: {friendlyError(list.error)} <button type="button" onClick={() => void list.refetch()} className="underline">Dobara</button></p>
      : (list.data ?? []).length === 0 ? <EmptyState isOwner={isOwner} isToday={isToday} />
      : rows.length === 0 ? <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">Is filter mein koi kaam nahi.</p>
      : (Object.keys(GROUP_LABELS) as TaskGroup[]).filter((group) => grouped[group].length).map((group) =>
        <section key={group} aria-label={GROUP_LABELS[group]} className={`rounded-xl border p-2 sm:p-3 ${group === "late" ? "border-rose-200 bg-rose-50/40" : "border-line bg-white"}`}>
          <h3 className={`px-1 pb-2 font-bold ${group === "late" ? "text-udhaar" : ""}`}>{GROUP_LABELS[group]} <span className="text-sm font-normal text-muted">({grouped[group].length})</span></h3>
          <ul className="space-y-2">{grouped[group].map((task) => <TaskRow key={task.id} task={task} today={today} canAct={canAct} isOwner={isOwner}
            busy={complete.isPending && complete.variables?.task.id === task.id}
            onComplete={() => complete.mutate({ task })} onDialog={setDialog} />)}</ul>
        </section>)}

    {dialog?.kind === "skip" && <ReasonSheet title="Kaam skip karein" task={dialog.task} chips={[...SKIP_REASONS]} confirm="Skip karein" busy={action.isPending}
      onClose={() => setDialog(null)} onSave={(reason) => action.mutate(() => skipStaffTask(dialog.task, reason))} />}
    {dialog?.kind === "reopen" && <ReasonSheet title="Dobara kholein" task={dialog.task} chips={["Ghalti se tick hua", "Kaam theek nahi hua"]} confirm="Dobara kholein" busy={action.isPending}
      onClose={() => setDialog(null)} onSave={(reason) => action.mutate(() => reopenStaffTask(dialog.task, reason))} />}
    {dialog?.kind === "skipOld" && <ReasonSheet title="Purane baqi kaam skip karein" chips={["Din guzar gaya", "Chutti thi"]} confirm={`${carried} kaam skip karein`} busy={action.isPending}
      onClose={() => setDialog(null)} onSave={(reason) => action.mutate(() => skipOldStaffTasks(today, reason))} />}
    {dialog?.kind === "reassign" && <WorkerSheet title="Doosre worker ko dein" task={dialog.task} workers={workers.data ?? []} busy={action.isPending} confirm="Worker badlein"
      onClose={() => setDialog(null)} onSave={(staffId) => action.mutate(() => reassignStaffTask(dialog.task, staffId))} />}
    {dialog?.kind === "complete" && <WorkerSheet title="Note ke saath mukammal" task={dialog.task} workers={workers.data ?? []} busy={complete.isPending} confirm="Mukammal karein" withNote
      onClose={() => setDialog(null)} onSave={(staffId, note) => complete.mutate({ task: dialog.task, doneBy: staffId, note })} />}
  </div>;
}

function EmptyState({ isOwner, isToday }: { isOwner: boolean; isToday: boolean }) {
  return <div className="rounded-xl border border-dashed border-line p-5 text-center">
    <p className="font-semibold">{isToday ? "Aaj ke liye koi kaam nahi." : "Is din koi kaam darj nahi tha."}</p>
    {isOwner && isToday && <><p className="mt-1 text-sm text-muted">Roz ke kaam (doodh, safai, chara) ka template banayein — har din khud checklist mein aayenge.</p>
      <Link href="/workers/templates/?new=1" className={primaryButton + " mt-3"}>Pehla template banayein</Link></>}
  </div>;
}

function TaskRow({ task, today, canAct, isOwner, busy, onComplete, onDialog }: {
  task: StaffTask; today: string; canAct: boolean; isOwner: boolean; busy: boolean; onComplete: () => void; onDialog: (dialog: Dialog) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState(false);
  const done = task.status === "done";
  const skipped = task.status === "skipped";
  const canReopen = canAct && !(task.status === "pending") && task.task_date === today;
  return <li className={`rounded-xl border bg-white p-3 ${task.is_late && task.status === "pending" ? "border-rose-200" : "border-line"}`}>
    <div className="flex items-start gap-3">
      {task.status === "pending" && canAct
        ? <button type="button" onClick={onComplete} disabled={busy} aria-label={`${task.title} mukammal karein`}
            className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl border-2 border-berseem text-berseem hover:bg-berseem hover:text-white disabled:opacity-60">
            {busy ? <span aria-hidden="true">…</span> : <CheckIcon width={22} height={22} />}</button>
        : <span aria-hidden="true" className={`flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl ${done ? "bg-berseem text-white" : skipped ? "bg-ground text-muted" : "border-2 border-line text-muted"}`}>
            {done ? <CheckIcon width={22} height={22} /> : skipped ? "—" : <ClockIcon width={20} height={20} />}</span>}
      <div className="min-w-0 flex-1">
        <p className={`font-semibold ${done || skipped ? "text-muted line-through decoration-1" : ""}`}>{task.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
          <span>{formatTime12(task.due_time)}</span><span aria-hidden="true">·</span><span>{task.assigned_staff_name}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${categoryTone[task.category] ?? "bg-ground"}`}>{categoryLabel(task.category)}</span>
          {task.status === "pending" && task.is_late && <span className="rounded-full bg-udhaar-soft px-2 py-0.5 text-xs font-bold text-udhaar">{lateLabel(task, today)}</span>}
        </p>
        {done && <p className="mt-1 text-sm text-berseem">Mukammal{task.completed_by_staff_name ? ` · ${task.completed_by_staff_name}` : ""}{task.completed_at ? ` · ${new Date(task.completed_at).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi" })}` : ""}</p>}
        {skipped && <p className="mt-1 text-sm text-muted">Skip: {task.skip_reason}</p>}
        {task.note && <p className="mt-1 text-sm">Note: {task.note}</p>}
        {task.instructions && <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="mt-1 min-h-9 text-sm font-semibold text-berseem underline">{open ? "Hidayat chhupayein" : "Hidayat dekhein"}</button>}
        {open && task.instructions && <p className="mt-1 whitespace-pre-line rounded-lg bg-ground p-2 text-sm">{task.instructions}</p>}
      </div>
      {canAct && <div className="relative shrink-0" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false); }} onKeyDown={(event) => { if (event.key === "Escape") setMenu(false); }}>
        <button type="button" onClick={() => setMenu((value) => !value)} aria-expanded={menu} aria-label={`${task.title} ke options`} className="flex min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-ground"><MoreVerticalIcon width={18} height={18} /></button>
        {menu && <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-56 rounded-xl border border-line bg-white p-1 shadow-xl">
          {[task.status === "pending" && isOwner && { label: "Note / kisi aur ne kiya", run: () => onDialog({ kind: "complete", task }) },
            task.status === "pending" && { label: "Skip karein", run: () => onDialog({ kind: "skip", task }) },
            task.status === "pending" && isOwner && { label: "Doosre worker ko dein", run: () => onDialog({ kind: "reassign", task }) },
            canReopen && { label: "Dobara kholein", run: () => onDialog({ kind: "reopen", task }) }]
            .filter(Boolean).map((item) => { const entry = item as { label: string; run: () => void };
              return <button key={entry.label} type="button" role="menuitem" onClick={() => { setMenu(false); entry.run(); }} className="block min-h-11 w-full rounded-lg px-3 text-left text-sm hover:bg-ground">{entry.label}</button>; })}
          {task.status !== "pending" && !canReopen && <p className="px-3 py-2 text-sm text-muted">Purana kaam — sirf record.</p>}
        </div>}
      </div>}
    </div>
  </li>;
}

function ReasonSheet({ title, task, chips, confirm, busy, onClose, onSave }: {
  title: string; task?: StaffTask; chips: string[]; confirm: string; busy: boolean; onClose: () => void; onSave: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const valid = reason.trim().length >= 3 && reason.trim().length <= 200;
  return <TaskSheet title={title} sub={task ? `${task.title} · ${formatTime12(task.due_time)} · ${task.assigned_staff_name}` : undefined} busy={busy} onClose={onClose}
    footer={<><button type="button" onClick={onClose} disabled={busy} className={secondaryButton}>Wapas</button>
      <button type="button" onClick={() => onSave(reason)} disabled={!valid || busy} className={primaryButton}>{busy ? "Save ho raha hai…" : confirm}</button></>}>
    <div className="flex flex-wrap gap-2">{chips.map((chip) => <button key={chip} type="button" aria-pressed={reason === chip} onClick={() => setReason(chip)}
      className={"min-h-11 rounded-xl border px-3 text-sm font-semibold " + (reason === chip ? "border-berseem bg-berseem-soft text-berseem-deep" : "border-line bg-white")}>{chip}</button>)}</div>
    <label className="block text-sm font-semibold">Wajah (zaroori)
      <input value={reason} maxLength={200} onChange={(event) => setReason(event.target.value)} placeholder="Kam az kam 3 harf" className={field + " mt-1"} /></label>
    {reason && !valid && <p className="text-sm text-udhaar">Wajah kam az kam 3 harf ki likhein.</p>}
  </TaskSheet>;
}

function WorkerSheet({ title, task, workers, busy, confirm, withNote = false, onClose, onSave }: {
  title: string; task: StaffTask; workers: { id: string; name: string; worker_no: string | null }[]; busy: boolean; confirm: string; withNote?: boolean;
  onClose: () => void; onSave: (staffId: string, note: string) => void;
}) {
  const [staffId, setStaffId] = useState(withNote ? task.assigned_staff_id ?? "" : "");
  const [note, setNote] = useState("");
  const valid = !!staffId && (withNote || staffId !== task.assigned_staff_id) && note.length <= 500;
  return <TaskSheet title={title} sub={`${task.title} · ${formatTime12(task.due_time)}`} busy={busy} onClose={onClose}
    footer={<><button type="button" onClick={onClose} disabled={busy} className={secondaryButton}>Wapas</button>
      <button type="button" onClick={() => onSave(staffId, note)} disabled={!valid || busy} className={primaryButton}>{busy ? "Save ho raha hai…" : confirm}</button></>}>
    <label className="block text-sm font-semibold">{withNote ? "Kis ne kiya" : "Naya worker"}
      <select value={staffId} onChange={(event) => setStaffId(event.target.value)} className={field + " mt-1"}>
        <option value="">Worker chunein</option>
        {workers.map((item) => <option key={item.id} value={item.id}>{item.name}{item.worker_no ? ` · ${item.worker_no}` : ""}{item.id === task.assigned_staff_id ? " (abhi)" : ""}</option>)}
      </select></label>
    {!withNote && <p className="text-sm text-muted">Sirf aaj ka yeh kaam badlega. Roz ke liye template mein worker badlein.</p>}
    {withNote && <label className="block text-sm font-semibold">Note (ikhtiyari)
      <textarea value={note} maxLength={500} rows={3} onChange={(event) => setNote(event.target.value)} className={field + " mt-1 py-2"} /></label>}
  </TaskSheet>;
}
