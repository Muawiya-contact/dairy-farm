import { describe, expect, it } from "vitest";
import { milkQualityDisplay, milkQualityWarnings, parseMilkQuality, parseMilkQualityValue } from "../src/lib/milk-quality";

describe("milk quality input", () => {
  it("accepts blank optional readings and Pakistani comma decimals", () => {
    expect(parseMilkQuality({ fat_percent: "4,25", snf_percent: "", lr: "28.5", temperature_c: "0" })).toEqual({
      fat_percent: 4.25, snf_percent: null, lr: 28.5, temperature_c: 0,
    });
  });

  it.each(["1e2", "+4", "4.123", "text", "-1", "0"]) ("rejects invalid Fat %s", (raw) => {
    expect(() => parseMilkQualityValue("fat_percent", raw)).toThrow(RangeError);
  });

  it.each(["-5", "60", "-5.1", "60.1", "1.11"]) ("applies temperature bounds and precision %s", (raw) => {
    const valid = raw === "-5" || raw === "60";
    if (valid) expect(parseMilkQualityValue("temperature_c", raw)).toBe(Number(raw));
    else expect(() => parseMilkQualityValue("temperature_c", raw)).toThrow(RangeError);
  });

  it("identifies readings that need a soft confirmation only", () => {
    expect(milkQualityWarnings({ fat_percent: 11, snf_percent: 8.5, lr: 28, temperature_c: 20 })).toEqual(["fat_percent"]);
  });

  it("hides absent quality fields while a preview reads an older staging schema", () => {
    expect(milkQualityDisplay({ fat_percent: undefined, snf_percent: undefined, lr: undefined, temperature_c: undefined })).toEqual([]);
  });
});
