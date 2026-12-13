export type MilkQualityField = "fat_percent" | "snf_percent" | "lr" | "temperature_c";

export type MilkQuality = Record<MilkQualityField, number | null>;

export const EMPTY_MILK_QUALITY: MilkQuality = {
  fat_percent: null,
  snf_percent: null,
  lr: null,
  temperature_c: null,
};

type QualityRule = {
  label: string;
  max: number;
  decimals: number;
  allowZero?: boolean;
  warningMin: number;
  warningMax: number;
};

const RULES: Record<MilkQualityField, QualityRule> = {
  fat_percent: { label: "Fat", max: 15, decimals: 2, warningMin: 2.5, warningMax: 10 },
  snf_percent: { label: "SNF", max: 20, decimals: 2, warningMin: 7, warningMax: 10 },
  lr: { label: "LR", max: 50, decimals: 2, warningMin: 22, warningMax: 36 },
  temperature_c: { label: "Temperature", max: 60, decimals: 1, allowZero: true, warningMin: 0, warningMax: 40 },
};

/**
 * Browser number inputs accept exponent notation and inconsistent locale values.
 * Quality readings are deliberately parsed as strict decimal text, with a comma
 * accepted as the decimal separator for farm staff using a phone keyboard.
 */
export function parseMilkQualityValue(field: MilkQualityField, raw: string): number | null {
  const value = raw.trim();
  if (!value) return null;
  const rule = RULES[field];
  const sign = field === "temperature_c" ? "-?" : "";
  const expression = new RegExp(`^${sign}\\d+(?:[.,]\\d{1,${rule.decimals}})?$`);
  if (!expression.test(value)) throw new RangeError(`${rule.label} ka number theek likhein.`);
  const parsed = Number(value.replace(",", "."));
  const minimum = field === "temperature_c" ? -5 : rule.allowZero ? 0 : Number.EPSILON;
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > rule.max) {
    const range = field === "temperature_c" ? "-5 se 60 tak" : `0 se zyada aur ${rule.max} tak`;
    throw new RangeError(`${rule.label} ${range} likhein.`);
  }
  return parsed;
}

export function parseMilkQuality(values: Record<MilkQualityField, string>): MilkQuality {
  return {
    fat_percent: parseMilkQualityValue("fat_percent", values.fat_percent),
    snf_percent: parseMilkQualityValue("snf_percent", values.snf_percent),
    lr: parseMilkQualityValue("lr", values.lr),
    temperature_c: parseMilkQualityValue("temperature_c", values.temperature_c),
  };
}

export function milkQualityWarnings(quality: MilkQuality): MilkQualityField[] {
  return (Object.keys(RULES) as MilkQualityField[]).filter((field) => {
    const value = quality[field];
    const rule = RULES[field];
    return value !== null && (value < rule.warningMin || value > rule.warningMax);
  });
}

export function milkQualityLabel(field: MilkQualityField): string {
  return RULES[field].label;
}

export function milkQualityDisplay(quality: Partial<MilkQuality>): string[] {
  return (Object.keys(RULES) as MilkQualityField[]).flatMap((field) => {
    const value = quality[field];
    // A preview can briefly read rows from staging before this PR's additive
    // columns are applied, in which case PostgREST omits them as undefined.
    if (value == null) return [];
    const suffix = field === "temperature_c" ? "°C" : field === "lr" ? "" : "%";
    return [`${RULES[field].label} ${value}${suffix}`];
  });
}
