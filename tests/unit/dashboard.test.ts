import { describe, expect, it } from "vitest";
import { buildDashboardTrend, dashboardMessage, niceTicks, salesWarning, titleCaseName } from "@/lib/dashboard";

describe("dashboard helpers", () => {
  it("formats the owner display name without altering stored data", () => {
    expect(titleCaseName("AHMAD Hassan")).toBe("Ahmad Hassan");
  });

  it("builds the concise milk and overdue message for each shift state", () => {
    expect(dashboardMessage({ expected: ["morning", "noon", "evening"], completed: ["morning", "noon", "evening"], overdueCount: 0 })).toBe("Aaj ka sara doodh darj ho gaya");
    expect(dashboardMessage({ expected: ["morning", "noon", "evening"], completed: ["morning"], overdueCount: 3 })).toContain("Dopehr aur shaam ka doodh baqi hai · 3 janwaron ke kaam late hain");
    expect(dashboardMessage({ expected: ["morning", "evening"], completed: ["morning"], overdueCount: 0 })).toContain("shaam ka doodh baqi hai");
    expect(dashboardMessage({ expected: ["morning", "evening"], completed: [], overdueCount: 0 })).toBe("Aaj abhi doodh ki koi entry nahi");
    expect(dashboardMessage({ expected: ["morning"], completed: ["morning"], overdueCount: 123456789 }).length).toBeLessThanOrEqual(100);
  });

  it("marks missing and unfinished dates without pretending they are zero", () => {
    const points = buildDashboardTrend([{ report_date: "2026-12-05", opening_litres: 0, produced_litres: 10, cash_litres: 2, khata_litres: 3 }, { report_date: "2026-12-06", opening_litres: 0, produced_litres: 0, cash_litres: 0, khata_litres: 0 }], new Set(["2026-12-05"]), "2026-12-06");
    expect(points.map((point) => point.status)).toEqual(["entry", "aaj"]);
    expect(niceTicks(1156)).toEqual([0, 500, 1000, 1500]);
    expect(salesWarning([{ ...points[0], sales_litres: 20 }])).toContain("sales 20 L");
    expect(salesWarning(points)).toBeNull();
  });
});
