import { addDays } from "./dates";

export type BreedingSpecies = "cow" | "buffalo";
export type BreedingSpeciesSettings = {
  species: BreedingSpecies;
  ultrasound_days: number;
  checkup_days: number;
  dry_off_days: number;
  calving_days: number;
  fresh_days: number;
  calving_reminder_days: number;
  reminder_days: number;
};

export const BREEDING_DEFAULTS: Record<BreedingSpecies, BreedingSpeciesSettings> = {
  cow: {
    species: "cow", ultrasound_days: 35, checkup_days: 75, dry_off_days: 210,
    calving_days: 270, fresh_days: 60, calving_reminder_days: 30, reminder_days: 7,
  },
  buffalo: {
    species: "buffalo", ultrasound_days: 35, checkup_days: 75, dry_off_days: 250,
    calving_days: 310, fresh_days: 60, calving_reminder_days: 30, reminder_days: 7,
  },
};

export const BREEDING_SETTING_FIELDS = [
  { key: "ultrasound_days", label: "Ultrasound (din) / PD Check", min: 1, max: 400, help: "AI ke baad pehla pregnancy checkup" },
  { key: "checkup_days", label: "Checkup (ultrasound ke baad) (din)", min: 1, max: 400, help: "Doosra verification checkup" },
  { key: "dry_off_days", label: "Khushk / Dry-Off (din)", min: 1, max: 400, help: "Doodh band karne ka waqt (AI ke baad)" },
  { key: "calving_days", label: "Bachha / Gestation (din)", min: 200, max: 320, help: "Hamal ka kul arsa. Vet se confirm karein" },
  { key: "fresh_days", label: "Fresh / Waiting Period (din)", min: 1, max: 200, help: "Bacha dene ke baad rest period" },
  { key: "calving_reminder_days", label: "Paidaish ki yaad-dihani (din pehle)", min: 1, max: 60, help: "Delivery se kitne din pehle alert" },
  { key: "reminder_days", label: "Ultrasound, checkup, khushk ki yaad-dihani (din pehle)", min: 1, max: 30, help: "Advance warning window" },
] as const;

export function validateBreedingSettings(value: BreedingSpeciesSettings): string | null {
  for (const field of BREEDING_SETTING_FIELDS) {
    const days = value[field.key];
    if (!Number.isInteger(days) || days < field.min || days > field.max) {
      return `${field.label}: ${field.min} se ${field.max} din tak poore din likhein.`;
    }
  }
  if (value.ultrasound_days >= value.checkup_days)
    return "Checkup ultrasound ke baad hona chahiye.";
  if (value.checkup_days >= value.dry_off_days)
    return "Khushk hone se pehle checkup mukammal hona chahiye.";
  if (value.dry_off_days >= value.calving_days)
    return "Khushk hone ki tareekh bachha hone se pehle rakhein.";
  return null;
}

export function breedingDatePreview(start: string, value: BreedingSpeciesSettings) {
  const displayDate = (day: string) => {
    const [year, month, date] = day.split("-").map(Number);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${String(date).padStart(2, "0")} ${months[month - 1]} ${year}`;
  };
  return [
    { label: "Ultrasound", date: displayDate(addDays(start, value.ultrasound_days)) },
    { label: "Checkup", date: displayDate(addDays(start, value.checkup_days)) },
    { label: "Khushk", date: displayDate(addDays(start, value.dry_off_days)) },
    { label: "Bachha", date: displayDate(addDays(start, value.calving_days)) },
  ];
}
