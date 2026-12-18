import { normalizeAnimalInput, type NormalizedAnimalInput } from "./animal-life";
import { parseCsv } from "./import-preview";

export const ANIMAL_IMPORT_MAX_BYTES = 2_000_000;
export const ANIMAL_IMPORT_MAX_ROWS = 5_000;
export const ANIMAL_IMPORT_PAGE_SIZE = 50;

export const ANIMAL_IMPORT_COLUMNS = [
  "tag", "species", "sex", "category", "source", "arrival_date", "name", "breed", "milking_status",
  "birth_date", "estimated_age_months_at_arrival", "purchase_date", "purchase_price", "seller_name",
  "purchase_location", "mother_tag", "sire", "notes",
] as const;
export type AnimalImportColumn = typeof ANIMAL_IMPORT_COLUMNS[number];
export type AnimalImportRow = NormalizedAnimalInput;
export type AnimalImportIssue = { field: string; message: string };
export type AnimalImportReviewRow = {
  sourceRow: number;
  cells: string[];
  mapped: Partial<Record<AnimalImportColumn, string>>;
  animal?: AnimalImportRow;
  issues: AnimalImportIssue[];
  duplicate: boolean;
  skipped: boolean;
  warnings: string[];
};
export type ExistingAnimalIdentity = { id: string; tag: string; sex: string; birth_date: string | null; life_status: string; created_at?: string };
export type ImportMapping = (AnimalImportColumn | "ignore")[];

class AnimalImportFieldError extends RangeError {
  constructor(readonly field: string, message: string) {
    super(message);
    this.name = "AnimalImportFieldError";
  }
}

const cleanText = (value: unknown) => String(value ?? "").normalize("NFKC").trim();
const headerKey = (value: string) => cleanText(value).toLocaleLowerCase("en-US").replace(/[\s_-]+/gu, "").replace(/[^\p{L}\p{N}]/gu, "");
export const normalizeAnimalTag = (value: string) => cleanText(value).replace(/\s+/gu, " ");
export const animalTagKey = (value: string) => normalizeAnimalTag(value).toLocaleLowerCase("en-US");

const aliases: Record<AnimalImportColumn, string[]> = {
  tag: ["tag", "tag no", "tag number", "number", "nambar", "nmbr"],
  species: ["species", "qism", "jins-e-janwar", "janwar qism"],
  sex: ["sex", "jins", "gender"],
  category: ["category", "kism", "darja", "janwar group"],
  source: ["source", "zariya", "kahan se", "aane ka zariya"],
  arrival_date: ["arrival_date", "arrival date", "aamad", "aane ki tareekh", "farm date"],
  name: ["name", "naam"],
  breed: ["breed", "nasl"],
  milking_status: ["milking_status", "milking status", "doodh ki halat", "milk status"],
  birth_date: ["birth_date", "birth date", "dob", "paidaish"],
  estimated_age_months_at_arrival: ["estimated_age_months_at_arrival", "estimated age months at arrival", "age months", "taqreebi umar maheene"],
  purchase_date: ["purchase_date", "purchase date", "kharid tareekh"],
  purchase_price: ["purchase_price", "purchase price", "price", "qeemat", "kharid qeemat"],
  seller_name: ["seller_name", "seller name", "seller", "bechne wala"],
  purchase_location: ["purchase_location", "purchase location", "mandi", "kharid jagah"],
  mother_tag: ["mother_tag", "mother tag", "mother", "maa", "maa ka tag"],
  sire: ["sire", "baap", "walid", "bull name"],
  notes: ["notes", "note", "tafseel"],
};
const aliasMap = new Map(Object.entries(aliases).flatMap(([column, values]) => values.map((value) => [headerKey(value), column as AnimalImportColumn])));

export function guessAnimalImportMapping(headers: string[]): ImportMapping {
  return headers.map((header) => aliasMap.get(headerKey(header)) ?? "ignore");
}

export function animalImportMappingIssues(headers: string[], mapping: ImportMapping, fallback: { species: string; source: string }): string[] {
  const issues: string[] = [];
  if (mapping.length !== headers.length) issues.push("Har source column ke liye mapping chunein.");
  const selected = mapping.filter((field): field is AnimalImportColumn => field !== "ignore");
  if (new Set(selected).size !== selected.length) issues.push("Aik app field ko do source columns se map nahi kar sakte.");
  for (const required of ["tag", "sex", "category", "arrival_date"] as const) {
    if (!selected.includes(required)) issues.push(`${required} ka column zaroor map karein.`);
  }
  if (!selected.includes("species") && !fallback.species) issues.push("Species ka column map karein ya sab rows ke liye aik qism chunein.");
  if (!selected.includes("source") && !fallback.source) issues.push("Source ka column map karein ya sab rows ke liye aik zariya chunein.");
  return [...new Set(issues)];
}

function valueAlias(field: AnimalImportColumn, input: string): string {
  const value = cleanText(input).toLocaleLowerCase("en-US").replace(/[\s_-]+/gu, " ");
  const groups: Partial<Record<AnimalImportColumn, Record<string, string>>> = {
    species: { cow: "cow", gaye: "cow", gai: "cow", buffalo: "buffalo", bhains: "buffalo", bhens: "buffalo" },
    sex: { female: "female", madah: "female", maada: "female", f: "female", male: "male", nar: "male", m: "male" },
    category: { cow: "cow", "bari madah": "cow", gaye: "cow", heifer: "heifer", bachhi: "heifer", wachhi: "heifer", calf: "calf", bachha: "calf", katta: "calf", kati: "calf", bull: "bull", saand: "bull", sanh: "bull" },
    source: { born: "born", paida: "born", farm: "born", purchased: "purchased", khareeda: "purchased", kharida: "purchased", kharid: "purchased", gift: "gift", tohfa: "gift", transfer: "transfer", muntaqil: "transfer", other: "other", deegar: "other" },
    milking_status: { milking: "milking", doodh: "milking", dry: "dry", khushk: "dry", none: "none", nahi: "none" },
  };
  return groups[field]?.[value] ?? value;
}

export function animalImportValuePreview(field: ImportMapping[number], values: string[]): string {
  if (field === "ignore") return "Shamil nahi hoga";
  const samples = [...new Set(values.map(cleanText).filter(Boolean))].slice(0, 3);
  if (!samples.length) return "—";
  if (field === "arrival_date" || field === "birth_date" || field === "purchase_date") {
    return samples.map((value) => {
      try { return `${value} → ${parseAnimalImportDate(value)}`; }
      catch { return `${value} → tareekh durust karein`; }
    }).join(" · ");
  }
  if (!["species", "sex", "category", "source", "milking_status"].includes(field)) return "Pehchana gaya";
  return samples.map((value) => `${value} → ${valueAlias(field, value)}`).join(" · ");
}

function isoDate(year: number, month: number, day: number): string | null {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseAnimalImportDate(input: string): string {
  const value = cleanText(input);
  if (!value) return "";
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (match) {
    const parsed = isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
    if (parsed) return parsed;
  }
  match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  if (match) {
    const parsed = isoDate(Number(match[3]), Number(match[2]), Number(match[1]));
    if (parsed) return parsed;
  }
  match = /^(\d{1,2})[-\s]([a-z]{3,9})[-\s](\d{4})$/i.exec(value);
  if (match) {
    const monthNames = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
    const month = new Map<string, number>(monthNames.map((name, i) => [name, i + 1]));
    const number = month.get(match[2].slice(0, 3).toLocaleLowerCase("en-US"));
    if (number) {
      const parsed = isoDate(Number(match[3]), number, Number(match[1]));
      if (parsed) return parsed;
    }
  }
  throw new RangeError("Tareekh YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY ya DD-Mon-YYYY mein likhein.");
}

export function dateInPakistan(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (name: string) => parts.find((item) => item.type === name)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function normalizeAnimalImportRow(raw: Partial<Record<AnimalImportColumn, string>>, today: string): AnimalImportRow {
  const value = (field: AnimalImportColumn) => raw[field] ?? "";
  const estimate = value("estimated_age_months_at_arrival");
  const parseDateField = (field: "arrival_date" | "birth_date" | "purchase_date") => {
    try { return parseAnimalImportDate(value(field)); }
    catch (error) {
      throw new AnimalImportFieldError(field, error instanceof Error ? error.message : "Tareekh sahi format mein likhein.");
    }
  };
  return normalizeAnimalInput({
    tag: value("tag"), name: value("name"), species: valueAlias("species", value("species")),
    breed: value("breed"), sex: valueAlias("sex", value("sex")), category: valueAlias("category", value("category")),
    source: valueAlias("source", value("source")), milkingStatus: valueAlias("milking_status", value("milking_status")),
    arrival: parseDateField("arrival_date"), birth: parseDateField("birth_date"),
    estimatedAgeMonths: estimate, purchaseDate: parseDateField("purchase_date"),
    purchasePrice: value("purchase_price"), sellerName: value("seller_name"), purchaseLocation: value("purchase_location"),
    motherTag: value("mother_tag"), sire: value("sire"), notes: value("notes"), today,
  });
}

function fieldFromError(message: string): string {
  if (/maa/i.test(message)) return "mother_tag";
  if (/tag/i.test(message)) return "tag";
  if (/species|qism/i.test(message)) return "species";
  if (/jins|sex/i.test(message)) return "sex";
  if (/group|category/i.test(message)) return "category";
  if (/zariya|source/i.test(message)) return "source";
  if (/paidaish|birth/i.test(message)) return "birth_date";
  if (/kharid ki tareekh|kharid date/i.test(message)) return "purchase_date";
  if (/kharid qeemat/i.test(message)) return "purchase_price";
  if (/umar/i.test(message)) return "estimated_age_months_at_arrival";
  if (/naam/i.test(message)) return "name";
  if (/nasl/i.test(message)) return "breed";
  if (/notes/i.test(message)) return "notes";
  if (/tareekh|arrival|aane/i.test(message)) return "arrival_date";
  return "row";
}

export function reviewAnimalImportRows(
  rows: { sourceRow: number; cells: string[]; warnings?: string[] }[],
  mapping: ImportMapping,
  fallback: { species: string; source: string },
  today: string,
  existingAnimals: ExistingAnimalIdentity[],
): AnimalImportReviewRow[] {
  const activeKeys = new Set(existingAnimals.filter((animal) => animal.life_status === "active").map((animal) => animalTagKey(animal.tag)));
  const known = new Map<string, ExistingAnimalIdentity>();
  for (const animal of [...existingAnimals].sort((a, b) => Number(b.life_status === "active") - Number(a.life_status === "active")
    || (b.created_at ?? "").localeCompare(a.created_at ?? ""))) {
    const key = animalTagKey(animal.tag);
    if (!known.has(key)) known.set(key, animal);
  }
  const tagCounts = new Map<string, number>();
  const prepared = rows.map((entry) => {
    const mapped: Partial<Record<AnimalImportColumn, string>> = {};
    const issues: AnimalImportIssue[] = (entry.warnings ?? []).filter((warning) => /formula ka cached result nahi/i.test(warning))
      .map((message) => ({ field: "formula", message }));
    mapping.forEach((field, index) => {
      if (field !== "ignore") mapped[field] = cleanText(entry.cells[index] ?? "");
    });
    if (!mapped.species && !mapping.includes("species")) mapped.species = fallback.species;
    if (!mapped.source && !mapping.includes("source")) mapped.source = fallback.source;
    if (entry.cells.length > mapping.length) issues.push({ field: "row", message: "Header ke baad extra cells hain; row chhodein ya file theek karein." });
    try {
      const animal = normalizeAnimalImportRow(mapped, today);
      const key = animalTagKey(animal.tag);
      tagCounts.set(key, (tagCounts.get(key) ?? 0) + 1);
      return { sourceRow: entry.sourceRow, cells: [...entry.cells], mapped, issues, animal, duplicate: false, skipped: false, warnings: [...(entry.warnings ?? [])] };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Janwar ki maloomat sahi nahi.";
      issues.push({ field: error instanceof AnimalImportFieldError ? error.field : fieldFromError(message), message });
      return { sourceRow: entry.sourceRow, cells: [...entry.cells], mapped, issues, duplicate: false, skipped: false, warnings: [...(entry.warnings ?? [])] };
    }
  });
  const preparedByTag = new Map<string, (typeof prepared)[number]>();
  const preparedTagCounts = new Map<string, number>();
  for (const row of prepared) {
    if (row.animal) {
      const key = animalTagKey(row.animal.tag);
      preparedByTag.set(key, row);
      preparedTagCounts.set(key, (preparedTagCounts.get(key) ?? 0) + 1);
    }
  }
  for (const row of prepared) {
    if (!row.animal) continue;
    const key = animalTagKey(row.animal.tag);
    if ((tagCounts.get(key) ?? 0) > 1 || activeKeys.has(key)) {
      row.duplicate = true;
      row.issues.push({ field: "tag", message: activeKeys.has(key) ? "Yeh tag active herd mein pehle se hai." : "Is file mein yeh tag dobara aaya hai." });
    }
    if (row.animal.mother_tag) {
      const motherKey = animalTagKey(row.animal.mother_tag);
      if ((preparedTagCounts.get(motherKey) ?? 0) > 1) {
        row.issues.push({ field: "mother_tag", message: "Maa ka tag file mein dohraya gaya hai. Pehle duplicate tags durust karein." });
        continue;
      }
      const motherRow = preparedByTag.get(motherKey);
      const mother = motherRow?.issues.length === 0 ? motherRow.animal : known.get(motherKey);
      if (!mother) row.issues.push({ field: "mother_tag", message: "Maa ka tag file ya farm ke janwaron mein nahi mila." });
      else if (mother.sex !== "female") row.issues.push({ field: "mother_tag", message: "Maa ke tag wala janwar female hona chahiye." });
      else if (mother === row.animal || ("birth_date" in mother && mother.birth_date && row.animal.birth_date && mother.birth_date >= row.animal.birth_date)) {
        row.issues.push({ field: "mother_tag", message: "Maa ki paidaish bachhay se pehle honi chahiye." });
      }
    }
  }
  const rowByTag = preparedByTag;
  const color = new Map<string, 0 | 1 | 2>();
  const invalidMotherLinks = new Set<string>();
  for (const [startKey, startRow] of rowByTag) {
    if (!startRow.animal?.mother_tag || color.get(startKey) === 2) continue;
    const path: string[] = [];
    let key = startKey;
    while (rowByTag.has(key) && !color.get(key)) {
      color.set(key, 1);
      path.push(key);
      const motherTag = rowByTag.get(key)?.animal?.mother_tag;
      if (!motherTag) { key = ""; break; }
      const motherKey = animalTagKey(motherTag);
      if (!rowByTag.has(motherKey)) { key = ""; break; }
      key = motherKey;
    }
    if (key && color.get(key) === 1) for (const pathKey of path) invalidMotherLinks.add(pathKey);
    if (key && invalidMotherLinks.has(key)) for (const pathKey of path) invalidMotherLinks.add(pathKey);
    for (let index = path.length - 1; index >= 0; index--) {
      const pathKey = path[index];
      const motherTag = rowByTag.get(pathKey)?.animal?.mother_tag;
      if (motherTag && invalidMotherLinks.has(animalTagKey(motherTag))) invalidMotherLinks.add(pathKey);
      color.set(pathKey, 2);
    }
  }
  for (const key of invalidMotherLinks) {
    rowByTag.get(key)?.issues.push({ field: "mother_tag", message: "File mein maa ke links ka chakkar hai. Har maa ka tag sahi karein." });
  }
  return prepared;
}

export function csvSafeCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[\s]*[=+\-@]/u.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function animalImportReportCsv(rows: AnimalImportReviewRow[]): string {
  const lines = [["Source row", "Tag", "Name", "Status", "Reason"].map(csvSafeCell).join(",")];
  for (const row of rows) {
    const status = row.skipped ? "Chhori hui" : row.issues.length ? "Durusti darkar" : "Tayyar";
    lines.push([row.sourceRow, row.animal?.tag ?? row.mapped.tag ?? "", row.animal?.name ?? row.mapped.name ?? "", status,
      row.issues.map((issue) => issue.message).join("; ")].map(csvSafeCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export async function animalImportPayloadHash(rows: AnimalImportRow[], skippedCount: number): Promise<string> {
  const json = JSON.stringify({ rows, skippedCount });
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(json));
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

export function parseAnimalCsv(text: string): string[][] {
  if (new TextEncoder().encode(text).byteLength > ANIMAL_IMPORT_MAX_BYTES) throw new RangeError("File 2 MB se chhoti rakhein.");
  return parseCsv(text);
}
