import { getSupabase } from "./supabase";

export type MastitisScope = "quarters" | "whole_udder" | "unknown";
export type MastitisQuarterCode = "AB" | "AD" | "PB" | "PD";
export type MastitisCondition = "clinical" | "subclinical";
export type MastitisCmt = "N" | "T" | "1" | "2" | "3" | null;

export type MastitisQuarterInput = {
  quarter: MastitisQuarterCode;
  cmt: MastitisCmt;
  condition: MastitisCondition;
};

export type MastitisDetails = {
  symptoms?: string;
  diagnosis?: string;
  severity?: "mild" | "moderate" | "severe";
  current_condition?: string;
  medicine_type?: string;
  dosage?: string;
  route?: string;
  treatment_start_date?: string;
  treatment_end_date?: string;
  medicine?: string;
  vet?: string;
  notes?: string;
};

export type MastitisRevision = {
  version: number;
  before_row: Record<string, unknown>;
  after_row: Record<string, unknown>;
  reason: string;
  actor: string | null;
  at: string;
};

export type MastitisCase = {
  id: string;
  animal_id: string;
  health_event_id: string;
  case_date: string;
  scope: MastitisScope;
  private_details: MastitisDetails;
  owner_notes: string | null;
  version: number;
  voided_at: string | null;
  void_reason: string | null;
  voided_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  quarters: MastitisQuarterInput[];
  withdrawal: {
    id: string; health_event_id: string; animal_id: string; starts_on: string; until_date: string;
    voided_at: string | null; void_reason: string | null; created_by: string | null; created_at: string;
    updated_by: string | null; updated_at: string; version: number;
  } | null;
  health_event: { id: string; cost: number; expense_id: string | null; title: string } | null;
  revisions: MastitisRevision[];
};
export type MastitisCaseHistoryPage = { items: MastitisCase[]; totalRows: number; windowCaseCount: number };

export type MastitisQuarterSummary = {
  quarter: MastitisQuarterCode;
  cases_in_window: number;
  last_cmt: MastitisCmt;
  last_case_date: string | null;
};

export type MastitisRepeatAlert = {
  alert_id: string;
  animal_id: string;
  tag: string;
  name: string | null;
  latest_case_id: string;
  previous_case_id: string;
  latest_date: string;
  previous_date: string;
  same_quarter: boolean;
  repeated_quarters: MastitisQuarterCode[];
  days_between: number;
};

export type AnimalHealthReportFilters = {
  from: string;
  to: string;
  animalId: string | null;
  species: "all" | "cow" | "buffalo";
  search: string;
  mastitisOnly: boolean;
  quarter: MastitisQuarterCode | null;
  includeVoided: boolean;
  page: number;
  pageSize: number;
};

export type AnimalHealthReportPage = {
  rows: Record<string, unknown>[];
  totalRows: number;
  totalCases: number;
  totalQuarterRows: number;
  animalsWithRepeat: number;
  totalCost: number;
};

let fallbackClientId: string | null = null;

type ReportRow = {
  page_rows: Record<string, unknown>[];
  total_rows: number;
  total_cases: number;
  total_quarter_rows: number;
  animals_with_repeat: number;
  total_cost: number;
};

export function createMastitisRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

export function mastitisClientId(): string {
  const key = "dairy-farm:mastitis-alert-client";
  try {
    const stored = window.localStorage.getItem(key);
    if (stored) return stored;
    const created = createMastitisRequestId();
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    fallbackClientId ??= createMastitisRequestId();
    return fallbackClientId;
  }
}

export async function loadMastitisCaseHistory(input: { animalId: string; page: number; pageSize: number; newestFirst: boolean; includeVoided: boolean }): Promise<MastitisCaseHistoryPage> {
  const { data, error } = await getSupabase().rpc("mastitis_case_history", {
    p_animal_id: input.animalId, p_page: input.page, p_page_size: input.pageSize,
    p_newest_first: input.newestFirst, p_include_voided: input.includeVoided,
  }).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  const row = ((data ?? []) as unknown as { page_rows: MastitisCase[]; total_rows: number; window_case_count: number }[])[0];
  return { items: row?.page_rows ?? [], totalRows: Number(row?.total_rows ?? 0), windowCaseCount: Number(row?.window_case_count ?? 0) };
}

export async function loadMastitisQuarterSummary(animalId: string, asOf: string): Promise<MastitisQuarterSummary[]> {
  const { data, error } = await getSupabase().rpc("mastitis_quarter_summary", { p_animal_id: animalId, p_as_of: asOf })
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  return ((data ?? []) as unknown as MastitisQuarterSummary[]).map((row) => ({ ...row, cases_in_window: Number(row.cases_in_window) }));
}

export async function loadMastitisRepeatAlerts(asOf: string): Promise<MastitisRepeatAlert[]> {
  const { data, error } = await getSupabase().rpc("mastitis_repeat_alerts", { p_as_of: asOf })
    .abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  return (data ?? []) as unknown as MastitisRepeatAlert[];
}

export async function loadMastitisTopAlerts(asOf: string, clientId: string): Promise<MastitisRepeatAlert[]> {
  const { data, error } = await getSupabase().rpc("mastitis_repeat_top_alerts", {
    p_as_of: asOf, p_client_id: clientId,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
  return (data ?? []) as unknown as MastitisRepeatAlert[];
}

export async function markMastitisRepeatAlertSeen(alertId: string, clientId: string): Promise<void> {
  const { error } = await getSupabase().rpc("mark_mastitis_repeat_alert_seen", {
    p_alert_id: alertId, p_client_id: clientId,
  }).abortSignal(AbortSignal.timeout(15_000));
  if (error) throw error;
}

export async function recordMastitisCase(input: {
  requestId: string; animalId: string; caseDate: string; scope: MastitisScope;
  quarters: MastitisQuarterInput[]; details: MastitisDetails; cost: number;
  categoryId: string | null; accountId: string | null;
  withdrawalStartsOn: string | null; withdrawalUntil: string | null;
}): Promise<string> {
  const { data, error } = await getSupabase().rpc("record_mastitis_case", {
    p_request_id: input.requestId,
    p_animal_id: input.animalId,
    p_case_date: input.caseDate,
    p_scope: input.scope,
    p_quarters: input.quarters,
    p_details: input.details,
    p_cost: input.cost,
    p_category_id: input.categoryId,
    p_account_id: input.accountId,
    p_withdrawal_starts_on: input.withdrawalStartsOn,
    p_withdrawal_until: input.withdrawalUntil,
  }).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  return String(data);
}

export async function correctMastitisCase(input: {
  caseId: string; expectedVersion: number; reason: string; scope: MastitisScope;
  quarters: MastitisQuarterInput[]; details: MastitisDetails;
}): Promise<number> {
  const { data, error } = await getSupabase().rpc("correct_mastitis_case", {
    p_case_id: input.caseId, p_expected_version: input.expectedVersion, p_reason: input.reason,
    p_scope: input.scope, p_quarters: input.quarters, p_details: input.details,
  }).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  return Number(data);
}

export async function voidMastitisCase(input: { caseId: string; expectedVersion: number; reason: string; voidHold: boolean }): Promise<number> {
  const { data, error } = await getSupabase().rpc("void_mastitis_case", {
    p_case_id: input.caseId, p_expected_version: input.expectedVersion,
    p_reason: input.reason, p_void_hold: input.voidHold,
  }).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  return Number(data);
}

export async function loadAnimalHealthReportPage(filters: AnimalHealthReportFilters): Promise<AnimalHealthReportPage> {
  const { data, error } = await getSupabase().rpc("animal_health_report", {
    p_from: filters.from, p_to: filters.to, p_animal_id: filters.animalId,
    p_species: filters.species, p_search: filters.search, p_mastitis_only: filters.mastitisOnly,
    p_quarter: filters.quarter, p_include_voided: filters.includeVoided,
    p_page: filters.page, p_page_size: filters.pageSize,
  }).abortSignal(AbortSignal.timeout(30_000));
  if (error) throw error;
  const row = ((data ?? []) as unknown as ReportRow[])[0];
  return {
    rows: row?.page_rows ?? [],
    totalRows: Number(row?.total_rows ?? 0),
    totalCases: Number(row?.total_cases ?? 0),
    totalQuarterRows: Number(row?.total_quarter_rows ?? 0),
    animalsWithRepeat: Number(row?.animals_with_repeat ?? 0),
    totalCost: Number(row?.total_cost ?? 0),
  };
}
