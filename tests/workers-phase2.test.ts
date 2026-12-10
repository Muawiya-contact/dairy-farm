import { describe, expect, it } from "vitest";

function validateWorkerMoney(value: string, remaining: number): string[] {
  const issues: string[] = [];
  if (!/^\d+$/.test(value) || Number(value) <= 0) issues.push("amount");
  if (Number(value) > remaining) issues.push("remaining");
  return issues;
}

describe("worker profile payment input", () => {
  it("accepts only positive whole rupees within the available amount", () => {
    expect(validateWorkerMoney("500", 1000)).toEqual([]);
    expect(validateWorkerMoney("", 1000)).toContain("amount");
    expect(validateWorkerMoney("-1", 1000)).toContain("amount");
    expect(validateWorkerMoney("12.50", 1000)).toContain("amount");
    expect(validateWorkerMoney("1200", 1000)).toContain("remaining");
  });
});
