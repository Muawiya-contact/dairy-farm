import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ range: vi.fn(), order: vi.fn(), eq: vi.fn(), select: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ from: mocks.from }) }));
import { getInventoryStocktakeItems } from "@/lib/farm-inventory";

beforeEach(() => {
  vi.resetAllMocks();
  const query = { select: mocks.select, eq: mocks.eq, order: mocks.order, range: mocks.range };
  mocks.from.mockReturnValue(query);
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.order.mockReturnValue(query);
});

it("loads active items past the default API limit in stable pages", async () => {
  const first = Array.from({ length: 500 }, (_, index) => ({ id: String(index) }));
  mocks.range.mockResolvedValueOnce({ data: first, error: null })
    .mockResolvedValueOnce({ data: [{ id: "500" }], error: null });
  expect(await getInventoryStocktakeItems()).toHaveLength(501);
  expect(mocks.range).toHaveBeenNthCalledWith(1, 0, 499);
  expect(mocks.range).toHaveBeenNthCalledWith(2, 500, 999);
  expect(mocks.eq).toHaveBeenCalledWith("active", true);
  expect(mocks.order).toHaveBeenCalledWith("id");
});

it("reports the catalog limit instead of silently omitting items", async () => {
  mocks.range.mockResolvedValue({ data: Array.from({ length: 500 }, (_, index) => ({ id: String(index) })), error: null });
  await expect(getInventoryStocktakeItems()).rejects.toThrow(/10,000/);
});

it("propagates a failed catalog page", async () => {
  mocks.range.mockResolvedValue({ data: null, error: new Error("Temporary error") });
  await expect(getInventoryStocktakeItems()).rejects.toThrow("Temporary error");
});
