import { beforeEach, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FarmAccessProvider, type FarmAccess } from "@/lib/farm-access";
import { renderWithQuery } from "./utils";

const mocks = vi.hoisted(() => ({
  cancel: vi.fn(), create: vi.fn(), finalize: vi.fn(), getLines: vi.fn(), getPrintLines: vi.fn(),
  getStocktakes: vi.fn(), saveCounts: vi.fn(),
}));

vi.mock("@/lib/farm-inventory", async (original) => ({
  ...(await original<typeof import("@/lib/farm-inventory")>()),
  cancelInventoryStocktake: mocks.cancel,
  createInventoryStocktake: mocks.create,
  finalizeInventoryStocktake: mocks.finalize,
  getInventoryStocktakeLines: mocks.getLines,
  getInventoryStocktakePrintLines: mocks.getPrintLines,
  getInventoryStocktakes: mocks.getStocktakes,
  saveInventoryStocktakeCounts: mocks.saveCounts,
}));
vi.mock("@/lib/farm-data", async (original) => ({
  ...(await original<typeof import("@/lib/farm-data")>()),
  farmToday: () => "2026-12-17",
}));

import InventoryStocktake from "@/components/InventoryStocktake";

const editor: FarmAccess = {
  role: "assistant", permissions: { "inventory.view": true, "inventory.edit": true },
  memberId: "worker-1", name: "Ali", photoPath: null, mustChangePin: false,
};
const viewer: FarmAccess = {
  role: "assistant", permissions: { "inventory.view": true },
  memberId: "worker-1", name: "Ali", photoPath: null, mustChangePin: false,
};

const stocktake = {
  id: "take-1", snapshot_date: "2026-12-17", status: "draft", started_at: "2026-12-17T08:00:00Z",
  finalized_at: null, item_count: 51, counted_count: 49, variance_count: 0, adjustment_count: 0, matched_count: 1,
};
let lines: ReturnType<typeof makeLines>;
function makeLines() {
  return Array.from({ length: 51 }, (_, index) => ({
    line_id: `line-${index + 1}`, item_id: `item-${index + 1}`, item_name: `Item ${String(index + 1).padStart(3, "0")}`,
    base_unit: "kg", expected_quantity: 1, counted_quantity: index < 49 ? 1 : null,
    variance: index < 49 ? 0 : null, reason: null, movement_id: null,
    matched_count: 51, total_count: 51, counted_count: 49,
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  lines = makeLines();
  mocks.getStocktakes.mockResolvedValue([stocktake]);
  mocks.getLines.mockImplementation(async (_id: string, _search: string, limit: number, offset: number) => lines.slice(offset, offset + limit));
  mocks.saveCounts.mockResolvedValue(1);
  mocks.finalize.mockResolvedValue({ stocktake_id: stocktake.id, adjustment_count: 0, money_effect: false });
  mocks.cancel.mockResolvedValue(true);
  mocks.create.mockResolvedValue("take-2");
  vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
});

it("preserves unsaved counts across pages and saves them before finalizing", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={editor}><InventoryStocktake /></FarmAccessProvider>);

  const item50 = await screen.findByRole("spinbutton", { name: "Item 050 ki asal ginti" });
  await user.clear(item50);
  await user.type(item50, "1");
  await user.click(screen.getByRole("button", { name: "Agla" }));

  const item51 = await screen.findByRole("spinbutton", { name: "Item 051 ki asal ginti" });
  await user.clear(item51);
  await user.type(item51, "1");
  expect(screen.getByText("51 / 51")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Ginti finalize karein" }));
  await waitFor(() => expect(mocks.saveCounts).toHaveBeenCalledOnce());
  expect(mocks.saveCounts).toHaveBeenCalledWith("take-1", [
    { line_id: "line-50", counted_quantity: 1, reason: "" },
    { line_id: "line-51", counted_quantity: 1, reason: "" },
  ]);
  expect(mocks.finalize).toHaveBeenCalledWith("take-1", expect.any(String));
});

it("shows saved stocktake history but hides write actions without inventory edit permission", async () => {
  renderWithQuery(<FarmAccessProvider access={viewer}><InventoryStocktake /></FarmAccessProvider>);
  expect(await screen.findByText(/owner ki ijazat chahiye/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Aaj ki ginti shuru karein/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Ginti finalize karein" })).not.toBeInTheDocument();
});
