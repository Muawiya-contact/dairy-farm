import { describe, expect, test } from "vitest";
import {
  animalImportMappingIssues, animalImportReportCsv, animalImportValuePreview, animalTagKey, guessAnimalImportMapping,
  normalizeAnimalImportRow, parseAnimalCsv, parseAnimalImportDate, reviewAnimalImportRows,
} from "../src/lib/animal-import";
import { normalizeAnimalInput } from "../src/lib/animal-life";

const today = "2026-12-17";
const headers = ["Tag No", "Qism", "Jins", "Kism", "Zariya", "Aane ki tareekh", "Naam", "Nasl", "DOB", "Maa ka tag"];
const mapping = guessAnimalImportMapping(headers);

describe("animal import mapping and normalization", () => {
  test("previews actual aliases and interpreted dates for the selected mapping", () => {
    expect(animalImportValuePreview("species", ["Gaye", "Bhains"])).toBe("Gaye → cow · Bhains → buffalo");
    expect(animalImportValuePreview("arrival_date", ["08/03/2026", "31/02/2026"]))
      .toBe("08/03/2026 → 2026-03-08 · 31/02/2026 → tareekh durust karein");
    expect(animalImportValuePreview("ignore", ["anything"])).toBe("Shamil nahi hoga");
  });
  test("maps reordered Roman Urdu headers and lets extra fields be ignored", () => {
    expect(mapping).toEqual(["tag", "species", "sex", "category", "source", "arrival_date", "name", "breed", "birth_date", "mother_tag"]);
    expect(animalImportMappingIssues(headers, mapping, { species: "", source: "" })).toEqual([]);
    expect(animalImportMappingIssues(["Tag", "Jins"], ["tag", "sex"], { species: "", source: "" }).join(" "))
      .toMatch(/category.*Source/);
    expect(animalImportMappingIssues(["Tag", "Tag No"], ["tag", "tag"], { species: "cow", source: "purchased" })[0])
      .toMatch(/do source columns/);
  });

  test("normalizes aliases, NFKC tags, dates, and category defaults", () => {
    const animal = normalizeAnimalImportRow({
      tag: "  ００１   A ", species: "Gaye", sex: "Madah", category: "Bari Madah", source: "Kharida",
      arrival_date: "09/12/2026", birth_date: "2020-02-29", name: "  گاۓ ",
    }, today);
    expect(animal.tag).toBe("001 A");
    expect(animal.species).toBe("cow");
    expect(animal.sex).toBe("female");
    expect(animal.category).toBe("cow");
    expect(animal.source).toBe("purchased");
    expect(animal.arrival_date).toBe("2026-12-09");
    expect(animal.birth_date).toBe("2020-02-29");
    expect(animal.milking_status).toBe("milking");
    expect(animalTagKey("  001   A ")).toBe("001 a");
  });

  test("accepts day-first formats and rejects invalid dates", () => {
    expect(parseAnimalImportDate("2026-03-08")).toBe("2026-03-08");
    expect(parseAnimalImportDate("08/03/2026")).toBe("2026-03-08");
    expect(parseAnimalImportDate("08-03-2026")).toBe("2026-03-08");
    expect(parseAnimalImportDate("08-Dec-2026")).toBe("2026-12-08");
    expect(() => parseAnimalImportDate("31/02/2026")).toThrow(/Tareekh/);
    expect(parseAnimalImportDate("")).toBe("");
  });

  test("shares manual form validation and preserves parsed date output", () => {
    const manual = normalizeAnimalInput({ tag: "M  1", species: "cow", sex: "female", category: "cow", source: "purchased",
      arrival: "2026-12-01", birth: "2025-12-01", purchaseDate: "2025-12-02", purchasePrice: "2500.50", today });
    expect(manual).toMatchObject({ tag: "M 1", arrival_date: "2026-12-01", birth_date: "2025-12-01", purchase_date: "2025-12-02", purchase_price: 2500.5 });
    expect(() => normalizeAnimalInput({ tag: "T", species: "cow", sex: "female", category: "bull", source: "gift", arrival: "2026-12-01", today }))
      .toThrow(/match nahi/);
    expect(() => normalizeAnimalInput({ tag: "T", species: "cow", sex: "male", category: "calf", source: "gift", arrival: "2026-12-01", birth: "2026-12-02", today }))
      .toThrow(/Paidaish farm mein aane/);
    expect(() => normalizeAnimalInput({ tag: "T", species: "cow", sex: "female", category: "cow", source: "gift", arrival: "2026-12-01", estimatedAgeMonths: "601", today }))
      .toThrow(/600/);
    expect(() => normalizeAnimalInput({ tag: "T", species: "cow", sex: "female", category: "cow", source: "purchased", arrival: "2026-12-01", purchasePrice: "1.234", today }))
      .toThrow(/2 decimal/);
    expect(() => normalizeAnimalInput({ tag: "T", species: "cow", sex: "female", category: "cow", source: "purchased", arrival: "2026-12-01", purchasePrice: "1,2", today }))
      .toThrow(/2 decimal/);
    expect(() => normalizeAnimalInput({ tag: "T", species: "cow", sex: "female", category: "cow", source: "gift", arrival: "2026-12-01", purchasePrice: "1", today }))
      .toThrow(/sirf kharide/);
  });

  test("flags active and in-file duplicates and validates mother references", () => {
    const rows = reviewAnimalImportRows([
      { sourceRow: 2, cells: ["M-1", "Gaye", "Madah", "Bari Madah", "Kharida", "2026-01-02", "", "", "2020-01-01", ""] },
      { sourceRow: 3, cells: ["A-1", "Gaye", "Madah", "Bari Madah", "Kharida", "2026-01-02", "", "", "2024-01-01", ""] },
      { sourceRow: 4, cells: ["A-1", "Gaye", "Madah", "Bari Madah", "Kharida", "2026-01-02", "", "", "2024-01-01", ""] },
      { sourceRow: 5, cells: ["B-1", "Gaye", "Nar", "Bachha", "Tohfa", "2026-01-02", "", "", "", "M-1"] },
      { sourceRow: 6, cells: ["ACTIVE", "Gaye", "Madah", "Bari Madah", "Kharida", "2026-01-02", "", "", "2020-01-01", ""] },
    ], mapping, { species: "", source: "" }, today, [{ id: "x", tag: "ACTIVE", sex: "female", birth_date: null, life_status: "active" }]);
    expect(rows[1].duplicate).toBe(true);
    expect(rows[2].duplicate).toBe(true);
    expect(rows[3].animal?.mother_tag).toBe("M-1");
    expect(rows[3].issues).toEqual([]);
    expect(rows[4].duplicate).toBe(true);
  });

  test("flags bad source-row references, ambiguous mothers, and in-file mother cycles", () => {
    const wrongPurchaseDate = reviewAnimalImportRows([
      { sourceRow: 2, cells: ["P-1", "Gaye", "Madah", "Bari Madah", "Kharida", "2026-01-02", "", "", "31/02/2026", ""] },
    ], mapping, { species: "", source: "" }, today, [])[0];
    expect(wrongPurchaseDate.issues[0]).toMatchObject({ field: "birth_date" });

    const cycle = reviewAnimalImportRows([
      { sourceRow: 2, cells: ["CYCLE-A", "Gaye", "Madah", "Bari Madah", "Tohfa", "2026-01-02", "", "", "", "CYCLE-B"] },
      { sourceRow: 3, cells: ["CYCLE-B", "Gaye", "Madah", "Bari Madah", "Tohfa", "2026-01-02", "", "", "", "CYCLE-A"] },
    ], mapping, { species: "", source: "" }, today, []);
    expect(cycle.every((row) => row.issues.some((issue) => issue.field === "mother_tag"))).toBe(true);
  });

  test("writes a UTF-8 BOM and neutralizes spreadsheet formulas in downloadable reports", () => {
    const rows = reviewAnimalImportRows([{ sourceRow: 2, cells: ["=1+1", "Gaye", "Madah", "Bari", "Kharida", "2026-01-02"] }],
      mapping, { species: "", source: "" }, today, []);
    const csv = animalImportReportCsv(rows);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("'=1+1");
    expect(() => parseAnimalCsv('tag\n"A-1')).toThrow(/quote band/);
  });
});
