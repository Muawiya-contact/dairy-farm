import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { FarmAccessProvider, type FarmAccess } from "@/lib/farm-access";
import { renderWithQuery } from "./utils";

const mocks = vi.hoisted(() => ({
  getInventoryStock: vi.fn(), getInventoryItems: vi.fn(), loadInventorySetup: vi.fn(),
  getInventoryHistory: vi.fn(), getInventoryReportSummary: vi.fn(), getInventoryActivity: vi.fn(),
  getInventoryLotBalances: vi.fn(), getInventoryReportLots: vi.fn(),
}));

vi.mock("@/lib/farm-inventory", async (original) => ({
  ...(await original<typeof import("@/lib/farm-inventory")>()),
  getInventoryStock: mocks.getInventoryStock,
  getInventoryItems: mocks.getInventoryItems,
  loadInventorySetup: mocks.loadInventorySetup,
  getInventoryHistory: mocks.getInventoryHistory,
  getInventoryReportSummary: mocks.getInventoryReportSummary,
  getInventoryActivity: mocks.getInventoryActivity,
  getInventoryLotBalances: mocks.getInventoryLotBalances,
  getInventoryReportLots: mocks.getInventoryReportLots,
}));
vi.mock("@/lib/farm-data", async (original) => ({
  ...(await original<typeof import("@/lib/farm-data")>()), farmToday: () => "2026-11-20",
}));

import FarmInventory from "@/components/FarmInventory";

const assistant = (permissions: Record<string, boolean>): FarmAccess => ({
  role: "assistant", permissions, memberId: "worker-1", name: "Ali", photoPath: null, mustChangePin: false,
});
const item = {
  id: "feed-1", name: "QA feed", category_id: "feed", base_unit: "kg", item_type: "consumable",
  minimum_stock: 1, active: true, revision: 1,
};
const legacyLot = {
  lot_id: null, item_id: item.id, item_name: item.name, category_id: item.category_id,
  category_name: "Chara", base_unit: "kg", received_date: null, batch_code: null,
  expiry_date: null, is_legacy: true, received_quantity: 5, remaining_quantity: 5,
  usable_quantity: 5, expired_quantity: 0, minimum_stock: 1, alert_status: "purana",
};

beforeEach(() => {
  mocks.getInventoryStock.mockResolvedValue([{
    item_id: item.id, item_name: item.name, category_id: item.category_id, category_name: "Chara",
    base_unit: "kg", item_type: "consumable", current_stock: 5, usable_stock: 5, expired_stock: 0,
    minimum_stock: 1, low_stock: false, out_of_stock: false, usable_out_of_stock: false,
  }]);
  mocks.getInventoryItems.mockResolvedValue([item]);
  mocks.loadInventorySetup.mockResolvedValue({ categories: [], accounts: [], expenseCategories: [], staff: [] });
  mocks.getInventoryHistory.mockResolvedValue([]);
  mocks.getInventoryReportSummary.mockResolvedValue([]);
  mocks.getInventoryActivity.mockResolvedValue([]);
  mocks.getInventoryLotBalances.mockResolvedValue([legacyLot]);
  mocks.getInventoryReportLots.mockResolvedValue([]);
});

it("keeps inventory assistants read-only for owner-only operations", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={assistant({ "inventory.view": true })}><FarmInventory /></FarmAccessProvider>);

  expect(await screen.findByRole("heading", { name: "Inventory" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Naya Item" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Kharidari Darj Karein" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Asaan Entry" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Items" }));
  expect(screen.queryByRole("button", { name: "Qismein" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Overview" }));
  await user.click(await screen.findByRole("button", { name: "QA feed ke kaam" }));

  const menu = (await screen.findByRole("button", { name: "Batch dekhein" })).parentElement!;
  expect(within(menu).getByRole("button", { name: "Stock History" })).toBeInTheDocument();
  expect(within(menu).getByRole("button", { name: "Batch dekhein" })).toBeInTheDocument();
  expect(within(menu).queryByRole("button", { name: "QA feed badlein" })).not.toBeInTheDocument();
  expect(within(menu).queryByRole("button", { name: "Kharidari" })).not.toBeInTheDocument();
  expect(within(menu).queryByRole("button", { name: "Istemal" })).not.toBeInTheDocument();
  expect(within(menu).queryByRole("button", { name: "Stock durust karein" })).not.toBeInTheDocument();

  await user.click(within(menu).getByRole("button", { name: "Batch dekhein" }));
  const drawer = await screen.findByRole("dialog", { name: "QA feed" });
  expect(within(drawer).queryByRole("button", { name: "Batch dein" })).not.toBeInTheDocument();
});

it("shows only the permission-backed legacy batch relabel action to an inventory editor", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={assistant({ "inventory.view": true, "inventory.edit": true })}><FarmInventory /></FarmAccessProvider>);

  await user.click(await screen.findByRole("button", { name: "QA feed ke kaam" }));
  const menu = (await screen.findByRole("button", { name: "Batch dekhein" })).parentElement!;
  await user.click(within(menu).getByRole("button", { name: "Batch dekhein" }));
  const drawer = await screen.findByRole("dialog", { name: "QA feed" });
  expect(await within(drawer).findByRole("button", { name: "Batch dein" })).toBeInTheDocument();
  expect(within(drawer).queryByRole("button", { name: "Miyaad guzra zaya karein" })).not.toBeInTheDocument();

  await user.click(within(drawer).getByRole("button", { name: "Batch dein" }));
  expect(await screen.findByRole("dialog", { name: "Purana stock ko batch dein" })).toBeInTheDocument();
});
