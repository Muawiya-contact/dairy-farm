import { getSupabase } from "./supabase";
import { normalizePhone } from "./phone";
import { daysBetween } from "./dates";
import { requestWithTimeout } from "./request";
import type { Database } from "./database.types";

type SettingsRow = Database["public"]["Tables"]["settings"]["Row"];
export type FarmSettings = Pick<SettingsRow,
  "farm_name" | "owner_name" | "contact_phone" | "default_milk_rate" | "ultrasound_days" |
  "checkup_days" | "dry_off_days" | "calving_days" | "fresh_days" | "whatsapp_footer" |
  "reminder_days" | "calving_reminder_days" | "milk_drop_threshold_percent" |
  "gyarhwin_reminder_enabled" | "hijri_date_adjustment" |
  "eid_fitr_start_date" | "eid_adha_start_date"> & { id: 1 };
export type LoadedFarmSettings = FarmSettings & Pick<SettingsRow, "go_live_date" | "last_backup_at">;

export const breedingFields = [
  { key: "ultrasound_days", label: "Ultrasound", min: 1, max: 400 },
  { key: "checkup_days", label: "Checkup (ultrasound ke baad)", min: 1, max: 400 },
  { key: "dry_off_days", label: "Khushk", min: 1, max: 400 },
  { key: "calving_days", label: "Bachha", min: 200, max: 320 },
  { key: "fresh_days", label: "Fresh", min: 1, max: 200 },
] as const;

export function validateSettings(input: Omit<FarmSettings, "id">): string | null {
  if (!input.farm_name.trim()) return "Farm ka naam likhein.";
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
  if (!Number.isInteger(input.reminder_days) || input.reminder_days < 1 || input.reminder_days > 30) return "Yaad-dihani 1 se 30 din tak rakhein.";
  if (!Number.isInteger(input.calving_reminder_days) || input.calving_reminder_days < 1 || input.calving_reminder_days > 60) return "Paidaish ki yaad-dihani 1 se 60 din tak rakhein.";
  if (!Number.isInteger(input.milk_drop_threshold_percent) || input.milk_drop_threshold_percent < 5 || input.milk_drop_threshold_percent > 80) return "Doodh kami ka alert 5 se 80 feesad tak rakhein.";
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

const columns = "id,farm_name,owner_name,contact_phone,go_live_date,last_backup_at,default_milk_rate,ultrasound_days,checkup_days,dry_off_days,calving_days,fresh_days,reminder_days,calving_reminder_days,milk_drop_threshold_percent,whatsapp_footer,gyarhwin_reminder_enabled,hijri_date_adjustment,eid_fitr_start_date,eid_adha_start_date";

async function loadSettings(signal?: AbortSignal): Promise<LoadedFarmSettings> {
  let query = getSupabase().from("settings").select(columns).eq("id", 1);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query.single();
  if (error) throw error;
  return { ...data, id: 1, default_milk_rate: Number(data.default_milk_rate) } as LoadedFarmSettings;
}

export function getSettings(): Promise<LoadedFarmSettings> { return loadSettings(); }

export function getSettingsWithSignal(parentSignal: AbortSignal): Promise<LoadedFarmSettings> {
  return requestWithTimeout((signal) => loadSettings(signal), parentSignal);
}

export async function updateSettings(settings: Omit<FarmSettings, "id">): Promise<LoadedFarmSettings> {
  const validationError = validateSettings(settings);
  if (validationError) throw new RangeError(validationError);
  return requestWithTimeout(async (signal) => {
    const { data, error } = await getSupabase().from("settings")
      .update({ ...settings, contact_phone: normalizePhone(settings.contact_phone) }).eq("id", 1).abortSignal(signal).select(columns).single();
    if (error) throw error;
    return { ...data, id: 1, default_milk_rate: Number(data.default_milk_rate) } as LoadedFarmSettings;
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
