import { daysBetween } from "./dates";
import type { Animal, FarmData } from "./farm-data";

export type AnimalSource = "born" | "purchased" | "gift" | "transfer" | "other";
export type AnimalExit = "sold" | "dead" | "removed";
const semenTypeLabels: Record<string, string> = { normal: "Mamooli", sexed: "Jins ke mutabiq", bull: "Saand" };
const calvingOutcomeLabels: Record<string, string> = { alive: "Zinda", dead: "Wafat", twins: "Joray", normal: "Mamool ke mutabiq", stillborn: "Paidaish par wafat" };

export function matchesAnimalFilter(animal: Pick<Animal, "life_status" | "species" | "milking_status"> & Partial<Pick<Animal, "category">>, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === "active" || filter === "sold" || filter === "dead" || filter === "removed") return animal.life_status === filter;
  if (filter === "heifer" || filter === "calf") return animal.life_status === "active" && animal.category === filter;
  return animal.life_status === "active" && (animal.species === filter || animal.milking_status === filter);
}

const validDate = (value: string, today: string, label: string): string => {
  try {
    if (daysBetween(value, today) < 0) throw new RangeError();
  } catch { throw new RangeError(`${label} ki sahi, aaj tak ki tareekh chunein.`); }
  return value;
};

export function parseAnimalDates(input: {
  source: AnimalSource; arrival: string; birth: string;
  estimatedYears: string; estimatedMonths: string; purchaseDate?: string; today: string;
}): { arrival_date: string; birth_date: string | null; estimated_age_months_at_arrival: number | null; purchase_date: string | null } {
  const birth = input.birth.trim();
  const arrival = input.source === "born" ? birth : input.arrival.trim();
  if (input.source === "born" && !birth) throw new RangeError("Farm par paida janwar ki paidaish ki tareekh likhein.");
  if (!arrival) throw new RangeError("Farm mein aane ki tareekh likhein.");
  validDate(arrival, input.today, "Aane");
  if (birth) {
    validDate(birth, input.today, "Paidaish");
    if (daysBetween(birth, arrival) < 0) throw new RangeError("Paidaish farm mein aane ke baad nahi ho sakti.");
  }
  const years = input.estimatedYears.trim();
  const months = input.estimatedMonths.trim();
  const hasEstimate = years !== "" || months !== "";
  if (birth && hasEstimate) throw new RangeError("Paidaish ki tareekh ya taqreebi umar mein se aik chunein.");
  if (input.source === "born" && hasEstimate) throw new RangeError("Farm par paida janwar ki asli paidaish likhein.");
  const integer = (value: string, max: number) => {
    if (!/^\d+$/.test(value) || Number(value) > max) throw new RangeError("Taqreebi umar saal 0-50 aur maheene 0-11 mein likhein.");
    return Number(value);
  };
  const estimate = hasEstimate ? integer(years || "0", 50) * 12 + integer(months || "0", 11) : null;
  if (estimate != null && estimate > 600) throw new RangeError("Taqreebi umar 50 saal se zyada nahi ho sakti.");
  const purchase = input.source === "purchased" ? input.purchaseDate?.trim() || "" : "";
  if (purchase) {
    validDate(purchase, input.today, "Kharid");
    if (birth && daysBetween(birth, purchase) < 0) throw new RangeError("Kharid ki tareekh paidaish se pehle nahi ho sakti.");
  }
  return { arrival_date: arrival, birth_date: birth || null,
    estimated_age_months_at_arrival: estimate, purchase_date: purchase || null };
}

export type NormalizedAnimalInput = {
  tag: string;
  name: string | null;
  species: "cow" | "buffalo";
  breed: string | null;
  sex: "female" | "male";
  category: "cow" | "heifer" | "calf" | "bull";
  milking_status: "milking" | "dry" | "none";
  source: AnimalSource;
  arrival_date: string;
  birth_date: string | null;
  estimated_age_months_at_arrival: number | null;
  purchase_date: string | null;
  purchase_price: number | null;
  seller_name: string | null;
  purchase_location: string | null;
  mother_tag: string | null;
  sire: string | null;
  notes: string | null;
};

/** Normalize and validate animal identity and profile data for both manual and spreadsheet entry. */
export function normalizeAnimalInput(input: {
  tag: string; name?: string; species: string; breed?: string; sex: string; category: string;
  milkingStatus?: string; source: string; arrival: string; birth?: string;
  estimatedYears?: string; estimatedMonths?: string; estimatedAgeMonths?: string;
  purchaseDate?: string; purchasePrice?: string; sellerName?: string; purchaseLocation?: string;
  motherTag?: string; sire?: string; notes?: string; today: string;
}): NormalizedAnimalInput {
  const clean = (value?: string) => (value ?? "").normalize("NFKC").trim();
  const tag = clean(input.tag).replace(/\s+/gu, " ");
  if (!tag) throw new RangeError("Janwar ka tag likhein.");
  if (tag.length > 30) throw new RangeError("Tag 30 characters se zyada nahi ho sakta.");
  const species = clean(input.species).toLowerCase();
  const sex = clean(input.sex).toLowerCase();
  const category = clean(input.category).toLowerCase();
  const source = clean(input.source).toLowerCase() as AnimalSource;
  if (species !== "cow" && species !== "buffalo") throw new RangeError("Janwar ki qism cow ya buffalo chunein.");
  if (sex !== "female" && sex !== "male") throw new RangeError("Jins female ya male chunein.");
  if (!["cow", "heifer", "calf", "bull"].includes(category)) throw new RangeError("Janwar ka group cow, heifer, calf ya bull chunein.");
  if (!["born", "purchased", "gift", "transfer", "other"].includes(source)) throw new RangeError("Janwar ka aane ka zariya sahi chunein.");
  if ((category === "bull" && sex !== "male") || (["cow", "heifer"].includes(category) && sex !== "female")) {
    throw new RangeError("Jins aur janwar ka group aik doosre se match nahi karte.");
  }
  const rawMilking = clean(input.milkingStatus).toLowerCase();
  const milking = sex === "male" ? "none" : rawMilking || (category === "cow" ? "milking" : "none");
  if (!["milking", "dry", "none"].includes(milking)) throw new RangeError("Doodh ki halat milking, dry ya none honi chahiye.");
  const hasPurchaseDetails = [input.purchaseDate, input.purchasePrice, input.sellerName, input.purchaseLocation]
    .some((value) => clean(value) !== "");
  if (source !== "purchased" && hasPurchaseDetails) {
    throw new RangeError("Kharid ki tafseel sirf kharide huay janwar ke liye darj karein.");
  }
  const estimated = clean(input.estimatedAgeMonths);
  let estimatedYears = clean(input.estimatedYears);
  let estimatedMonths = clean(input.estimatedMonths);
  if (estimated) {
    if (!/^\d+$/.test(estimated) || Number(estimated) > 600) throw new RangeError("Taqreebi umar 0 se 600 poore maheene honi chahiye.");
    estimatedYears = String(Math.floor(Number(estimated) / 12));
    estimatedMonths = String(Number(estimated) % 12);
  }
  const dates = parseAnimalDates({ source, arrival: clean(input.arrival), birth: clean(input.birth), estimatedYears,
    estimatedMonths, purchaseDate: clean(input.purchaseDate), today: input.today });
  const optional = (value?: string) => clean(value) || null;
  const name = optional(input.name);
  const breed = optional(input.breed);
  const notes = optional(input.notes);
  const sellerName = source === "purchased" ? optional(input.sellerName) : null;
  const purchaseLocation = source === "purchased" ? optional(input.purchaseLocation) : null;
  const sire = optional(input.sire);
  const motherTag = optional(input.motherTag)?.replace(/\s+/gu, " ") ?? null;
  if (name && name.length > 80) throw new RangeError("Janwar ka naam 80 characters se zyada nahi ho sakta.");
  if (breed && breed.length > 60) throw new RangeError("Nasl 60 characters se zyada nahi ho sakti.");
  if (notes && notes.length > 1000) throw new RangeError("Notes 1000 characters se zyada nahi ho sakte.");
  if (sellerName && sellerName.length > 120) throw new RangeError("Bechne wale ka naam 120 characters se zyada nahi ho sakta.");
  if (purchaseLocation && purchaseLocation.length > 160) throw new RangeError("Kharid ki jagah 160 characters se zyada nahi ho sakti.");
  if (sire && sire.length > 120) throw new RangeError("Baap / sire ka naam 120 characters se zyada nahi ho sakta.");
  const rawPrice = source === "purchased" ? clean(input.purchasePrice) : "";
  let purchasePrice: number | null = null;
  if (rawPrice) {
    const validNumber = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/;
    if (!validNumber.test(rawPrice)) throw new RangeError("Kharid qeemat 0 ya us se zyada, 2 decimal tak likhein.");
    const canonical = rawPrice.replace(/,/g, "");
    purchasePrice = Number(canonical);
    if (!Number.isFinite(purchasePrice) || purchasePrice > 9_999_999_999.99) throw new RangeError("Kharid qeemat sahi range mein likhein.");
  }
  return { tag, name, species: species as "cow" | "buffalo", breed, sex: sex as "female" | "male",
    category: category as NormalizedAnimalInput["category"], milking_status: milking as NormalizedAnimalInput["milking_status"],
    source, ...dates, purchase_price: purchasePrice, seller_name: sellerName, purchase_location: purchaseLocation,
    mother_tag: motherTag, sire, notes };
}

function completeMonths(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.max(0, (ty - fy) * 12 + tm - fm - (td < fd ? 1 : 0));
}

export function animalAge(animal: Pick<Animal, "birth_date" | "arrival_date" | "estimated_age_months_at_arrival" | "life_status" | "exit_date">, today: string): string {
  const asOf = animal.life_status === "active" ? today : animal.exit_date ?? today;
  let months: number;
  let approximate = false;
  if (animal.birth_date) months = completeMonths(animal.birth_date, asOf);
  else if (animal.arrival_date && animal.estimated_age_months_at_arrival != null) {
    months = animal.estimated_age_months_at_arrival + completeMonths(animal.arrival_date, asOf);
    approximate = true;
  } else return "Darj nahi";
  const years = Math.floor(months / 12);
  const remainder = months % 12;
  const age = years ? `${years} saal${remainder ? ` ${remainder} maheene` : ""}` : `${remainder} maheene`;
  return `${approximate ? "Taqreeban " : ""}${age}${animal.life_status === "active" ? "" : " (ikhtitam par)"}`;
}

export type AnimalLifeEvent = { id: string; date: string; title: string; detail: string };
export function animalLifeEvents(animal: Animal, data: Pick<FarmData, "health" | "inseminations" | "calvings">): AnimalLifeEvent[] {
  const events: AnimalLifeEvent[] = [];
  if (animal.birth_date) events.push({ id: "birth", date: animal.birth_date, title: "Paidaish", detail: animal.source === "born" ? "Farm par paida hua" : "Paidaish ki darj shuda tareekh" });
  if (animal.arrival_date && (animal.source !== "born" || !animal.birth_date)) {
    const source = { purchased: "Kharida", gift: "Tohfa", transfer: "Transfer", other: "Doosra zariya", born: "Farm par paida hua" }[animal.source] ?? "Farm mein aaya";
    events.push({ id: "arrival", date: animal.arrival_date, title: "Farm mein aaya", detail: `${source}${animal.purchase_price == null ? "" : ` · Rs ${Number(animal.purchase_price).toLocaleString("en-PK")}`}` });
  }
  for (const h of data.health.filter((row) => row.animal_id === animal.id))
    events.push({ id: `health:${h.id}`, date: h.event_date, title: "Sehat", detail: h.title });
  for (const i of data.inseminations.filter((row) => row.animal_id === animal.id))
    events.push({ id: `breeding:${i.id}`, date: i.service_date, title: "Nasl kashi", detail: i.semen_name || semenTypeLabels[i.semen_type] || "Semen darj nahi" });
  for (const c of data.calvings.filter((row) => row.animal_id === animal.id))
    events.push({ id: `calving:${c.id}`, date: c.calving_date, title: "Bachay ki paidaish", detail: calvingOutcomeLabels[c.outcome] || "Nateeja darj nahi" });
  if (animal.exit_date) events.push({ id: "exit", date: animal.exit_date,
    title: animal.life_status === "sold" ? "Farokht" : animal.life_status === "dead" ? "Wafat" : "Farm se nikla",
    detail: [animal.exit_reason, animal.sale_price == null ? "" : `Rs ${Number(animal.sale_price).toLocaleString("en-PK")}`].filter(Boolean).join(" · ") });
  return events.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}
/** Ear tags that are entirely digits are ordered by their numeric value. */
export function compareAnimalTags(a: { tag: string }, b: { tag: string }): number {
  const aNumeric = /^\d+$/.test(a.tag);
  const bNumeric = /^\d+$/.test(b.tag);
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  if (aNumeric && bNumeric) {
    const left = BigInt(a.tag);
    const right = BigInt(b.tag);
    if (left !== right) return left < right ? -1 : 1;
  }
  return a.tag.localeCompare(b.tag, "en", { numeric: true });
}

export function animalCategoryTitle(animal: { species: "cow" | "buffalo"; category: "cow" | "heifer" | "calf" | "bull" }): string {
  if (animal.category === "heifer") return "Bachhi";
  if (animal.category === "calf") return "Bacha";
  if (animal.category === "bull") return "Saand";
  return animal.species === "buffalo" ? "Bhains" : "Gaye";
}
