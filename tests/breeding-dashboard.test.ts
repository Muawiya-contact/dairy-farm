import { expect, test } from "vitest";
import { breedingDaysLabel, breedingDueLabel, breedingDueTone } from "@/lib/breeding-dashboard";

test("breeding dashboard labels phase duration and deadlines consistently", () => {
  expect(breedingDaysLabel({ phase: "ai_done", days_in_phase: 40 })).toBe("40 days post-AI");
  expect(breedingDaysLabel({ phase: "pregnant", days_in_phase: 68 })).toBe("68 days pregnant");
  expect(breedingDueTone(-5)).toBe("late");
  expect(breedingDueTone(0)).toBe("soon");
  expect(breedingDueTone(26)).toBe("later");
  expect(breedingDueLabel(-5)).toBe("5 din late");
  expect(breedingDueLabel(0)).toBe("Aaj");
  expect(breedingDueLabel(26)).toBe("26 din baad");
});
