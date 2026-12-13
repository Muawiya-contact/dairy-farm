import { describe, expect, it } from "vitest";
import { milkQualityDisplay, milkQualityWarnings, parseMilkQuality, parseMilkQualityValue } from "../src/lib/milk-quality";

describe("milk quality input", () => {
  it("accepts blank optional readings and Pakistani comma decimals", () => {
    expect(parseMilkQuality({ fat_percent: "4,25", snf_percent: "", lr: "28.5", temperature_c: "0" })).toEqual({
      fat_percent: 4.25, snf_percent: null, lr: 28.5, temperature_c: 0,
    });
  });

  it("enforces each field's storage range and precision", () => {
    expect(parseMilkQualityValue("fat_percent", "15")).toBe(15);
    expect(() => parseMilkQualityValue("fat_percent", "15.01")).toThrow(RangeError);
    expect(parseMilkQualityValue("snf_percent", "20")).toBe(20);
    expect(() => parseMilkQualityValue("snf_percent", "20.01")).toThrow(RangeError);
    expect(parseMilkQualityValue("lr", "50")).toBe(50);
    expect(() => parseMilkQualityValue("lr", "50.01")).toThrow(RangeError);
    expect(parseMilkQualityValue("temperature_c", "-5")).toBe(-5);
    expect(parseMilkQualityValue("temperature_c", "60")).toBe(60);
    expect(() => parseMilkQualityValue("temperature_c", "-5.1")).toThrow(RangeError);
    expect(() => parseMilkQualityValue("temperature_c", "60.1")).toThrow(RangeError);
  });

  it.each(["abc", "1e2", "+4", "4..5", "--1", "4.", "4.123", "-1", "0"]) ("rejects invalid Fat %s", (raw) => {
    expect(() => parseMilkQualityValue("fat_percent", raw)).toThrow(RangeError);
  });

  it.each([
    ["fat_percent", "0", "Fat 0 se zyada aur 15 tak likhein."],
    ["snf_percent", "0", "SNF 0 se zyada aur 20 tak likhein."],
    ["lr", "0", "LR 0 se zyada aur 50 tak likhein."],
    ["temperature_c", "-5.1", "Temperature -5 se 60 tak likhein."],
  ] as const)("explains the accepted bounds for %s", (field, raw, message) => {
    expect(() => parseMilkQualityValue(field, raw)).toThrow(message);
  });

  it.each(["-5", "60", "-5.1", "60.1", "1.11"]) ("applies temperature bounds and precision %s", (raw) => {
    const valid = raw === "-5" || raw === "60";
    if (valid) expect(parseMilkQualityValue("temperature_c", raw)).toBe(Number(raw));
    else expect(() => parseMilkQualityValue("temperature_c", raw)).toThrow(RangeError);
  });

  it("identifies readings that need a soft confirmation only", () => {
    expect(milkQualityWarnings({ fat_percent: 11, snf_percent: 8.5, lr: 28, temperature_c: 20 })).toEqual(["fat_percent"]);
  });

  it("warns below and above each soft range but accepts the inclusive boundaries", () => {
    expect(milkQualityWarnings({ fat_percent: 2.49, snf_percent: 6.99, lr: 21.99, temperature_c: -0.1 }))
      .toEqual(["fat_percent", "snf_percent", "lr", "temperature_c"]);
    expect(milkQualityWarnings({ fat_percent: 10.01, snf_percent: 10.01, lr: 36.01, temperature_c: 40.1 }))
      .toEqual(["fat_percent", "snf_percent", "lr", "temperature_c"]);
    expect(milkQualityWarnings({ fat_percent: 2.5, snf_percent: 7, lr: 22, temperature_c: 0 })).toEqual([]);
    expect(milkQualityWarnings({ fat_percent: 10, snf_percent: 10, lr: 36, temperature_c: 40 })).toEqual([]);
  });

  it("hides absent quality fields while a preview reads an older staging schema", () => {
    expect(milkQualityDisplay({ fat_percent: undefined, snf_percent: undefined, lr: undefined, temperature_c: undefined })).toEqual([]);
  });
});
