import { describe, expect, it } from "vitest";
import { calculatedPaisa, decimalUnits, formatPaisa, saleNumber } from "../src/lib/milk-cash-sales";

describe("direct cash sale amounts", () => {
  it("calculates fractional litres using hundredths and paisa", () => {
    expect(calculatedPaisa(550, 20000)).toBe(110000);
    expect(calculatedPaisa(33, 19999)).toBe(6600);
    expect(formatPaisa(110000)).toBe("1,100.00");
  });
  it("rejects invalid decimal values", () => {
    for (const value of ["", "-1", "1e3", "1.001", "abc"]) expect(decimalUnits(value)).toBeNull();
    expect(decimalUnits("1,050.25")).toBe(105025);
  });
  it("labels old and new sales", () => {
    expect(saleNumber(43)).toBe("CS-0043");
    expect(saleNumber(null)).toBe("Purana");
  });
});
