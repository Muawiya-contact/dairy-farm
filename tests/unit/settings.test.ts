import { expect, it } from "vitest";
import { validateSettings, type FarmSettings } from "../../src/lib/settings";

const settings: Omit<FarmSettings, "id"> = {
  farm_name: "Demo Farm", owner_name: "Demo Owner", contact_phone: "", default_milk_rate: 180,
  ultrasound_days: 30, checkup_days: 75, dry_off_days: 210,
  calving_days: 270, fresh_days: 60, reminder_days: 7, calving_reminder_days: 30, milk_drop_threshold_percent: 20,
  mastitis_repeat_window_days: 30, whatsapp_footer: "Shukriya",
  gyarhwin_reminder_enabled: true, hijri_date_adjustment: 0,
  eid_fitr_start_date: null, eid_adha_start_date: null,
  inventory_expiry_warning_days: 30,
};

it("validates the breeding ranges before saving", () => {
  expect(validateSettings(settings)).toBeNull();
  expect(validateSettings({ ...settings, calving_days: 199 })).toContain("Bachha");
  expect(validateSettings({ ...settings, fresh_days: 201 })).toContain("Fresh");
  expect(validateSettings({ ...settings, ultrasound_days: 150, checkup_days: 75 })).toContain("khushk honay se pehle");
  expect(validateSettings({ ...settings, dry_off_days: 280 })).toContain("bachhay ke din se pehle");
  expect(validateSettings({ ...settings, reminder_days: 0 })).toContain("1 se 30");
  expect(validateSettings({ ...settings, reminder_days: 31 })).toContain("1 se 30");
  expect(validateSettings({ ...settings, milk_drop_threshold_percent: 4 })).toContain("5 se 80");
  expect(validateSettings({ ...settings, milk_drop_threshold_percent: 81 })).toContain("5 se 80");
  expect(validateSettings({ ...settings, milk_drop_threshold_percent: 35 })).toBeNull();
  expect(validateSettings({ ...settings, default_milk_rate: 0 })).toContain("rate");
  expect(validateSettings({ ...settings, default_milk_rate: 12.345 })).toContain("2 decimal");
  expect(validateSettings({ ...settings, default_milk_rate: 100_000_000 })).toContain("10 crore");
  expect(validateSettings({ ...settings, farm_name: " " })).toContain("naam");
  expect(validateSettings({ ...settings, farm_logo_data: "data:image/svg+xml;base64,PHN2Zz4=" })).toContain("logo");
  expect(validateSettings({ ...settings, farm_logo_data: "data:image/jpeg;base64,/9j/2Q==" })).toBeNull();
  expect(validateSettings({ ...settings, contact_phone: "invalid" })).toContain("Phone number");
  expect(validateSettings({ ...settings, contact_phone: "+923001234567" })).toBeNull();
  expect(validateSettings({ ...settings, hijri_date_adjustment: -3 })).toContain("Hijri");
  expect(validateSettings({ ...settings, hijri_date_adjustment: 1.5 })).toContain("Hijri");
  expect(validateSettings({ ...settings, hijri_date_adjustment: 2 })).toBeNull();
  expect(validateSettings({ ...settings, eid_fitr_start_date: "2026-02-30" })).toContain("Eid ul Fitr");
  expect(validateSettings({ ...settings, eid_fitr_start_date: "2027-03-10", eid_adha_start_date: "2027-03-11" })).toContain("alag");
  expect(validateSettings({ ...settings, eid_fitr_start_date: "2027-03-10", eid_adha_start_date: "2027-05-18" })).toBeNull();
  expect(validateSettings({ ...settings, inventory_expiry_warning_days: 0 })).toContain("1 se 180");
  expect(validateSettings({ ...settings, inventory_expiry_warning_days: 181 })).toContain("1 se 180");
  expect(validateSettings({ ...settings, inventory_expiry_warning_days: 90 })).toBeNull();
});

it("keeps the Mastitis repeat window independent and inside the supported range", () => {
  expect(validateSettings(settings)).toBeNull();
  expect(validateSettings({ ...settings, mastitis_repeat_window_days: 7 })).toBeNull();
  expect(validateSettings({ ...settings, mastitis_repeat_window_days: 120 })).toBeNull();
  expect(validateSettings({ ...settings, mastitis_repeat_window_days: 6 })).toContain("7 se 120");
  expect(validateSettings({ ...settings, mastitis_repeat_window_days: 121 })).toContain("7 se 120");
});
