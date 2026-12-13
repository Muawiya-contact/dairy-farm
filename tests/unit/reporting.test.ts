import { expect, test, vi } from "vitest";

const supabase = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../src/lib/supabase", () => ({ getSupabase: () => ({ rpc: supabase.rpc }) }));

import { isReportDateRange, loadMilkQualityReportDaily } from "../../src/lib/reporting";

test("report date ranges require a real ordered period through the farm day", () => {
  expect(isReportDateRange("2026-01-01", "2026-11-14", "2026-11-14")).toBe(true);
  expect(isReportDateRange("2026-11-15", "2026-11-15", "2026-11-14")).toBe(false);
  expect(isReportDateRange("2026-11-14", "2026-11-13", "2026-11-14")).toBe(false);
  expect(isReportDateRange("14/11/2026", "2026-11-14", "2026-11-14")).toBe(false);
  expect(isReportDateRange("2026-02-30", "2026-03-01", "2026-11-14")).toBe(false);
  expect(isReportDateRange("2010-01-01", "2026-11-14", "2026-11-14")).toBe(false);
});

test("daily milk-quality report pages past the PostgREST row limit", async () => {
  const ranges: Array<[number, number]> = [];
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    report_date: "2025-01-01", shift_count: "3", fat_coverage: "2", fat_percent: "4.25",
    snf_coverage: "2", snf_percent: "8.50", lr_coverage: "2", lr: "28.00",
    temperature_coverage: "1", temperature_avg_c: "4.0", temperature_min_c: "4.0", temperature_max_c: "4.0",
    marker: index,
  }));
  supabase.rpc.mockImplementation((_name: string, _args: unknown) => ({
    abortSignal: () => ({
      range: async (from: number, to: number) => {
        ranges.push([from, to]);
        return { data: rows.slice(from, to + 1), error: null };
      },
    }),
  }));

  const result = await loadMilkQualityReportDaily("2024-01-01", "2026-10-16");

  expect(supabase.rpc).toHaveBeenCalledTimes(2);
  expect(ranges).toEqual([[0, 999], [1000, 1999]]);
  expect(supabase.rpc).toHaveBeenNthCalledWith(1, "milk_quality_daily", { p_from: "2024-01-01", p_to: "2026-10-16" });
  expect(result).toHaveLength(1001);
  expect(result[1000]).toMatchObject({ shift_count: 3, fat_percent: 4.25, temperature_avg_c: 4 });
});
