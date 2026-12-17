import { getSupabase } from "./supabase";
import { normalizePhone } from "./phone";
import { daysBetween } from "./dates";
import { requestWithTimeout } from "./request";
import { isFarmLogoData } from "./farm-logo";
import type { Database } from "./database.types";

type SettingsRow = Database["public"]["Tables"]["settings"]["Row"];
export type FarmSettings = Pick<SettingsRow,
  "farm_name" | "owner_name" | "contact_phone" | "default_milk_rate" | "ultrasound_days" |
  "checkup_days" | "dry_off_days" | "calving_days" | "fresh_days" | "whatsapp_footer" |
  "reminder_days" | "calving_reminder_days" | "milk_drop_threshold_percent" |
  "mastitis_repeat_window_days" |
  "inventory_expiry_warning_days" |
  "gyarhwin_reminder_enabled" | "hijri_date_adjustment" |
  "eid_fitr_start_date" | "eid_adha_start_date"> & { id: 1; farm_logo_data?: string | null };
export type LoadedFarmSettings = FarmSettings & Pick<SettingsRow, "go_live_date"> & {
  last_backup_at?: string | null;
  backup_reminder_supported?: boolean;
  farm_logo_supported?: boolean;
};

export const breedingFields = [
  { key: "ultrasound_days", label: "Ultrasound", min: 1, max: 400 },
  { key: "checkup_days", label: "Checkup (ultrasound ke baad)", min: 1, max: 400 },
  { key: "dry_off_days", label: "Khushk", min: 1, max: 400 },
  { key: "calving_days", label: "Bachha", min: 200, max: 320 },
  { key: "fresh_days", label: "Fresh", min: 1, max: 200 },
] as const;

export function validateSettings(input: Omit<FarmSettings, "id">): string | null {
  if (!input.farm_name.trim()) return "Farm ka naam likhein.";
  if (input.farm_logo_data != null && !isFarmLogoData(input.farm_logo_data)) return "Farm ka logo sahi format mein chunein.";
  try { normalizePhone(input.contact_phone); }
  catch (error) { return (error as Error).message; }
  if (!Number.isFinite(input.default_milk_rate) || input.default_milk_rate <= 0) return "Doodh ka rate zero se zyada likhein.";
  if (input.default_milk_rate > 99_999_999.99 ||
      Math.abs(input.default_milk_rate * 100 - Math.round(input.default_milk_rate * 100)) > 1e-6) {
    return "Doodh ka rate 2 decimal tak aur 10 crore se kam likhein.";
  }
  for (const field of breedingFields) {
    const value = input[field.key];
    if (!Number.isInteger(value) || value < field.min || value > field.max) {
      return `${field.label} ke din ${field.min} se ${field.max} tak likhein.`;
    }
  }
  if (input.ultrasound_days + input.checkup_days > input.dry_off_days) return "Ultrasound aur checkup, khushk honay se pehle mukammal hone chahiye.";
  if (input.dry_off_days > input.calving_days) return "Khushk honay ka din, bachhay ke din se pehle rakhein.";
  if (!Number.isInteger(input.reminder_days) || input.reminder_days < 1 || input.reminder_days > 30) return "Yaad-dihani 1 se 30 din tak rakhein.";
  if (!Number.isInteger(input.calving_reminder_days) || input.calving_reminder_days < 1 || input.calving_reminder_days > 60) return "Paidaish ki yaad-dihani 1 se 60 din tak rakhein.";
  if (!Number.isInteger(input.mastitis_repeat_window_days) || input.mastitis_repeat_window_days < 7 || input.mastitis_repeat_window_days > 120) return "Mastitis dobara window 7 se 120 din tak rakhein.";
  if (!Number.isInteger(input.milk_drop_threshold_percent) || input.milk_drop_threshold_percent < 5 || input.milk_drop_threshold_percent > 80) return "Doodh kami ka alert 5 se 80 feesad tak rakhein.";
  if (!Number.isInteger(input.inventory_expiry_warning_days) || input.inventory_expiry_warning_days < 1 || input.inventory_expiry_warning_days > 180) return "Inventory miyaad ka alert 1 se 180 din tak rakhein.";
  if (!Number.isInteger(input.hijri_date_adjustment) || input.hijri_date_adjustment < -2 || input.hijri_date_adjustment > 2) {
    return "Hijri tareekh ki adjustment -2 se +2 din tak likhein.";
  }
  for (const [label, date] of [["Eid ul Fitr", input.eid_fitr_start_date], ["Eid ul Adha", input.eid_adha_start_date]] as const) {
    if (date !== null) {
      try { daysBetween(date, date); }
      catch { return `${label} ki sahi Pakistan tareekh likhein.`; }
    }
  }
  if (input.eid_fitr_start_date && input.eid_adha_start_date &&
      Math.abs(daysBetween(input.eid_fitr_start_date, input.eid_adha_start_date)) <= 2) {
    return "Dono Eid ki tareekhein aik doosre se alag honi chahiye.";
  }
  return null;
}

const columns = "id,farm_name,owner_name,contact_phone,go_live_date,last_backup_at,farm_logo_data,default_milk_rate,ultrasound_days,checkup_days,dry_off_days,calving_days,fresh_days,reminder_days,calving_reminder_days,milk_drop_threshold_percent,mastitis_repeat_window_days,inventory_expiry_warning_days,whatsapp_footer,gyarhwin_reminder_enabled,hijri_date_adjustment,eid_fitr_start_date,eid_adha_start_date";
const columnsWithoutFarmLogo = "id,farm_name,owner_name,contact_phone,go_live_date,last_backup_at,default_milk_rate,ultrasound_days,checkup_days,dry_off_days,calving_days,fresh_days,reminder_days,calving_reminder_days,milk_drop_threshold_percent,mastitis_repeat_window_days,inventory_expiry_warning_days,whatsapp_footer,gyarhwin_reminder_enabled,hijri_date_adjustment,eid_fitr_start_date,eid_adha_start_date";
const columnsWithoutBackup = "id,farm_name,owner_name,contact_phone,go_live_date,farm_logo_data,default_milk_rate,ultrasound_days,checkup_days,dry_off_days,calving_days,fresh_days,reminder_days,calving_reminder_days,milk_drop_threshold_percent,mastitis_repeat_window_days,inventory_expiry_warning_days,whatsapp_footer,gyarhwin_reminder_enabled,hijri_date_adjustment,eid_fitr_start_date,eid_adha_start_date";
const columnsWithoutLogoOrBackup = "id,farm_name,owner_name,contact_phone,go_live_date,default_milk_rate,ultrasound_days,checkup_days,dry_off_days,calving_days,fresh_days,reminder_days,calving_reminder_days,milk_drop_threshold_percent,mastitis_repeat_window_days,inventory_expiry_warning_days,whatsapp_footer,gyarhwin_reminder_enabled,hijri_date_adjustment,eid_fitr_start_date,eid_adha_start_date";

function isMissingFarmLogoColumn(error: { code?: string; message?: string }): boolean {
  return (error.code === "42703" || error.code === "PGRST204") && (error.message ?? "").includes("farm_logo_data");
}
function isMissingBackupColumn(error: { code?: string; message?: string }): boolean {
  return (error.code === "42703" || error.code === "PGRST204") && (error.message ?? "").includes("last_backup_at");
}

async function loadSettings(signal?: AbortSignal, includeFarmLogo = false): Promise<LoadedFarmSettings> {
  if (!includeFarmLogo) {
    let query = getSupabase().from("settings").select(columnsWithoutLogoOrBackup).eq("id", 1);
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query.single();
    if (error) throw error;
    const row = data as unknown as Omit<SettingsRow, "farm_logo_data" | "last_backup_at">;
    return { ...row, id: 1, default_milk_rate: Number(row.default_milk_rate) } as LoadedFarmSettings;
  }
  const candidates: Array<{ columns: string; hasLogo: boolean; hasBackup: boolean }> = [
    { columns, hasLogo: true, hasBackup: true },
    { columns: columnsWithoutFarmLogo, hasLogo: false, hasBackup: true },
    { columns: columnsWithoutBackup, hasLogo: true, hasBackup: false },
    { columns: columnsWithoutLogoOrBackup, hasLogo: false, hasBackup: false },
  ];
  let lastError: { code?: string; message?: string } | null = null;
  for (const candidate of candidates) {
    let query = getSupabase().from("settings").select(candidate.columns).eq("id", 1);
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query.single();
    if (error) {
      lastError = error;
      if (isMissingFarmLogoColumn(error) || isMissingBackupColumn(error)) continue;
      throw error;
    }
    const row = data as unknown as SettingsRow;
    return {
      ...row,
      farm_logo_data: candidate.hasLogo ? row.farm_logo_data : undefined,
      last_backup_at: candidate.hasBackup ? row.last_backup_at : undefined,
      farm_logo_supported: candidate.hasLogo,
      backup_reminder_supported: candidate.hasBackup,
      id: 1,
      default_milk_rate: Number(row.default_milk_rate),
    } as LoadedFarmSettings;
  }
  throw new Error(lastError?.message ?? "Settings columns load nahi huay.");
}

export function getSettings(): Promise<LoadedFarmSettings> {
  return requestWithTimeout((signal) => loadSettings(signal), undefined, 30_000);
}

export function getSettingsWithSignal(parentSignal: AbortSignal): Promise<LoadedFarmSettings> {
  return requestWithTimeout((signal) => loadSettings(signal), parentSignal);
}

export function getSettingsWithLogoWithSignal(parentSignal: AbortSignal): Promise<LoadedFarmSettings> {
  return requestWithTimeout((signal) => loadSettings(signal, true), parentSignal);
}

/** Load the optional logo only for PDF generation instead of on every farm-data request. */
export async function getFarmLogoData(): Promise<string | null> {
  return requestWithTimeout(async (signal) => {
    const { data, error } = await getSupabase().from("settings").select("farm_logo_data").eq("id", 1).abortSignal(signal).maybeSingle();
    if (error && isMissingFarmLogoColumn(error)) return null;
    if (error) throw error;
    return data?.farm_logo_data ?? null;
  });
}

export async function updateSettings(settings: Omit<FarmSettings, "id">, backupReminderSupported = true): Promise<LoadedFarmSettings> {
  const validationError = validateSettings(settings);
  if (validationError) throw new RangeError(validationError);
  return requestWithTimeout(async (signal) => {
    const logoSupported = settings.farm_logo_data !== undefined;
    const update = { ...settings, contact_phone: normalizePhone(settings.contact_phone) };
    if (!logoSupported) delete (update as Partial<typeof update>).farm_logo_data;
    const { data, error } = await getSupabase().from("settings").update(update).eq("id", 1).abortSignal(signal).select("*").single();
    if (error) throw error;
    const row = data as unknown as SettingsRow;
    return {
      ...row,
      farm_logo_supported: logoSupported,
      backup_reminder_supported: backupReminderSupported,
      ...(logoSupported ? {} : { farm_logo_data: undefined }),
      ...(backupReminderSupported ? {} : { last_backup_at: undefined }),
      id: 1,
      default_milk_rate: Number(row.default_milk_rate),
    } as LoadedFarmSettings;
  }, undefined, undefined, "SETTINGS_WRITE_TIMEOUT");
}

/** Records a backup only after its browser download has been initiated. */
export async function markBackupDownloaded(): Promise<string> {
  const completedAt = new Date().toISOString();
  return requestWithTimeout(async (signal) => {
    const { data, error } = await getSupabase().from("settings")
      .update({ last_backup_at: completedAt }).eq("id", 1).abortSignal(signal).select("last_backup_at").single();
    if (error) throw error;
    if (!data.last_backup_at) throw new Error("Backup ki tareekh save nahi hui.");
    return data.last_backup_at;
  }, undefined, undefined, "SETTINGS_WRITE_TIMEOUT");
}
