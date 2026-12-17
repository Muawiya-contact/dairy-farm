import { describe, expect, it } from "vitest";
import type { AnimalMilkRecord } from "@/lib/animal-profile-milk";
import { isLateAnimalMilkEntry, parseAnimalProfileMilkLitres, profileMilkGroups, validateAnimalMilkRange } from "@/lib/animal-profile-milk";

function record(id: string, date: string, shift: "morning" | "noon" | "evening", litres: number, created_at: string | null = null): AnimalMilkRecord {
  return { id, animal_id: "animal", shift_id: `shift-${date}-${shift}`, litres, notes: null, created_by: null, created_at, updated_at: null,
    shift: { id: `shift-${date}-${shift}`, milk_date: date, shift, total_litres: litres, mode: "per_animal", created_at: date, updated_at: date } } as AnimalMilkRecord;
}

describe("animal profile milk", () => {
  it("validates positive one-decimal litre entries up to 100 L", () => {
    expect(parseAnimalProfileMilkLitres("0.1")).toBe(0.1);
    expect(parseAnimalProfileMilkLitres("100")).toBe(100);
    for (const value of ["0", "101", "1.11", "-1", "1e2", ""]) expect(() => parseAnimalProfileMilkLitres(value)).toThrow();
  });

  it("accepts at most 31 past-or-today dates and rejects future, reversed or longer ranges", () => {
    expect(() => validateAnimalMilkRange("2026-12-01", "2026-12-31", "2026-12-31")).not.toThrow();
    for (const range of [["2026-12-03", "2026-12-01"], ["2026-12-01", "2027-01-01"], ["2026-11-30", "2026-12-31"]]) {
      expect(() => validateAnimalMilkRange(range[0], range[1], "2026-12-31")).toThrow();
    }
  });

  it("groups newest day first, orders shifts, and sums each day", () => {
    const groups = profileMilkGroups([
      record("evening", "2026-12-14", "evening", 5.9),
      record("morning", "2026-12-14", "morning", 6.5),
      record("older", "2026-12-12", "morning", 4.2),
    ]);
    expect(groups.map(({ date, rows, total }) => ({ date, shifts: rows.map((row) => row.shift.shift), total }))).toEqual([
      { date: "2026-12-14", shifts: ["morning", "evening"], total: 12.4 },
      { date: "2026-12-12", shifts: ["morning"], total: 4.2 },
    ]);
  });

  it("marks entries entered after their milk date as back-dated", () => {
    expect(isLateAnimalMilkEntry(record("late", "2026-12-12", "morning", 4, "2026-12-14T03:00:00Z"))).toBe(true);
    expect(isLateAnimalMilkEntry(record("same-day", "2026-12-12", "morning", 4, "2026-12-11T21:00:00Z"))).toBe(false);
    expect(isLateAnimalMilkEntry(record("legacy", "2026-12-12", "morning", 4))).toBe(false);
  });
});
