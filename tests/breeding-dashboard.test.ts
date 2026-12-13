import { expect, test } from "vitest";
import { breedingDaysLabel, breedingDueLabel, breedingDueTone } from "@/lib/breeding-dashboard";
import { t } from "@/lib/i18n";

test("breeding dashboard labels phase duration and deadlines consistently", () => {
  expect(breedingDaysLabel({ phase: "ai_done", days_in_phase: 40 })).toBe("40 days post-AI");
  expect(breedingDaysLabel({ phase: "pregnant", days_in_phase: 68 })).toBe("68 days pregnant");
  expect(breedingDaysLabel({ phase: "pregnant", days_in_phase: 88 })).toBe("88 days pregnant");
  expect(breedingDaysLabel({ phase: "open", days_in_phase: 70 }, "roman-urdu")).toBe("70 din se khali");
  expect(breedingDueTone(-5)).toBe("late");
  expect(breedingDueTone(-1)).toBe("late");
  expect(breedingDueTone(0)).toBe("soon");
  expect(breedingDueTone(26)).toBe("later");
  expect(breedingDueLabel(-5)).toBe("5 din late");
  expect(breedingDueLabel(-5, "english")).toBe("5 days late");
  expect(breedingDueLabel(0)).toBe("Aaj");
  expect(breedingDueLabel(26)).toBe("26 din baad");
});

test("breeding labels use one language per locale rather than slash-paired text", () => {
  const keys = ["title", "open", "aiDone", "pregnant", "dry", "fresh", "setStatus", "add", "recordCalving", "newEntry"];
  for (const locale of ["english", "roman-urdu"] as const) {
    for (const key of keys) expect(t(locale, `breeding.${key}`)).not.toContain("/");
  }
});
