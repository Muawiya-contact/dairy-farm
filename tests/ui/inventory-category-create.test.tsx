import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery } from "./utils";

const mocks = vi.hoisted(() => ({
  getInventoryStock: vi.fn(), getInventoryItems: vi.fn(), loadInventorySetup: vi.fn(),
  getInventoryReportSummary: vi.fn(), getInventoryActivity: vi.fn(), createInventoryCategory: vi.fn(),
}));
vi.mock("@/lib/farm-inventory", async (original) => ({
  ...(await original<typeof import("@/lib/farm-inventory")>()),
  getInventoryStock: mocks.getInventoryStock,
  getInventoryItems: mocks.getInventoryItems,
  loadInventorySetup: mocks.loadInventorySetup,
  getInventoryReportSummary: mocks.getInventoryReportSummary,
  getInventoryActivity: mocks.getInventoryActivity,
  createInventoryCategory: mocks.createInventoryCategory,
}));
vi.mock("@/lib/farm-data", async (original) => ({
  ...(await original<typeof import("@/lib/farm-data")>()), farmToday: () => "2026-11-20",
}));

import FarmInventory from "@/components/FarmInventory";

const feedCategory = {
  id: "feed", name: "Animal feed & fodder", active: true, sort_order: 1, revision: 1,
  description: null, create_request_id: null, create_request_payload: null, created_by: null,
  updated_by: null, created_at: "", updated_at: "",
};

beforeEach(() => {
  mocks.getInventoryStock.mockResolvedValue([]);
  mocks.getInventoryItems.mockResolvedValue([]);
  mocks.loadInventorySetup.mockResolvedValue({ categories: [feedCategory], accounts: [], expenseCategories: [], staff: [] });
  mocks.getInventoryReportSummary.mockResolvedValue([]);
  mocks.getInventoryActivity.mockResolvedValue([]);
  mocks.createInventoryCategory.mockResolvedValue(undefined);
});

async function openCategoryForm(user: ReturnType<typeof userEvent.setup>) {
  renderWithQuery(<FarmInventory />);
  await user.click(await screen.findByRole("button", { name: "Items" }));
  await user.click(screen.getByRole("button", { name: "Qismein" }));
  return screen.getByRole("button", { name: "Qism add karein" }).closest("form")!;
}

it("rejects a custom name that duplicates a built-in category's displayed Roman Urdu label", async () => {
  const user = userEvent.setup();
  const form = await openCategoryForm(user);
  await user.type(within(form).getByRole("textbox", { name: "Naam" }), "janwaron KA chara");
  await user.click(within(form).getByRole("button", { name: "Qism add karein" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Yeh qism pehle se mojood hai.");
  expect(mocks.createInventoryCategory).not.toHaveBeenCalled();
});

it("allows a distinct category name through to the save operation", async () => {
  const user = userEvent.setup();
  const form = await openCategoryForm(user);
  await user.type(within(form).getByRole("textbox", { name: "Naam" }), "QA unique feed category");
  await user.click(within(form).getByRole("button", { name: "Qism add karein" }));

  await waitFor(() => expect(mocks.createInventoryCategory).toHaveBeenCalledWith(expect.any(String), "QA unique feed category", ""));
});
