import { getSupabase } from "./supabase";

export const BREEDING_PHASES = ["all", "open", "ai_done", "pregnant", "dry", "fresh"] as const;
export type BreedingPhase = (typeof BREEDING_PHASES)[number];
export type BreedingSpecies = "" | "cow" | "buffalo";
export type BreedingMethod = "" | "ai" | "natural";
export type BreedingSort = "urgent" | "next" | "tag";

export type BreedingDashboardRow = {
  animal_id: string; tag: string; name: string | null; species: "cow" | "buffalo"; breed: string | null; photo_path: string | null;
  phase: Exclude<BreedingPhase, "all">; breeding_id: string | null; existing_status?: boolean;
  last_event_date: string | null; last_detail: string; next_event: string; next_date: string;
  days_in_phase: number; days_left: number; calving_overdue: boolean;
};

export type BreedingDashboard = {
  counts: Record<BreedingPhase, number>; total_herd: number; breeding_active: number; late_count: number; due_this_week: number;
  total: number; page: number; page_size: number; rows: BreedingDashboardRow[];
};

export type BreedingDashboardFilters = {
  search?: string; species?: BreedingSpecies; method?: BreedingMethod; phase?: BreedingPhase; sort?: BreedingSort; page?: number; pageSize?: number;
};

const emptyDashboard: BreedingDashboard = {
  counts: { all: 0, open: 0, ai_done: 0, pregnant: 0, dry: 0, fresh: 0 }, total_herd: 0,
  breeding_active: 0, late_count: 0, due_this_week: 0, total: 0, page: 1, page_size: 8, rows: [],
};

export async function loadBreedingDashboard(filters: BreedingDashboardFilters = {}): Promise<BreedingDashboard> {
  const { data, error } = await getSupabase().rpc("breeding_dashboard" as never, {
    p_search: filters.search?.trim() ?? "", p_species: filters.species ?? "", p_method: filters.method ?? "",
    p_phase: filters.phase && filters.phase !== "all" ? filters.phase : "", p_page: filters.page ?? 1, p_page_size: filters.pageSize ?? 8,
    p_sort: filters.sort ?? "urgent",
  } as never);
  if (error) throw error;
  const result = (data ?? emptyDashboard) as BreedingDashboard;
  return { ...emptyDashboard, ...result, counts: { ...emptyDashboard.counts, ...(result.counts ?? {}) }, rows: result.rows ?? [] };
}

export function breedingDaysLabel(row: Pick<BreedingDashboardRow, "phase" | "days_in_phase"> & Partial<Pick<BreedingDashboardRow, "calving_overdue">>, locale: "english" | "roman-urdu" = "english"): string {
  if (row.calving_overdue) return locale === "roman-urdu" ? "Bachha overdue" : "Calving overdue";
  const suffix = row.phase === "ai_done" ? "post-AI" : row.phase === "pregnant" ? "pregnant" : row.phase === "dry" ? "dry" : row.phase === "fresh" ? "fresh" : "open";
  if (locale === "roman-urdu") return `${row.days_in_phase} din se ${row.phase === "ai_done" ? "AI" : row.phase === "pregnant" ? "gabhan" : row.phase === "dry" ? "khushk" : row.phase === "fresh" ? "fresh" : "khali"}`;
  return `${row.days_in_phase} days ${suffix}`;
}

export function breedingDueTone(daysLeft: number): "late" | "soon" | "later" {
  if (daysLeft < 0) return "late";
  if (daysLeft <= 7) return "soon";
  return "later";
}

export function breedingDueLabel(daysLeft: number, locale: "english" | "roman-urdu" = "roman-urdu"): string {
  if (locale === "english") {
    if (daysLeft < 0) return `${Math.abs(daysLeft)} days late`;
    if (daysLeft === 0) return "Today";
    return `${daysLeft} days left`;
  }
  if (daysLeft < 0) return `${Math.abs(daysLeft)} din late`;
  if (daysLeft === 0) return "Aaj";
  return `${daysLeft} din baad`;
}
