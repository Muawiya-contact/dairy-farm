import { describe, expect, it } from "vitest";
import { DEFAULT_LOCALE, isLocale, t } from "@/lib/i18n";

describe("localization dictionary", () => {
  it("keeps Roman Urdu as the safe default", () => {
    expect(DEFAULT_LOCALE).toBe("roman-urdu");
    expect(t(DEFAULT_LOCALE, "nav.milk")).toBe("Doodh");
  });

  it("returns English interface wording without changing identifiers or data", () => {
    expect(t("english", "nav.milk")).toBe("Milk");
    expect(t("english", "nav.workers")).toBe("Workers");
    expect(t("english", "settings.milk")).toBe("Milk shifts");
    expect(t("roman-urdu", "nav.workers")).toBe("Mazdoor");
  });

  it("accepts only supported persisted locales", () => {
    expect(isLocale("english")).toBe(true);
    expect(isLocale("roman-urdu")).toBe(true);
    expect(isLocale("ur")).toBe(false);
    expect(isLocale("english ")).toBe(false);
  });
});
