import type { Database } from "./database.types";
import { getSupabase } from "./supabase";

export type Worker = Database["public"]["Tables"]["staff"]["Row"];
export type WorkerPrivate = Database["public"]["Tables"]["staff_private"]["Row"];
export const WORKER_ROLES = ["Munshi", "Gwala", "Chara", "Safai", "Driver", "Mulazim"] as const;

export type WorkerFields = Pick<Worker, "name" | "phone" | "email" | "role" | "joined_on" | "monthly_salary" | "address" | "duties" | "emergency_contact">;
export type WorkerAccess = { staff_id: string; id: string; is_active: boolean };
type SuperWorkerAccess = {
  staff_id: string;
  member_id: string;
  is_super_worker: boolean;
};

/**
 * The owner RPC deliberately calls the membership state `is_super_worker`.
 * Components use the normalized `is_active` name for both live and staging
 * memberships, so keep that translation at the API boundary.
 */
export function workerAccessFromSuperWorker(
  member: SuperWorkerAccess,
): WorkerAccess {
  return {
    staff_id: member.staff_id,
    id: member.member_id,
    is_active: member.is_super_worker,
  };
}

export function normalizeWorkerPhone(value: string): string {
  const compact = value.replace(/[\s-]/g, "");
  const local = compact.startsWith("+92") ? `0${compact.slice(3)}` : compact;
  if (!/^03\d{9}$/.test(local)) throw new RangeError("Pakistan ka 11 digit mobile number likhein, misal 0300 1234567.");
  return local;
}

/** A Super worker signs in with the same phone as their staff record. */
export function hasSuperWorkerPhone(phone: string | null): boolean {
  try {
    normalizeWorkerPhone(phone ?? "");
    return true;
  } catch {
    return false;
  }
}

export const formatWorkerPhone = (phone: string | null) => phone && /^03\d{9}$/.test(phone)
  ? `${phone.slice(0, 4)} ${phone.slice(4)}` : phone ?? "—";

export function normalizeCnic(value: string): string | null {
  const digits = value.replace(/-/g, "").trim();
  if (!digits) return null;
  if (!/^\d{13}$/.test(digits)) throw new RangeError("CNIC 13 digits mein likhein, misal 12345-1234567-1.");
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function validateWorker(input: Record<string, string>, today: string): WorkerFields {
  const name = (input.name ?? "").trim();
  const role = (input.role ?? "").trim();
  const email = (input.email ?? "").trim().toLowerCase();
  const address = (input.address ?? "").trim();
  const duties = (input.duties ?? "").trim();
  const emergency_contact = (input.emergency_contact ?? "").trim();
  const joined_on = input.joined_on ?? "";
  const salaryText = (input.monthly_salary ?? "").trim();
  const problems: string[] = [];
  if (name.length < 2 || name.length > 60 || !/^\p{L}[\p{L}\s.'-]*$/u.test(name)) problems.push("Naam 2 se 60 huroof tak, sirf letters aur spaces mein likhein.");
  if (!role || role.length > 30) problems.push("Kaam chunein ya 30 huroof tak naya kaam likhein.");
  let phone = "";
  try { phone = normalizeWorkerPhone(input.phone ?? ""); } catch (error) { problems.push(error instanceof Error ? error.message : "Phone sahi likhein."); }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push("Email sahi format mein likhein.");
  if (address.length > 150) problems.push("Pata 150 huroof tak likhein.");
  if (duties.length > 300) problems.push("Kaam ki tafseel 300 huroof tak likhein.");
  if (emergency_contact.length > 120) problems.push("Hangami rabta 120 huroof tak likhein.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joined_on) || joined_on > today) problems.push("Joining date aaj ya purani chunein.");
  if (!/^\d+$/.test(salaryText) || Number(salaryText) > 9_999_999_999) problems.push("Mahana tankhwah poore Rs mein 0 ya zyada likhein.");
  if (problems.length) throw new RangeError(problems.join("\n"));
  return { name, phone, email: email || null, address: address || null, duties: duties || null, emergency_contact: emergency_contact || null, role, joined_on, monthly_salary: Number(salaryText) };
}

export async function loadWorkers(): Promise<{ workers: Worker[]; isTrueOwner: boolean }> {
  const db = getSupabase();
  const [{ data, error }, user] = await Promise.all([db.from("staff").select("*").order("name"), db.auth.getUser()]);
  if (error) throw error;
  const owner = user.data.user ? await (db as unknown as { rpc: (name: string) => Promise<{ data: boolean | null }> }).rpc("can_manage_staff_private") : { data: false };
  return { workers: data ?? [], isTrueOwner: owner.data === true };
}

export async function loadWorkerAccess(): Promise<WorkerAccess[]> {
  const db = getSupabase();
  const stagingDemo = process.env.NEXT_PUBLIC_APP_ENV === "staging" && process.env.NEXT_PUBLIC_REQUIRE_AUTH === "false";
  if (stagingDemo) {
    const { data, error } = await db.functions.invoke("assistant-demo-admin", { body: { action: "list" } });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    return (data?.members ?? []).map((member: WorkerAccess) => ({ staff_id: member.staff_id, id: member.id, is_active: member.is_active }));
  }
  const { data, error } = await (db.rpc as unknown as (name: string) => Promise<{ data: SuperWorkerAccess[] | null; error: Error | null }>)("super_workers_for_admin");
  if (error) throw error;
  return (data ?? []).map(workerAccessFromSuperWorker);
}

export async function saveWorker(id: string, fields: WorkerFields, version?: string): Promise<Worker> {
  const db = getSupabase();
  const request = version
    ? db.from("staff").update(fields).eq("id", id).eq("updated_at", version).select("*").maybeSingle()
    : db.from("staff").insert({ id, ...fields, active: true, retired_on: null }).select("*").single();
  const { data, error } = await request;
  if (error) throw error;
  if (!data) throw new Error("STAFF_STALE");
  return data;
}

export async function setWorkerRetired(worker: Worker, retired: boolean, date: string): Promise<void> {
  const { data, error } = await getSupabase().from("staff")
    .update({ active: !retired, retired_on: retired ? date : null })
    .eq("id", worker.id).eq("updated_at", worker.updated_at).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("STAFF_STALE");
}

export async function loadWorkerPrivate(staffId: string): Promise<WorkerPrivate | null> {
  const { data, error } = await getSupabase().from("staff_private").select("*").eq("staff_id", staffId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveWorkerPrivate(staffId: string, values: Pick<WorkerPrivate, "cnic" | "cnic_front_path" | "cnic_back_path">): Promise<void> {
  const { error } = await getSupabase().from("staff_private").upsert({ staff_id: staffId, ...values }, { onConflict: "staff_id" });
  if (error) throw error;
}
