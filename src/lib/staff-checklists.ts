import { getSupabase } from "./supabase";

/**
 * #146 Rozana Checklist data layer. Every write goes through a database RPC
 * (see 20261218200000_staff_daily_checklists.sql); "late" is calculated in SQL
 * from the farm clock and never stored.
 */
export type StaffTaskCategory = "doodh" | "safai" | "chara" | "nasl" | "sehat" | "doosra";
export type StaffTaskStatus = "pending" | "done" | "skipped";

export const STAFF_TASK_CATEGORIES: { value: StaffTaskCategory; label: string }[] = [
  { value: "doodh", label: "Doodh" },
  { value: "safai", label: "Safai" },
  { value: "chara", label: "Chara" },
  { value: "nasl", label: "Nasl" },
  { value: "sehat", label: "Sehat" },
  { value: "doosra", label: "Doosra" },
];
export const categoryLabel = (value: string) => STAFF_TASK_CATEGORIES.find((item) => item.value === value)?.label ?? value;

export const SKIP_REASONS = ["Barish", "Chutti", "Zaroorat nahi", "Saman nahi tha"] as const;

/** Monday first; bit = ISO weekday - 1, matching the database mask. */
export const WEEK_DAYS = [
  { bit: 1, short: "Pir", long: "Pir" },
  { bit: 2, short: "Man", long: "Mangal" },
  { bit: 4, short: "Budh", long: "Budh" },
  { bit: 8, short: "Jum'r", long: "Jumeraat" },
  { bit: 16, short: "Juma", long: "Juma" },
  { bit: 32, short: "Hafta", long: "Hafta" },
  { bit: 64, short: "Itw", long: "Itwar" },
] as const;
export const ALL_DAYS = 127;

export type StaffTask = {
  id: string;
  template_id: string | null;
  task_date: string;
  title: string;
  category: StaffTaskCategory;
  instructions: string | null;
  due_time: string;
  assigned_staff_id: string | null;
  assigned_staff_name: string;
  assigned_staff_no: string | null;
  status: StaffTaskStatus;
  is_late: boolean;
  late_minutes: number | null;
  carried_over: boolean;
  completed_at: string | null;
  completed_by_staff_name: string | null;
  skip_reason: string | null;
  note: string | null;
  version: number;
};

export type StaffChecklistSummary = {
  total: number; done: number; pending: number; skipped: number; late: number;
  late_carried: number; upcoming_hour: number; next_title: string | null; next_due: string | null;
};

export type StaffTaskTemplate = {
  id: string;
  title: string;
  category: StaffTaskCategory;
  assigned_staff_id: string | null;
  due_time: string;
  days_of_week: number;
  start_date: string;
  end_date: string | null;
  instructions: string | null;
  active: boolean;
  version: number;
};

export type StaffTaskTemplateInput = {
  id: string | null;
  version: number | null;
  title: string;
  category: StaffTaskCategory;
  staffId: string;
  dueTime: string;
  daysOfWeek: number;
  startDate: string;
  endDate: string | null;
  instructions: string;
  applyToToday: boolean;
};

export type StaffTaskHistoryRow = {
  id: string; task_date: string; title: string; category: StaffTaskCategory; due_time: string;
  assigned_staff_name: string; assigned_staff_no: string | null; status: StaffTaskStatus;
  completed_at: string | null; completed_by_staff_name: string | null; skip_reason: string | null;
  note: string | null; was_late: boolean; reopened_count: number; total_count: number;
};

export type StaffTaskWorkerStat = {
  staff_id: string | null; staff_name: string; staff_no: string | null; total: number; done: number;
  done_late: number; skipped: number; still_open: number;
};

export type ActiveWorker = { id: string; name: string; worker_no: string | null };

export const STAFF_TASK_QUERY_KEYS = {
  all: ["staff-tasks"] as const,
  checklist: (date: string, mine: boolean) => ["staff-tasks", "checklist", date, mine] as const,
  summary: (date: string, mine: boolean) => ["staff-tasks", "summary", date, mine] as const,
  templates: ["staff-tasks", "templates"] as const,
  history: (key: unknown) => ["staff-tasks", "history", key] as const,
  stats: (from: string, to: string) => ["staff-tasks", "stats", from, to] as const,
};

// The RPCs are new in this PR; database.types.ts is regenerated after the
// staging migration (npm run db:types). Until then call them through one
// narrowly typed helper instead of scattering casts.
type RpcResult = { data: unknown; error: Error | null };
function rpc(name: string, args: Record<string, unknown>, timeoutMs = 15_000): Promise<RpcResult> {
  const client = getSupabase() as unknown as {
    rpc: (fn: string, params: Record<string, unknown>) => { abortSignal: (signal: AbortSignal) => PromiseLike<RpcResult> };
  };
  return Promise.resolve(client.rpc(name, args).abortSignal(AbortSignal.timeout(timeoutMs)));
}
async function call<T>(name: string, args: Record<string, unknown>, timeoutMs?: number): Promise<T> {
  const { data, error } = await rpc(name, args, timeoutMs);
  if (error) throw error;
  return data as T;
}

const num = (value: unknown) => Number(value ?? 0);

export async function ensureStaffTasks(): Promise<number> {
  return num(await call<number>("ensure_staff_tasks", {}));
}

export async function loadStaffChecklist(date: string, mine: boolean): Promise<StaffTask[]> {
  const rows = await call<StaffTask[] | null>("staff_checklist", { p_date: date, p_mine: mine, p_limit: 500 });
  return (rows ?? []).map((row) => ({ ...row, late_minutes: row.late_minutes == null ? null : num(row.late_minutes), version: num(row.version) }));
}

export async function loadStaffChecklistSummary(date: string, mine: boolean): Promise<StaffChecklistSummary> {
  const rows = await call<StaffChecklistSummary[] | null>("staff_checklist_summary", { p_date: date, p_mine: mine });
  const row = rows?.[0];
  return {
    total: num(row?.total), done: num(row?.done), pending: num(row?.pending), skipped: num(row?.skipped),
    late: num(row?.late), late_carried: num(row?.late_carried), upcoming_hour: num(row?.upcoming_hour),
    next_title: row?.next_title ?? null, next_due: row?.next_due ?? null,
  };
}

export async function completeStaffTask(task: Pick<StaffTask, "id" | "version">, input: { doneByStaffId?: string | null; note?: string } = {}) {
  return call<StaffTask>("complete_staff_task", {
    p_task_id: task.id, p_expected_version: task.version,
    p_done_by_staff_id: input.doneByStaffId ?? null, p_completed_at: null, p_note: input.note?.trim() || null,
  });
}
export async function skipStaffTask(task: Pick<StaffTask, "id" | "version">, reason: string) {
  return call<StaffTask>("skip_staff_task", { p_task_id: task.id, p_expected_version: task.version, p_reason: reason.trim() });
}
export async function reopenStaffTask(task: Pick<StaffTask, "id" | "version">, reason: string) {
  return call<StaffTask>("reopen_staff_task", { p_task_id: task.id, p_expected_version: task.version, p_reason: reason.trim() });
}
export async function reassignStaffTask(task: Pick<StaffTask, "id" | "version">, staffId: string) {
  return call<StaffTask>("reassign_staff_task", { p_task_id: task.id, p_expected_version: task.version, p_staff_id: staffId });
}
export async function skipOldStaffTasks(before: string, reason: string): Promise<number> {
  return num(await call<number>("skip_old_staff_tasks", { p_before: before, p_reason: reason.trim() }));
}

export async function loadStaffTaskTemplates(): Promise<StaffTaskTemplate[]> {
  const { data, error } = await getSupabase().from("staff_task_templates" as never)
    .select("id,title,category,assigned_staff_id,due_time,days_of_week,start_date,end_date,instructions,active,version")
    .order("active", { ascending: false }).order("due_time").limit(500)
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  return (data ?? []) as unknown as StaffTaskTemplate[];
}

export async function saveStaffTaskTemplate(input: StaffTaskTemplateInput): Promise<string> {
  return call<string>("save_staff_task_template", {
    p_id: input.id, p_expected_version: input.version, p_title: input.title.trim(), p_category: input.category,
    p_staff_id: input.staffId, p_due_time: input.dueTime, p_days_of_week: input.daysOfWeek,
    p_start_date: input.startDate, p_end_date: input.endDate || null,
    p_instructions: input.instructions.trim() || null, p_apply_to_today: input.applyToToday,
  });
}
export async function setStaffTaskTemplateActive(template: Pick<StaffTaskTemplate, "id" | "version">, active: boolean) {
  return num(await call<number>("set_staff_task_template_active", { p_id: template.id, p_expected_version: template.version, p_active: active }));
}
/** Retire flow: pause (no target) or move every active template of a worker. */
export async function reassignStaffTaskTemplates(fromStaffId: string, toStaffId: string | null = null): Promise<number> {
  return num(await call<number>("reassign_staff_task_templates", { p_from_staff: fromStaffId, p_to_staff: toStaffId }));
}

export async function loadStaffTaskHistory(input: { from: string; to: string; staffId?: string | null; category?: string | null; status?: string | null; page: number; pageSize: number }) {
  const rows = await call<StaffTaskHistoryRow[] | null>("staff_task_history_page", {
    p_from: input.from, p_to: input.to, p_staff_id: input.staffId || null, p_category: input.category || null,
    p_status: input.status || null, p_limit: input.pageSize, p_offset: input.page * input.pageSize,
  }, 30_000);
  const items = (rows ?? []).map((row) => ({ ...row, reopened_count: num(row.reopened_count), total_count: num(row.total_count) }));
  return { items, total: items[0]?.total_count ?? 0 };
}

export async function loadStaffTaskWorkerStats(from: string, to: string): Promise<StaffTaskWorkerStat[]> {
  const rows = await call<StaffTaskWorkerStat[] | null>("staff_task_worker_stats", { p_from: from, p_to: to }, 30_000);
  return (rows ?? []).map((row) => ({ ...row, total: num(row.total), done: num(row.done), done_late: num(row.done_late), skipped: num(row.skipped), still_open: num(row.still_open) }));
}

export async function loadActiveWorkers(): Promise<ActiveWorker[]> {
  const { data, error } = await getSupabase().from("staff").select("id,name,worker_no")
    .eq("active", true).is("retired_on", null).order("name").limit(500).abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  return (data ?? []) as ActiveWorker[];
}

// ── Pure helpers (unit-tested) ──────────────────────────────────────
export type TaskGroup = "late" | "subah" | "dopehr" | "shaam";
export const GROUP_LABELS: Record<TaskGroup, string> = { late: "Late — pehle yeh", subah: "Subah", dopehr: "Dopehr", shaam: "Shaam" };

/** "HH:MM[:SS]" → minutes since midnight. */
export function timeMinutes(time: string): number {
  const [h, m] = time.split(":").map((part) => Number(part));
  return (h || 0) * 60 + (m || 0);
}

export function taskGroup(task: Pick<StaffTask, "status" | "is_late" | "due_time">): TaskGroup {
  if (task.status === "pending" && task.is_late) return "late";
  const minutes = timeMinutes(task.due_time);
  if (minutes < 12 * 60) return "subah";
  if (minutes < 16 * 60) return "dopehr";
  return "shaam";
}

export function formatTime12(time: string | null | undefined): string {
  if (!time) return "—";
  const minutes = timeMinutes(time);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function lateLabel(task: Pick<StaffTask, "late_minutes" | "carried_over" | "task_date">, today: string): string {
  if (task.carried_over && task.task_date < today) {
    const days = Math.max(1, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${task.task_date}T00:00:00Z`)) / 86_400_000));
    return days === 1 ? "Kal ka · 1 din late" : `${days} din late`;
  }
  const minutes = task.late_minutes ?? 0;
  if (minutes < 60) return `${minutes} min late`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} ghanta ${rest} min late` : `${hours} ghanta late`;
}

export function daysSummary(mask: number): string {
  if (mask === ALL_DAYS) return "Roz";
  const names = WEEK_DAYS.filter((day) => (mask & day.bit) !== 0).map((day) => day.long);
  return names.length ? names.join(", ") : "Koi din nahi";
}

export function templatePreview(input: { title: string; workerName: string; dueTime: string; daysOfWeek: number; startDate: string }, today: string): string {
  const when = input.startDate === today ? "Aaj" : `${input.startDate}`;
  const days = input.daysOfWeek === ALL_DAYS ? "roz" : `har ${daysSummary(input.daysOfWeek)}`;
  return `${when} se ${days} ${formatTime12(input.dueTime)} ${input.workerName || "worker"} ke checklist mein "${input.title.trim() || "kaam"}" aayega.`;
}

export type TemplateErrors = Partial<Record<"title" | "staffId" | "dueTime" | "daysOfWeek" | "startDate" | "endDate" | "instructions", string>>;
export function validateTemplate(input: StaffTaskTemplateInput, today: string): TemplateErrors {
  const errors: TemplateErrors = {};
  const title = input.title.trim();
  if (!title) errors.title = "Kaam ka naam likhein.";
  else if (title.length > 120) errors.title = "Naam 120 harf se chhota rakhein.";
  if (!input.staffId) errors.staffId = "Active worker chunein.";
  if (!/^\d{2}:\d{2}/.test(input.dueTime)) errors.dueTime = "Sahi waqt chunein.";
  if (!input.daysOfWeek || input.daysOfWeek < 1 || input.daysOfWeek > ALL_DAYS) errors.daysOfWeek = "Kam az kam aik din chunein.";
  if (!input.startDate) errors.startDate = "Shuru ki tareekh chunein.";
  else if (!input.id && input.startDate < today) errors.startDate = "Naya template aaj ya aage se shuru ho sakta hai.";
  if (input.endDate && input.startDate && input.endDate < input.startDate) errors.endDate = "Aakhri tareekh shuru se pehle nahi ho sakti.";
  if (input.instructions.trim().length > 500) errors.instructions = "Hidayat 500 harf se chhoti rakhein.";
  return errors;
}

export function historyCsv(rows: StaffTaskHistoryRow[]): string {
  const safe = (value: unknown) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = `'${text}`; // CSV formula injection guard
    return `"${text.replace(/"/g, '""')}"`;
  };
  const status = (row: StaffTaskHistoryRow) => row.status === "done" ? (row.was_late ? "Mukammal (late)" : "Mukammal") : row.status === "skipped" ? "Skip" : "Baqi";
  const header = ["Din", "Kaam", "Category", "Worker", "Worker no", "Due", "Haalat", "Kis ne", "Note / wajah"];
  const lines = rows.map((row) => [row.task_date, row.title, categoryLabel(row.category), row.assigned_staff_name, row.assigned_staff_no ?? "",
    formatTime12(row.due_time), status(row), row.completed_by_staff_name ?? "", row.skip_reason ?? row.note ?? ""].map(safe).join(","));
  return "\ufeff" + [header.map(safe).join(","), ...lines].join("\r\n");
}
