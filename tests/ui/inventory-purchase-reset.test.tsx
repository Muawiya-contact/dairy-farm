import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { addDays } from "@/lib/dates";
import { farmToday } from "@/lib/farm-data";
import { renderWithQuery } from "./utils";

const mocks = vi.hoisted(() => ({
  getInventoryStock: vi.fn(), getInventoryItems: vi.fn(), loadInventorySetup: vi.fn(),
  getInventoryHistory: vi.fn(), getInventoryReportSummary: vi.fn(), getInventoryActivity: vi.fn(),
  getInventoryLotBalances: vi.fn(), recordInventoryPurchase: vi.fn(),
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
  recordInventoryPurchase: mocks.recordInventoryPurchase,
}));
import FarmInventory from "@/components/FarmInventory";

beforeEach(() => {
  mocks.getInventoryStock.mockResolvedValue([]);
  mocks.getInventoryItems.mockResolvedValue([{
    id: "feed-1", name: "QA feed", category_id: "feed", base_unit: "kg", item_type: "consumable",
    minimum_stock: 0, active: true, revision: 1,
  }]);
  mocks.loadInventorySetup.mockResolvedValue({
    categories: [{ id: "feed", name: "Animal feed & fodder", active: true, sort_order: 1, revision: 1 }],
    accounts: [{ id: "cash", name: "Farm galla", kind: "cash", active: true, is_farm_cash: true, opening_date: "2025-01-01" }],
    expenseCategories: [{ id: "farm-cost", name: "Farm ka kharcha", active: true, is_farm_cost: true, is_salary: false }],
    staff: [],
  });
  mocks.getInventoryHistory.mockResolvedValue([]);
  mocks.getInventoryReportSummary.mockResolvedValue([]);
  mocks.getInventoryActivity.mockResolvedValue([]);
  mocks.getInventoryLotBalances.mockResolvedValue([]);
  mocks.recordInventoryPurchase.mockResolvedValue(undefined);
});

it("resets the expiry-date minimum after saving a backdated purchase", async () => {
  const user = userEvent.setup();
  const today = farmToday();
  const purchaseDate = addDays(today, -1);
  renderWithQuery(<FarmInventory />);

  const form = await screen.findByRole("form", { name: "Kharidari ki entry" }) as HTMLFormElement;
  await user.selectOptions(form.querySelector('select[name="item"]')!, "feed-1");
  await user.selectOptions(form.querySelector('select[name="account"]')!, "cash");
  await user.selectOptions(form.querySelector('select[name="expense_category"]')!, "farm-cost");
  fireEvent.change(form.querySelector('input[name="date"]')!, { target: { value: purchaseDate } });

  const details = form.querySelector("details")!;
  await user.click(details.querySelector("summary")!);
  const expiry = form.querySelector<HTMLInputElement>('input[name="expiry"]')!;
  expect(expiry).toHaveAttribute("min", purchaseDate);
  fireEvent.change(expiry, { target: { value: today } });
  await user.type(form.querySelector('input[name="quantity"]')!, "2");
  await user.type(form.querySelector('input[name="rate"]')!, "10");

  const save = screen.getByRole("button", { name: "Khareed mehfooz karein" });
  expect(save).toBeEnabled();
  form.noValidate = true;
  await user.click(save);

  await waitFor(() => expect(mocks.recordInventoryPurchase).toHaveBeenCalledWith(expect.objectContaining({ date: purchaseDate, expiry: today })));
  expect(await screen.findByText("Khareed stock aur Kharcha mein darj hui; chune hue Galla account se raqam kati.", { exact: true })).toBeInTheDocument();
  expect(form.querySelector<HTMLInputElement>('input[name="date"]')).toHaveValue(today);
  expect(expiry).toHaveAttribute("min", today);
});
