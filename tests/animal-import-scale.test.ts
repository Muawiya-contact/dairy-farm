import { expect, it } from "vitest";
import {
  ANIMAL_IMPORT_COLUMNS, parseAnimalCsv, reviewAnimalImportRows,
  guessAnimalImportMapping,
} from "../src/lib/animal-import";

it("parses and reviews 5,000 synthetic animal rows within the browser budget", () => {
  const header = [...ANIMAL_IMPORT_COLUMNS];
  const source = [header.join(","), ...Array.from({ length: 5_000 }, (_, index) => {
    const values: Record<string, string> = {
      tag: `SCALE-${String(index + 1).padStart(5, "0")}`,
      species: "cow", sex: "female", category: "cow", source: "gift", arrival_date: "2026-01-01",
    };
    return header.map((field) => values[field] ?? "").join(",");
  })].join("\r\n");
  const started = performance.now();
  const matrix = parseAnimalCsv(source);
  const mapping = guessAnimalImportMapping(matrix[0]);
  const rows = reviewAnimalImportRows(matrix.slice(1).map((cells, index) => ({ sourceRow: index + 2, cells })), mapping,
    { species: "", source: "" }, "2026-12-17", []);
  const elapsed = performance.now() - started;
  console.info("Animal CSV parse + 5,000-row review: " + elapsed.toFixed(1) + " ms");
  expect(rows).toHaveLength(5_000);
  expect(rows.every((row) => row.animal && row.issues.length === 0)).toBe(true);
  expect(elapsed).toBeLessThan(3_000);
});
