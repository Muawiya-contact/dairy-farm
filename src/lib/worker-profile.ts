import { getSupabase } from "./supabase";
import type { Worker, WorkerPrivate } from "./workers";
import type { Account, ExpenseCategory } from "./farm-data";
import { recordSalaryPayment, type SalaryPeriodRow } from "./salary";

export type WorkerSummary = {
  monthly_salary: number;
  loan_taken: number;
  loan_repaid: number;
  outstanding_loan: number;
  salary_due: number;
  salary_paid: number;
  salary_remaining: number;
  salary_status: "due" | "partial" | "paid";
};
export type WorkerTransaction = {
  entry_date: string;
  entry_type: string;
  description: string;
  fixed_salary: number | null;
  amount: number;
  account_id: string | null;
  account_name: string | null;
  salary_month: string | null;
  ref_id: string;
  created_at: string;
};
type Rpc = <T>(
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: T[] | null; error: Error | null }>;
export type WorkerPaymentKind =
  | "salary"
  | "loan"
  | "loan_cash_repayment"
  | "loan_salary_deduction"
  | "deduction"
  | "bonus";
export type WorkerPaymentOptions = {
  accounts: Account[];
  salaryCategory: ExpenseCategory | null;
  period: SalaryPeriodRow | null;
};
export async function loadWorkerProfile(
  id: string,
  month: string,
): Promise<{
  worker: Worker;
  summary: WorkerSummary;
  transactions: WorkerTransaction[];
  privateRecord: Pick<
    WorkerPrivate,
    "cnic" | "cnic_front_path" | "cnic_back_path"
  > | null;
  isOwner: boolean;
}> {
  const db = getSupabase();
  const rpc = db.rpc.bind(db) as unknown as Rpc;
  const [{ data: worker, error: workerError }, summary, transactions, user] =
    await Promise.all([
      db.from("staff").select("*").eq("id", id).single(),
      rpc<WorkerSummary>("worker_profile_summary", {
        p_staff: id,
        p_month: `${month}-01`,
      }),
      rpc<WorkerTransaction>("worker_profile_transactions", {
        p_staff: id,
        p_from: null,
        p_to: null,
      }),
      db.auth.getUser(),
    ]);
  if (workerError) throw workerError;
  if (summary.error) throw summary.error;
  if (transactions.error) throw transactions.error;
  let privateRecord: Pick<
    WorkerPrivate,
    "cnic" | "cnic_front_path" | "cnic_back_path"
  > | null = null;
  let isOwner = false;
  if (user.data.user) {
    const owner = await (
      db as unknown as {
        rpc: (name: string) => Promise<{ data: boolean | null; error: Error | null }>;
      }
    ).rpc("can_manage_staff_private");
    if (owner.error) throw owner.error;
    isOwner = owner.data === true;
    if (isOwner) {
      const { data, error } = await db
        .from("staff_private")
        .select("cnic, cnic_front_path, cnic_back_path")
        .eq("staff_id", id)
        .maybeSingle();
      if (error) throw error;
      privateRecord = data;
    }
  }
  return {
    worker,
    summary: summary.data?.[0] as WorkerSummary,
    transactions: transactions.data ?? [],
    privateRecord,
    isOwner,
  };
}

export async function loadWorkerPaymentOptions(
  staffId: string,
  month: string,
): Promise<WorkerPaymentOptions> {
  const db = getSupabase();
  const [
    { data: accounts, error: accountsError },
    { data: categories, error: categoriesError },
    { data: period, error: periodError },
  ] = await Promise.all([
    db.from("accounts").select("*").eq("active", true).order("sort_order"),
    db
      .from("expense_categories")
      .select("*")
      .eq("active", true)
      .ilike("name", "Tankhwah")
      .maybeSingle(),
    db
      .from("salary_periods")
      .select("*")
      .eq("staff_id", staffId)
      .eq("salary_month", `${month}-01`)
      .maybeSingle(),
  ]);
  if (accountsError) throw accountsError;
  if (categoriesError) throw categoriesError;
  if (periodError) throw periodError;
  return { accounts: accounts ?? [], salaryCategory: categories, period };
}

export async function recordWorkerMoney(input: {
  id: string;
  staffId: string;
  kind: Exclude<WorkerPaymentKind, "salary">;
  amount: number;
  date: string;
  accountId: string | null;
  salaryMonth: string | null;
  note: string | null;
}): Promise<void> {
  const { error } = await (
    getSupabase().rpc as unknown as (
      name: string,
      args: Record<string, unknown>,
    ) => Promise<{ error: Error | null }>
  )("record_staff_transaction", {
    p_id: input.id,
    p_staff_id: input.staffId,
    p_kind: input.kind,
    p_amount: input.amount,
    p_date: input.date,
    p_account_id: input.accountId,
    p_salary_month: input.salaryMonth,
    p_note: input.note,
  });
  if (error) throw error;
}

export async function recordWorkerSalary(input: {
  id: string;
  staff: Worker;
  month: string;
  date: string;
  accountId: string;
  amount: number;
  note: string | null;
  options: WorkerPaymentOptions;
}): Promise<void> {
  const db = getSupabase();
  let period = input.options.period;
  if (!period) {
    const { data: dueRows, error: dueError } = await (
      db.rpc as unknown as Rpc
    )<{ due: number }>("worker_salary_due_for_month", {
      p_staff: input.staff.id,
      p_month: `${input.month}-01`,
    });
    if (dueError) throw dueError;
    const agreedAmount = Number(dueRows?.[0]?.due ?? 0);
    const { data, error } = await db
      .from("salary_periods")
      .insert({
        id: crypto.randomUUID(),
        staff_id: input.staff.id,
        salary_month: `${input.month}-01`,
        agreed_amount: agreedAmount,
      })
      .select("*")
      .single();
    if (error) throw error;
    period = data;
  }
  if (!input.options.salaryCategory) throw new Error("SALARY_CATEGORY_MISSING");
  await recordSalaryPayment(input.id, input.options.salaryCategory.id, {
    date: input.date,
    periodId: period.id,
    staffId: input.staff.id,
    accountId: input.accountId,
    amount: input.amount,
    note: input.note,
  });
}

export async function deleteWorkerPermanently(
  staffId: string,
  confirmedName: string,
): Promise<void> {
  const db = getSupabase();
  const stagingDemo =
    process.env.NEXT_PUBLIC_APP_ENV === "staging" &&
    process.env.NEXT_PUBLIC_REQUIRE_AUTH === "false";
  if (stagingDemo) {
    const { data, error } = await db.functions.invoke("assistant-demo-admin", {
      body: { action: "delete-worker", staffId, confirmedName },
    });
    if (error) {
      const response = (error as { context?: Response }).context;
      const detail = response
        ? await response
            .clone()
            .json()
            .catch(() => null)
        : null;
      throw new Error(
        typeof detail?.error === "string" ? detail.error : error.message,
      );
    }
    if (data?.error) throw new Error(data.error);
    return;
  }
  const { data, error } = await (
    db.rpc as unknown as (
      name: string,
      args: Record<string, unknown>,
    ) => Promise<{
      data: Array<{
        photo_path: string | null;
        cnic_front_path: string | null;
        cnic_back_path: string | null;
      }> | null;
      error: Error | null;
    }>
  )("delete_worker_permanently", {
    p_staff_id: staffId,
    p_confirm_name: confirmedName,
  });
  if (error) throw error;
  const files = data?.[0];
  // Database deletion is authoritative. Storage cleanup is best-effort: files
  // are private and no longer referenced even if a network interruption occurs.
  await Promise.all([
    files?.photo_path
      ? db.storage.from("staff-photos").remove([files.photo_path])
      : Promise.resolve(),
    [files?.cnic_front_path, files?.cnic_back_path].filter(
      (path): path is string => Boolean(path),
    ).length
      ? db.storage
          .from("staff-id-cards")
          .remove(
            [files?.cnic_front_path, files?.cnic_back_path].filter(
              (path): path is string => Boolean(path),
            ),
          )
      : Promise.resolve(),
  ]).catch(() => undefined);
}
