import { expect, test } from "vitest";
import { BREEDING_DEFAULTS, breedingDatePreview, validateBreedingSettings } from "@/lib/breeding-settings";

test("breeding settings defaults match cow and buffalo guide schedules", () => {
  expect(BREEDING_DEFAULTS.cow).toMatchObject({ ultrasound_days: 35, checkup_days: 75, dry_off_days: 210, calving_days: 270, fresh_days: 60, calving_reminder_days: 30, reminder_days: 7 });
  expect(BREEDING_DEFAULTS.buffalo).toMatchObject({ ultrasound_days: 35, checkup_days: 75, dry_off_days: 250, calving_days: 310, fresh_days: 60, calving_reminder_days: 30, reminder_days: 7 });
  expect(breedingDatePreview("2026-12-12", BREEDING_DEFAULTS.cow)).toEqual([
    { label: "Ultrasound", date: "16 Jan 2027" },
    { label: "Checkup", date: "25 Feb 2027" },
    { label: "Khushk", date: "10 Jul 2027" },
    { label: "Bachha", date: "08 Sep 2027" },
  ]);
});

test("breeding settings rejects invalid ranges and impossible event order", () => {
  const defaults = BREEDING_DEFAULTS.cow;
  expect(validateBreedingSettings({ ...defaults, ultrasound_days: 0 })).toContain("1 se 400");
  expect(validateBreedingSettings({ ...defaults, ultrasound_days: 75 })).toContain("Checkup ultrasound");
  expect(validateBreedingSettings({ ...defaults, dry_off_days: 70 })).toContain("Khushk hone se pehle");
  expect(validateBreedingSettings({ ...defaults, dry_off_days: 280 })).toContain("bachha hone se pehle");
  expect(validateBreedingSettings(defaults)).toBeNull();
});
