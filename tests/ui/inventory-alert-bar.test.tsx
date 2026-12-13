import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery } from "./utils";

const mocks = vi.hoisted(() => ({ getInventoryAlerts: vi.fn(), markInventoryAlertsSeen: vi.fn() }));
vi.mock("@/lib/farm-inventory", async (original) => ({
  ...(await original<typeof import("@/lib/farm-inventory")>()),
  getInventoryAlerts: mocks.getInventoryAlerts,
  markInventoryAlertsSeen: mocks.markInventoryAlertsSeen,
}));

import InventoryAlertBar from "@/components/InventoryAlertBar";
import type { InventoryAlert } from "@/lib/farm-inventory";

const lowStockAlert: InventoryAlert = {
  alert_id: "stock:low:item-1:1", item_id: "item-1", item_name: "Wanda", base_unit: "kg",
  alert_kind: "low_stock", severity: "warning", current_stock: 2, usable_stock: 2, expired_stock: 0,
  minimum_stock: 5, nearest_expiry: null, nearest_expiry_lot: null, nearest_state: null,
  expiring_quantity: 0, expired_lots: 0, expiring_lots: 0, is_read: false, started_at: "2026-12-13T00:00:00Z",
};

beforeEach(() => {
  window.localStorage.clear();
  mocks.getInventoryAlerts.mockReset().mockResolvedValue([lowStockAlert]);
  mocks.markInventoryAlertsSeen.mockReset().mockResolvedValue(1);
});

it("shows an unread stock warning and keeps it dismissed after a reload", async () => {
  const user = userEvent.setup();
  const first = renderWithQuery(<InventoryAlertBar />);
  expect(await screen.findByText("Wanda kam stock par aa gaya")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Stock alert band karein" }));
  await waitFor(() => expect(mocks.markInventoryAlertsSeen).toHaveBeenCalledWith([lowStockAlert.alert_id]));
  expect(screen.queryByText("Wanda kam stock par aa gaya")).not.toBeInTheDocument();
  const fetchesBeforeReload = mocks.getInventoryAlerts.mock.calls.length;
  first.unmount();

  renderWithQuery(<InventoryAlertBar />);
  await waitFor(() => expect(mocks.getInventoryAlerts.mock.calls.length).toBeGreaterThan(fetchesBeforeReload));
  expect(screen.queryByText("Wanda kam stock par aa gaya")).not.toBeInTheDocument();
});
