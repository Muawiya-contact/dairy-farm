import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { formatDay, todayPK } from "@/lib/dates";
import { FarmAccessProvider, type FarmAccess } from "@/lib/farm-access";
import { renderWithQuery } from "./utils";

const mocks = vi.hoisted(() => ({
  addFound: vi.fn(), cancel: vi.fn(), create: vi.fn(), getItems: vi.fn(), getBalances: vi.fn(), getLines: vi.fn(), getPrintLines: vi.fn(), getAlerts: vi.fn(),
  getSummary: vi.fn(), getStocktakes: vi.fn(), loadSetup: vi.fn(), post: vi.fn(),
  recount: vi.fn(), saveLine: vi.fn(), saveReviewNote: vi.fn(), submit: vi.fn(),
  count: {} as Record<string, unknown>,
  line: {} as Record<string, unknown>,
}));

vi.mock("@/lib/farm-inventory", async (original) => ({
  ...(await original<typeof import("@/lib/farm-inventory")>()),
  addFoundInventoryCountLine: mocks.addFound,
  cancelInventoryStocktake: mocks.cancel,
  createInventoryStocktake: mocks.create,
  getInventoryStocktakeItems: mocks.getItems,
  getInventoryAlerts: mocks.getAlerts,
  getInventoryLotBalances: mocks.getBalances,
  getInventoryStocktakeLines: mocks.getLines,
  getInventoryStocktakePrintLines: mocks.getPrintLines,
  getInventoryStocktakeSummary: mocks.getSummary,
  getInventoryStocktakes: mocks.getStocktakes,
  loadInventorySetup: mocks.loadSetup,
  postInventoryStocktake: mocks.post,
  recountInventoryCountLine: mocks.recount,
  saveInventoryCountReviewNote: mocks.saveReviewNote,
  saveInventoryStocktakeLine: mocks.saveLine,
  submitInventoryStocktake: mocks.submit,
}));
vi.mock("@/lib/farm-data", async (original) => ({
  ...(await original<typeof import("@/lib/farm-data")>()),
  farmToday: () => todayPK(),
  shortDate: (date: string) => date,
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
const owner: FarmAccess = {
  role: "admin", permissions: { all: true },
  memberId: null, name: "Owner", photoPath: null, mustChangePin: false,
};

function setCount(status: string, blind = true) {
  mocks.count = {
    id: "count-1", count_no: 4, count_date: "2026-12-17", scope: "all", scope_category_id: null,
    blind, status, note: null, started_at: "2026-12-17T08:00:00Z", submitted_at: status === "review" ? "2026-12-17T09:00:00Z" : null,
    posted_at: null, line_count: 1, counted_count: status === "review" ? 1 : 0,
    variance_count: status === "review" ? 1 : null, stale_count: 0, adjustment_count: 0, wastage_count: 0,
    counters: [{ staff_id: "worker-1", name: "Ali", worker_no: "W-0007" }], matched_count: 1,
  };
}
function setLine(options: { expected?: number | null; counted?: number | null; note?: string | null; version?: number } = {}) {
  mocks.line = {
    line_id: "line-1", item_id: "item-1", item_name: "Wanda", category_id: "cat-1", category_name: "Feed",
    lot_id: null, batch_code: null, expiry_date: null, is_legacy: false, is_found: false,
    found_batch_code: null, found_expiry_date: null, base_unit: "kg",
    expected_qty: options.expected === undefined ? null : options.expected,
    counted_qty: options.counted === undefined ? null : options.counted,
    variance: options.expected !== null && options.expected !== undefined && options.counted !== null && options.counted !== undefined
      ? options.counted - options.expected : null,
    note: options.note ?? null, mark_wastage: false, version: options.version ?? 1,
    counted_by: null, counted_at: null, is_stale: false, matched_count: 1, total_count: 1, counted_count: options.counted === null || options.counted === undefined ? 0 : 1, stale_count: 0,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  setCount("counting", true);
  setLine();
  mocks.getStocktakes.mockImplementation(async () => [mocks.count]);
  mocks.getSummary.mockImplementation(async () => mocks.count);
  mocks.getLines.mockImplementation(async () => [mocks.line]);
  mocks.getPrintLines.mockImplementation(async () => [mocks.line]);
  mocks.getItems.mockResolvedValue([{ id: "item-1", name: "Wanda", category_id: "cat-1", base_unit: "kg", active: true }]);
  mocks.getAlerts.mockResolvedValue([]);
  mocks.getBalances.mockResolvedValue([{ item_id: "item-1", remaining_quantity: 2 }]);
  mocks.loadSetup.mockResolvedValue({ categories: [{ id: "cat-1", name: "Feed", active: true }], staff: [{ id: "worker-1", name: "Ali", active: true, worker_no: "W-0007" }], accounts: [], expenseCategories: [] });
  mocks.saveLine.mockResolvedValue(2);
  mocks.saveReviewNote.mockImplementation(async (_lineId: string, version: number, note: string) => {
    mocks.line = { ...mocks.line, note, version: version + 1 };
    return version + 1;
  });
  mocks.submit.mockResolvedValue(true);
  mocks.post.mockResolvedValue({ money_effect: false, adjustment_count: 1 });
  mocks.cancel.mockResolvedValue(true);
  mocks.recount.mockResolvedValue(2);
  mocks.addFound.mockResolvedValue("found-line");
  mocks.create.mockResolvedValue("count-2");
  vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
});

it("saves a blind count without exposing expected stock or variance to the assigned counter", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={editor}><InventoryStocktake /></FarmAccessProvider>);
  expect(await screen.findByText("Andhi ginti (chhupayein)", { exact: false })).toBeInTheDocument();
  expect(screen.queryByText("System miqdar")).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Farq wale/ })).not.toBeInTheDocument();

  const input = await screen.findByRole("spinbutton", { name: /Wanda.*asal ginti/ });
  await user.type(input, "3");
  await user.click(screen.getByRole("button", { name: "Is safhe ko save karein" }));
  await waitFor(() => expect(mocks.saveLine).toHaveBeenCalledWith({
    lineId: "line-1", expectedVersion: 1, quantity: 3, unit: "kg", note: "", markWastage: false,
  }));
});

it("allows an owner to add a required variance reason and post the review once", async () => {
  setCount("review", false);
  setLine({ expected: 5, counted: 4 });
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  const note = await screen.findByRole("textbox", { name: "Wanda ka note ya wajah" });
  await user.type(note, "Shelf count is one kg short");
  await user.click(screen.getByRole("button", { name: "Wajah save" }));
  await waitFor(() => expect(mocks.saveReviewNote).toHaveBeenCalledWith("line-1", 1, "Shelf count is one kg short"));
  await user.click(screen.getByRole("button", { name: /Post karein/ }));
  await user.type(screen.getByRole("textbox", { name: /Malik ki tasdeeq/ }), "December count checked by owner");
  await user.click(screen.getByRole("button", { name: "Post karein" }));
  await waitFor(() => expect(mocks.post).toHaveBeenCalledWith("count-1", expect.any(String), "December count checked by owner"));
});

it("allows the owner post reason to explain a variance without a line note", async () => {
  setCount("review", false);
  setLine({ expected: 5, counted: 4 });
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  await user.click(await screen.findByRole("button", { name: /Post karein/ }));
  await user.type(screen.getByRole("textbox", { name: /Malik ki tasdeeq/ }), "Owner confirmed the shelf count");
  await user.click(screen.getByRole("button", { name: "Post karein" }));
  await waitFor(() => expect(mocks.post).toHaveBeenCalledWith("count-1", expect.any(String), "Owner confirmed the shelf count"));
});

it("refreshes the shared alerts and announces a new low-stock risk after posting", async () => {
  setCount("review", false);
  setLine({ expected: 5, counted: 1 });
  const user = userEvent.setup();
  const listener = vi.fn();
  window.addEventListener("dairy:inventory-stock-changed", listener);
  const { client } = renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  client.setQueryData(["inventory-alerts"], []);
  mocks.getAlerts.mockResolvedValue([{ alert_id: "stock:item-1:1", item_id: "item-1", alert_kind: "low_stock", usable_stock: 1, expired_lots: 0 }]);
  try {
    await user.click(await screen.findByRole("button", { name: /Post karein/ }));
    await user.type(screen.getByRole("textbox", { name: /Malik ki tasdeeq/ }), "Shelf count confirmed");
    await user.click(screen.getByRole("button", { name: "Post karein" }));
    await waitFor(() => expect(listener).toHaveBeenCalled());
    expect(listener.mock.calls[0][0].detail).toEqual({ itemIds: ["item-1"] });
    expect(client.getQueryData(["inventory-alerts"])).toHaveLength(1);
  } finally { window.removeEventListener("dairy:inventory-stock-changed", listener); }
});

it("shows count history to a read-only worker without count or post actions", async () => {
  renderWithQuery(<FarmAccessProvider access={viewer}><InventoryStocktake /></FarmAccessProvider>);
  expect(await screen.findByText("Andhi ginti (chhupayein)", { exact: false })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Nayi ginti shuru karein/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Jaanch ke liye bhejein/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Post karein/ })).not.toBeInTheDocument();
});

it("opens a count report directly when it is outside the current history page", async () => {
  setCount("posted", false);
  mocks.getStocktakes.mockResolvedValueOnce([]);
  mocks.getSummary.mockResolvedValueOnce({ ...mocks.count, id: "older-count", count_no: 2 });
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake initialCountId="older-count" /></FarmAccessProvider>);
  await waitFor(() => expect(mocks.getSummary).toHaveBeenCalledWith("older-count"));
  expect(await screen.findByText(/SC-0002/)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Stock ginti report" })).toBeInTheDocument();
  expect(screen.queryByText("Abhi koi stock ginti nahi.")).not.toBeInTheDocument();
});

it("converts an entered gram count for the base-unit variance and saves the selected unit", async () => {
  setCount("counting", false);
  setLine({ expected: 0.5 });
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  const quantity = await screen.findByRole("spinbutton", { name: /Wanda.*asal ginti/ });
  const unit = screen.getByRole("combobox", { name: "Wanda ginti ki unit" });
  fireEvent.change(quantity, { target: { value: "500" } });
  fireEvent.change(unit, { target: { value: "g" } });
  expect(screen.getByText("0 kg")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Is safhe ko save karein" }));
  await waitFor(() => expect(mocks.saveLine).toHaveBeenCalledWith({
    lineId: "line-1", expectedVersion: 1, quantity: 500, unit: "g", note: "", markWastage: false,
  }));
});

it("rejects a negative count in the UI without sending it to the database", async () => {
  setCount("counting", false);
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  const quantity = await screen.findByRole("spinbutton", { name: /Wanda.*asal ginti/ });
  fireEvent.change(quantity, { target: { value: "-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Is safhe ko save karein" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/zero ya us se zyada/);
  expect(mocks.saveLine).not.toHaveBeenCalled();
});

it.each(["1.000001", "0.000123", "0", "99999999.999999"])("accepts the valid quantity %s", async (value) => {
  setCount("counting", false);
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  const quantity = await screen.findByRole("spinbutton", { name: /Wanda.*asal ginti/ });
  fireEvent.change(quantity, { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Is safhe ko save karein" }));
  await waitFor(() => expect(mocks.saveLine).toHaveBeenCalledWith(expect.objectContaining({ quantity: Number(value) })));
});

it.each(["1.0000001", "100000000", "1e3"])("rejects an unsupported quantity %s", async (value) => {
  setCount("counting", false);
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  const quantity = await screen.findByRole("spinbutton", { name: /Wanda.*asal ginti/ });
  fireEvent.change(quantity, { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Is safhe ko save karein" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/6 decimal places/);
  expect(mocks.saveLine).not.toHaveBeenCalled();
});

it("rejects a quantity that rounds to zero in the base unit", async () => {
  setCount("counting", false);
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  fireEvent.change(await screen.findByRole("spinbutton", { name: /Wanda.*asal ginti/ }), { target: { value: "0.000001" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Wanda ginti ki unit" }), { target: { value: "g" } });
  fireEvent.click(screen.getByRole("button", { name: "Is safhe ko save karein" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/bohat kam/);
  expect(mocks.saveLine).not.toHaveBeenCalled();
});

it("keeps edits on the page until they are saved or discarded", async () => {
  setCount("counting", false);
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  fireEvent.change(await screen.findByRole("spinbutton", { name: /Wanda.*asal ginti/ }), { target: { value: "4" } });
  expect(screen.getByRole("searchbox", { name: "Item ya batch dhoondein" })).toBeDisabled();
  expect(screen.getByRole("combobox", { name: "Ginti filter" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Tabdeeliyan hataein" }));
  expect(screen.getByRole("searchbox", { name: "Item ya batch dhoondein" })).toBeEnabled();
  expect(mocks.saveLine).not.toHaveBeenCalled();
});

it("warns before leaving the app with unsaved count edits", async () => {
  setCount("counting", false);
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  fireEvent.change(await screen.findByRole("spinbutton", { name: /Wanda.*asal ginti/ }), { target: { value: "4" } });
  const link = document.createElement("a");
  link.href = "/reports/";
  document.body.appendChild(link);
  vi.stubGlobal("confirm", vi.fn().mockReturnValue(false));
  expect(fireEvent.click(link)).toBe(false);
  expect(window.confirm).toHaveBeenCalled();
  link.remove();
});

it("closes the start drawer with Escape and restores focus", async () => {
  mocks.getStocktakes.mockResolvedValueOnce([]);
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  const start = await screen.findByRole("button", { name: /Nayi ginti shuru karein/ });
  await user.click(start);
  expect(screen.getByRole("dialog", { name: "Stock ginti shuru karein" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(start).toHaveFocus();
});

it("shows an inline error for a found batch with a past expiry", async () => {
  setCount("counting", false);
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  await user.click(await screen.findByRole("button", { name: /Mila hua batch/ }));
  await user.selectOptions(screen.getByLabelText("Item", { exact: true }), "item-1");
  await user.type(screen.getByLabelText("Batch code"), "B-12");
  fireEvent.change(screen.getByLabelText("Expiry (optional)"), { target: { value: "2026-12-16" } });
  await user.click(screen.getByRole("button", { name: "Batch add karein" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/pehle nahi/);
  expect(mocks.addFound).not.toHaveBeenCalled();
});

it("previews the number of stock lines before starting a count", async () => {
  mocks.getStocktakes.mockResolvedValueOnce([]);
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  await user.click(await screen.findByRole("button", { name: /Nayi ginti shuru karein/ }));
  expect(await screen.findByText(/taqriban 1 alag batch\/stock lines, 1 items/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Ginti shuru karein" }));
  await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ scope: "all", countDate: todayPK() })));
});

it("suggests the last day of the current farm month for the next count", async () => {
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  const [year, month] = todayPK().split("-").map(Number);
  const expectedMonthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const expectedLabel = formatDay(expectedMonthEnd).replace(/ \d{4}$/, "");
  expect(await screen.findByText(expectedLabel)).toBeInTheDocument();
});

it("reuses a start request id for identical retries and rotates it when the draft changes", async () => {
  mocks.getStocktakes.mockResolvedValueOnce([]);
  mocks.create.mockRejectedValueOnce(new Error("Temporary network error"));
  mocks.create.mockRejectedValueOnce(new Error("Temporary network error"));
  const user = userEvent.setup();
  renderWithQuery(<FarmAccessProvider access={owner}><InventoryStocktake /></FarmAccessProvider>);
  await user.click(await screen.findByRole("button", { name: /Nayi ginti shuru karein/ }));
  const start = await screen.findByRole("button", { name: "Ginti shuru karein" });
  await user.click(start);
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(start).not.toBeDisabled());
  await user.click(start);
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(start).not.toBeDisabled());
  await user.type(screen.getByLabelText("Note (ikhtiyari)"), "Count after delivery");
  await user.click(start);
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(3));

  const requestIds = mocks.create.mock.calls.map(([input]) => (input as { requestId: string }).requestId);
  expect(requestIds[1]).toBe(requestIds[0]);
  expect(requestIds[2]).not.toBe(requestIds[1]);
});
