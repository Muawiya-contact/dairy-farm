import { describe, expect, it } from "vitest";
import { addDays } from "../../src/lib/dates";
import { estimatedHijriDate, formatHijriDate, gyarhwinReminder, nextGyarhwinDate } from "../../src/lib/gyarhwin";

const day = nextGyarhwinDate("2026-10-15", 0)!;

describe("Gyarhwin advisory", () => {
  it("shows early preparation on the 9th, preparation on the 10th, and the 11th reminder", () => {
    expect(day).toBeTruthy();
    expect(estimatedHijriDate(day)?.day).toBe(11);
    expect(estimatedHijriDate(addDays(day, -1))?.day).toBe(10);
    expect(estimatedHijriDate(addDays(day, -2))?.day).toBe(9);
    expect(gyarhwinReminder(addDays(day, -2), true, 0)?.phase).toBe("early");
    expect(gyarhwinReminder(addDays(day, -1), true, 0)?.phase).toBe("prepare");
    expect(gyarhwinReminder(day, true, 0)?.phase).toBe("today");
    expect(gyarhwinReminder(addDays(day, -3), true, 0)).toBeNull();
    expect(gyarhwinReminder(addDays(day, 1), true, 0)).toBeNull();
  });

  it("respects the owner setting and local moon-sighting adjustment", () => {
    expect(gyarhwinReminder(day, false, 0)).toBeNull();
    expect(gyarhwinReminder(addDays(day, 1), true, -1)?.phase).toBe("today");
    expect(nextGyarhwinDate("2026-10-15", -1)).toBe(addDays(day, 1));
    expect(estimatedHijriDate(addDays(day, 1), -1)).toEqual(estimatedHijriDate(day));
  });

  it("rejects invalid dates and offsets rather than reporting a false reminder", () => {
    expect(() => estimatedHijriDate("2026-02-30")).toThrow(RangeError);
    expect(() => estimatedHijriDate(day, 3)).toThrow(RangeError);
    expect(() => estimatedHijriDate(day, 0.5)).toThrow(RangeError);
  });

  it("uses the deterministic tabular conversion even without browser calendar data", () => {
    expect(estimatedHijriDate("0622-07-19")).toEqual({ year: 1, month: 1, day: 1 });
    expect(estimatedHijriDate("2011-07-31")).toEqual({ year: 1432, month: 8, day: 29 });
    expect(formatHijriDate({ year: 1448, month: 6, day: 9 })).toBe("9 Jumada al-Akhirah 1448");
  });

  it("always finds the next 11th and applies the selected adjustment", () => {
    for (const offset of [-2, -1, 0, 1, 2]) {
      const next = nextGyarhwinDate("2026-12-11", offset);
      expect(next).not.toBeNull();
      expect(estimatedHijriDate(next!, offset).day).toBe(11);
    }
  });
});
