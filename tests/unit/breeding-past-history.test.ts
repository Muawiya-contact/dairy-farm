import { describe, expect, it } from "vitest";
import { breedingStats, validatePastCycles, type PastBreedingCycle } from "@/lib/breeding-past-history";

const sample: PastBreedingCycle[] = [
  { cycleNo: 1, inseminations: [{ date: "2023-02-10", semen: "NR-9", result: "pregnant" }], outcome: "calved", outcomeDate: "2023-12-20", femaleCalves: 0, maleCalves: 1, notes: "" },
  { cycleNo: 2, inseminations: [{ date: "2024-03-05", semen: "NR-9", result: "not_pregnant" }, { date: "2024-03-27", semen: "NR-14", result: "pregnant" }], outcome: "calved", outcomeDate: "2025-01-30", femaleCalves: 1, maleCalves: 0, notes: "" },
  { cycleNo: 3, inseminations: [{ date: "2025-06-02", semen: "NR-14", result: "not_pregnant" }, { date: "2025-06-24", semen: "NR-21", result: "pregnant" }], outcome: "aborted", outcomeDate: "2025-10-11", femaleCalves: 0, maleCalves: 0, notes: "" },
];

describe("past breeding history stats", () => {
  it("matches the Tag #55 reference history", () => {
    expect(breedingStats(sample)).toMatchObject({ totalInseminations: 5, totalPregnancies: 3, failAttempts: 2,
      totalCalves: 2, femaleCalves: 1, maleCalves: 1, conceptionRate: 60, inseminationsPerPregnancy: 5 / 3,
      calvingInterval: 407, calvingCount: 2 });
  });
  it("supports summary-only counts and empty histories", () => {
    expect(breedingStats([], [{ totalInseminations: 3, totalPregnancies: 2, femaleCalves: 1, maleCalves: 1, calvings: 2 }]))
      .toMatchObject({ totalInseminations: 3, totalPregnancies: 2, failAttempts: 1, calvingCount: 2, calvingInterval: null, conceptionRate: 67 });
    expect(breedingStats([]).calvingInterval).toBeNull();
  });
  it("rejects future, overlapping, out-of-order and impossible outcome records", () => {
    const invalid = [{ ...sample[1], inseminations: [...sample[1].inseminations].reverse() },
      { ...sample[2], inseminations: [{ ...sample[2].inseminations[1], date: "2025-01-01" }], outcomeDate: "2024-12-31" }];
    expect(validatePastCycles(invalid, "2025-01-01").length).toBeGreaterThan(0);
    expect(validatePastCycles([{ ...sample[0], femaleCalves: 0, maleCalves: 0 }], "2025-01-01"))
      .toContain("Cycle 1: at least one calf is required.");
  });
});
