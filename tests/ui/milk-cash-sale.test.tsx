import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery } from "./utils";
import CashSaleForm from "@/components/milk/CashSaleForm";
import CashSaleShiftList from "@/components/milk/CashSaleShiftList";
import { friendlyError } from "@/lib/errors";
import type { Account } from "@/lib/farm-data";

const api = vi.hoisted(() => ({ recordCashSale: vi.fn(), cashSalesPage: vi.fn(), voidCashSale: vi.fn() }));
vi.mock("@/lib/milk-cash-sales", async (original) => ({ ...(await original<typeof import("@/lib/milk-cash-sales")>()), ...api }));

const accounts: Account[] = [
  { id: "galla", name: "Farm galla", kind: "cash", is_farm_cash: true, active: true, opening_date: "2026-01-01" },
  { id: "jazz", name: "JazzCash", kind: "bank", is_farm_cash: false, active: true, opening_date: "2026-01-01" },
];
const form = (props: Partial<Parameters<typeof CashSaleForm>[0]> = {}) => renderWithQuery(<CashSaleForm date="2026-12-18" shift="morning" available={42.5}
  today="2026-12-18" defaultRate={200} accounts={accounts} onSaved={async () => {}} {...props} />);

beforeEach(() => { vi.clearAllMocks(); try { localStorage.clear(); } catch { /* storage unavailable */ } });

it("saves a sale with no customer, a typed amount and one request id per attempt", async () => {
  const user = userEvent.setup();
  api.recordCashSale.mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValueOnce({ sale_no: 43 });
  form();
  await user.type(screen.getByLabelText("Quantity (Litres)"), "5.50");
  await user.clear(screen.getByLabelText("Total Amount (Rs.)"));
  await user.type(screen.getByLabelText("Total Amount (Rs.)"), "1050");
  expect(screen.getByText(/Rs 50.00 kam · hisaab Rs 1,100.00/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Save Cash Sale/ }));
  await screen.findByRole("alert");
  await user.click(screen.getByRole("button", { name: /Save Cash Sale/ }));
  await screen.findByText(/CS-0043 save ho gayi/);
  const [first, second] = api.recordCashSale.mock.calls.map((call) => call[0]);
  expect(second).toMatchObject({ litres: 5.5, rate: 200, finalAmount: 1050, accountId: "galla" });
  expect(second.requestId).toBe(first.requestId); // retry after a network error reuses the id
});

it("asks to save the shift's production first and does not show a fake 0 L stock error", () => {
  form({ shiftSaved: false, available: 0 });
  expect(screen.getByText(/Pehle upar is shift ki production save karein/)).toBeInTheDocument();
  expect(screen.queryByText(/Sirf 0.00 L bacha/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Save Cash Sale/ })).toBeDisabled();
});

it("blocks more litres than the shift has left", async () => {
  const user = userEvent.setup();
  form({ available: 4 });
  await user.type(screen.getByLabelText("Quantity (Litres)"), "6");
  expect(screen.getByText(/Sirf 4(\.00)? L bacha hai/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Save Cash Sale/ })).toBeDisabled();
});

it("server messages are Roman Urdu, including the litres left", () => {
  expect(friendlyError({ message: "MILK_CASH_SALE_EXCEEDS_AVAILABLE", details: "3.5" })).toBe("Sirf 3.50 L bacha hai. Kam litre likhein ya pehle production darj karein.");
  expect(friendlyError({ message: "MILK_CASH_SALE_SHIFT_NOT_SAVED" })).toMatch(/production save karein/);
  expect(friendlyError({ message: "MILK_CASH_SALE_IMMUTABLE" })).toMatch(/Radd karein/);
});

it("the owner can open Radd and must give a reason", async () => {
  const user = userEvent.setup();
  api.cashSalesPage.mockResolvedValue({ total_count: 1, rows: [{ id: "s1", sale_no: 42, sale_date: "2026-12-18", shift: "morning", litres: 2, rate: 200,
    calculated_amount: 400, final_amount: 400, amount_adjusted: false, account_id: "jazz", account_name: "JazzCash", note: null,
    voided_at: null, void_reason: null, version: 1, source: "direct", created_at: "2026-12-18T02:15:00Z" }] });
  api.voidCashSale.mockResolvedValue({});
  renderWithQuery(<CashSaleShiftList date="2026-12-18" shift="morning" onSaved={async () => {}} />);
  await user.click(await screen.findByRole("button", { name: "Radd karein" }));
  const confirm = screen.getAllByRole("button", { name: "Radd karein" }).at(-1)!;
  expect(confirm).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Ghalat litre" }));
  await user.click(confirm);
  await waitFor(() => expect(api.voidCashSale).toHaveBeenCalledWith("s1", 1, "Ghalat litre"));
});

it("keeps a manual total when quantity or rate changes until reset", async () => {
  const user = userEvent.setup();
  form();
  const quantity = screen.getByLabelText("Quantity (Litres)");
  const amount = screen.getByLabelText("Total Amount (Rs.)");
  await user.type(quantity, "2.5");
  await user.clear(amount);
  await user.type(amount, "450");
  await user.clear(quantity);
  await user.type(quantity, "3");
  expect(amount).toHaveValue("450");
  await user.clear(amount);
  await user.type(amount, "550");
  const rate = screen.getByLabelText("Rate per Litre (Rs.)");
  await user.clear(rate);
  await user.type(rate, "210");
  expect(amount).toHaveValue("550");
  await user.click(screen.getByRole("button", { name: "Hisaab wala amount wapas" }));
  expect(amount).toHaveValue("630.00");
});

it("rejects malformed quantities and amounts before saving", async () => {
  const user = userEvent.setup();
  form();
  const quantity = screen.getByLabelText("Quantity (Litres)");
  await user.type(quantity, "1.001");
  expect(quantity).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("button", { name: /Save Cash Sale/ })).toBeDisabled();
  await user.clear(quantity);
  await user.type(quantity, "1");
  const amount = screen.getByLabelText("Total Amount (Rs.)");
  await user.clear(amount);
  await user.type(amount, "-5");
  expect(amount).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("button", { name: /Save Cash Sale/ })).toBeDisabled();
});
