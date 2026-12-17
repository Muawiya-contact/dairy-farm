import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadLinkedKhataMilkReceipt, type KhataMilkReceipt } from "@/lib/khata-milk";
import { farmMocks, fixtures, makeFarmData, renderWithQuery } from "./utils";
import FarmCustomers from "@/components/FarmCustomers";

const customerMocks = vi.hoisted(() => ({ loadCustomerPeriodLedger: vi.fn(), loadCustomerPeriodLedgerSummary: vi.fn(), getCustomerPaymentAudit: vi.fn() }));
const customerDocMocks = vi.hoisted(() => ({ prepareCustomerPdf: vi.fn(), buildPaymentReceiptPdf: vi.fn(), buildKhataMilkReceiptPdf: vi.fn(), shareCustomerPdf: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("id=customer-1") }));
vi.mock("@/lib/reporting", async (original) => ({ ...(await original<typeof import("@/lib/reporting")>()), loadCustomerPeriodLedger: customerMocks.loadCustomerPeriodLedger, loadCustomerPeriodLedgerSummary: customerMocks.loadCustomerPeriodLedgerSummary }));
vi.mock("@/lib/galla", async (original) => ({ ...(await original<typeof import("@/lib/galla")>()), getCustomerPaymentAudit: customerMocks.getCustomerPaymentAudit }));
vi.mock("@/lib/customer-documents", async (original) => ({ ...(await original<typeof import("@/lib/customer-documents")>()), ...customerDocMocks }));
vi.mock("@/lib/khata-milk", async (original) => ({
  ...(await original<typeof import("@/lib/khata-milk")>()),
  loadPaymentReceiptSnapshot: vi.fn().mockResolvedValue({ amount: 100, before_balance: 500, after_balance: 400 }),
  loadLinkedKhataMilkReceipt: vi.fn().mockResolvedValue(null),
  loadKhataMilkReceiptsInPeriod: vi.fn().mockResolvedValue([]),
}));

beforeEach(() => {
  farmMocks.updateCustomerProfile.mockResolvedValue(undefined);
  farmMocks.recordCustomerPayment.mockResolvedValue(undefined);
  farmMocks.finalizeCustomerKhata.mockResolvedValue(undefined);
  farmMocks.recordCustomerBalanceAdjustment.mockResolvedValue(undefined);
  farmMocks.getCustomerClosureHistory.mockResolvedValue([]);
  farmMocks.customerMonthReport.mockResolvedValue(null);
  customerMocks.loadCustomerPeriodLedger.mockResolvedValue([]);
  customerMocks.loadCustomerPeriodLedgerSummary.mockResolvedValue({ opening_balance: 0, litres: 0, charges: 0, payments: 0, discounts: 0, refunds: 0, balance_adjustments: 0, closing_balance: 0 });
  customerMocks.getCustomerPaymentAudit.mockResolvedValue([]);
  customerDocMocks.prepareCustomerPdf.mockResolvedValue(undefined);
  customerDocMocks.buildPaymentReceiptPdf.mockResolvedValue(new Uint8Array([1, 2, 3]));
  customerDocMocks.buildKhataMilkReceiptPdf.mockResolvedValue(new Uint8Array([1, 2, 3]));
  vi.mocked(loadLinkedKhataMilkReceipt).mockResolvedValue(null);
  customerDocMocks.shareCustomerPdf.mockResolvedValue("shared");
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({
    customers: [{ ...fixtures.customer, id: "customer-1", kind: "regular", active: true, opening_date: "2026-01-01", phone: null, free_reason: null, sort_order: 0, is_local: false }],
    balances: [{ customer_id: "customer-1", balance: 500 }], payments: [], companyBills: [], reports: [],
  }), error: null });
});
afterEach(() => vi.unstubAllGlobals());

it("keeps same-day latest entries paired with their saved running balances", async () => {
  customerMocks.loadCustomerPeriodLedger.mockResolvedValue([
    { entry_date: fixtures.today, entry_kind: "delivery", detail: "Subah doodh", litres: 1, charge: 150, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 150, reference_id: "ff-delivery" },
    { entry_date: fixtures.today, entry_kind: "payment", detail: "Wusooli", litres: null, charge: 0, credit: 50, payment: 50, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 100, reference_id: "bb-payment-50" },
    { entry_date: fixtures.today, entry_kind: "payment", detail: "Wusooli", litres: null, charge: 0, credit: 100, payment: 100, discount: 0, refund: 0, balance_adjustment: 0, running_balance: 0, reference_id: "aa-payment-100" },
  ]);
  customerMocks.loadCustomerPeriodLedgerSummary.mockResolvedValue({ opening_balance: 0, litres: 1, charges: 150, payments: 150, discounts: 0, refunds: 0, balance_adjustments: 0, closing_balance: 0 });
  renderWithQuery(<FarmCustomers />);

  const recent = within(screen.getByRole("region", { name: "Ledger ki aakhri entries" }));
  await waitFor(() => expect(recent.getAllByRole("listitem")).toHaveLength(3));
  const rows = recent.getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent(/Wusooli[\s\S]*Rs 100[\s\S]*Baqi Rs 0/);
  expect(rows[1]).toHaveTextContent(/Wusooli[\s\S]*Rs 50[\s\S]*Baqi Rs 100/);
  expect(rows[2]).toHaveTextContent(/Subah doodh[\s\S]*Rs 150[\s\S]*1 L[\s\S]*Baqi Rs 150/);
});

it.each(["cash", "free"] as const)("keeps the weekly ledger filter for %s customers with saved history", async (kind) => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({
    customers: [{ ...fixtures.customer, id: "customer-1", kind, active: true, opening_date: "2026-01-01", phone: null, free_reason: kind === "free" ? "charity" : null, sort_order: 0, is_local: false }],
    balances: [{ customer_id: "customer-1", balance: 25 }], payments: [], companyBills: [], reports: [],
  }), error: null });
  customerMocks.loadCustomerPeriodLedger.mockResolvedValue([{
    entry_date: fixtures.today, entry_kind: "balance_adjustment", detail: "Purana Khata: Saved history",
    litres: null, charge: 0, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: 25,
    running_balance: 25, reference_id: "saved-history",
  }]);
  customerMocks.loadCustomerPeriodLedgerSummary.mockResolvedValue({ opening_balance: 0, litres: 0, charges: 0, payments: 0, discounts: 0, refunds: 0, balance_adjustments: 25, closing_balance: 25 });
  renderWithQuery(<FarmCustomers />);

  const period = within(screen.getByRole("group", { name: "Hisaab ki muddat" }));
  const week = period.getByRole("button", { name: "Hafta" });
  expect(week).toBeVisible();
  await user.click(week);
  await waitFor(() => expect(week).toHaveAttribute("aria-pressed", "true"));
  await waitFor(() => expect(customerMocks.loadCustomerPeriodLedger).toHaveBeenCalledWith("customer-1", "2026-10-10", "2026-10-16"));
  expect(await within(screen.getByRole("region", { name: "Ledger ki aakhri entries" })).findByText(/Purana Khata: Saved history/)).toBeVisible();
});

it("lets a customer khata add a dated prior advance without calling it a payment", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("crypto", { randomUUID: () => "12345678-1234-4234-8234-123456789099" });
  customerMocks.loadCustomerPeriodLedger.mockResolvedValueOnce([]).mockResolvedValueOnce([{
    entry_date: fixtures.today, entry_kind: "balance_adjustment", detail: "Purana Khata: App se pehle ka advance",
    litres: null, charge: 0, credit: 0, payment: 0, discount: 0, refund: 0, balance_adjustment: -250,
    running_balance: 250, reference_id: "12345678-1234-4234-8234-123456789099",
  }]);
  customerMocks.loadCustomerPeriodLedgerSummary.mockResolvedValueOnce({ opening_balance: 500, litres: 0, charges: 0, payments: 0, discounts: 0, refunds: 0, balance_adjustments: 0, closing_balance: 500 })
    .mockResolvedValueOnce({ opening_balance: 500, litres: 0, charges: 0, payments: 0, discounts: 0, refunds: 0, balance_adjustments: -250, closing_balance: 250 });
  renderWithQuery(<FarmCustomers />);
  await waitFor(() => {
    expect(customerMocks.loadCustomerPeriodLedger).toHaveBeenCalledTimes(1);
    expect(customerMocks.loadCustomerPeriodLedgerSummary).toHaveBeenCalledTimes(1);
  });
  await user.click(screen.getByRole("button", { name: /Purana khata/ }));
  expect(screen.getByText("16 Oct 2026")).toBeVisible();
  expect(screen.getByLabelText(/Purane hisaab ki tareekh/)).toHaveAttribute("type", "date");
  await user.selectOptions(screen.getByLabelText("Kis taraf ka purana hisaab?"), "advance");
  await user.type(screen.getByLabelText("Raqam (Rs)"), "250");
  await user.type(screen.getByLabelText("Wajah / tafseel"), "App se pehle ka advance");
  fireEvent.submit(document.getElementById("customer-adjustment-form")!);
  await waitFor(() => expect(farmMocks.recordCustomerBalanceAdjustment).toHaveBeenCalled());
  await waitFor(() => expect(farmMocks.recordCustomerBalanceAdjustment).toHaveBeenCalledWith(
    "customer-1",
    { date: fixtures.today, balanceChange: -250, reason: "App se pehle ka advance" },
    expect.any(String),
  ));
  await waitFor(() => {
    expect(customerMocks.loadCustomerPeriodLedger).toHaveBeenCalledTimes(2);
    expect(customerMocks.loadCustomerPeriodLedgerSummary).toHaveBeenCalledTimes(2);
  });
  expect(await within(screen.getByRole("region", { name: "Ledger ki aakhri entries" })).findByText(/Purana Khata: App se pehle ka advance/)).toBeVisible();
});

it("offers the prior-balance option for cash customers too", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({
    customers: [{ ...fixtures.customer, id: "customer-1", kind: "cash", active: true, opening_date: "2026-01-01", phone: null, free_reason: null, sort_order: 0, is_local: false }],
    balances: [{ customer_id: "customer-1", balance: 0 }], payments: [], companyBills: [], reports: [],
  }), error: null });
  renderWithQuery(<FarmCustomers />);
  expect(screen.getByRole("button", { name: /Purana khata/ })).toBeVisible();
  await user.click(screen.getAllByRole("button", { name: "Wusooli" })[0]);
  expect(screen.getByRole("button", { name: "Wusooli save karein" })).toBeVisible();
});

it("keeps the selected tab in the URL and supports arrow-key tab navigation", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmCustomers />);

  const ledgerTab = screen.getByRole("tab", { name: /Ledger/ });
  await user.click(ledgerTab);
  expect(window.location.search).toContain("tab=ledger");
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Doodh" })).toHaveAttribute("aria-selected", "true");
  expect(window.location.search).toContain("tab=milk");
});

it("keeps legacy report actions reachable and offers the no-phone share sheet", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmCustomers />);

  await user.click(screen.getAllByRole("button", { name: /PDF/ })[0]);
  const pdfMenu = screen.getAllByRole("menu", { name: "PDF aur print" })[0];
  for (const name of ["Bill PDF", "Tafseeli PDF", "Khata (ledger) PDF", "Report dekhein", "Print"]) {
    expect(within(pdfMenu).getByRole("menuitem", { name: (candidate) => candidate === name })).toBeVisible();
  }
  await user.click(screen.getAllByRole("button", { name: "Mazeed options" })[0]);
  const actionMenu = screen.getAllByRole("menu", { name: "Customer actions" })[0];
  expect(within(actionMenu).getByRole("menuitem", { name: "Purana record" })).toHaveAttribute("href", "/history?customer=customer-1");
  expect(within(actionMenu).getByRole("menuitem", { name: "Khata band karein" })).toBeVisible();

  await user.click(screen.getAllByRole("button", { name: "Bill bhejein" })[0]);
  const noPhone = screen.getByRole("dialog", { name: "Customer ka phone nahi" });
  expect(within(noPhone).getByRole("button", { name: "Phone darj karein" })).toBeVisible();
  expect(within(noPhone).getByRole("button", { name: "Bill PDF share karein" })).toBeDisabled();
});

it("offers the saved receipt as an immediate WhatsApp share action", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({
    customers: [{ ...fixtures.customer, id: "customer-1", kind: "regular", active: true, opening_date: "2026-01-01", phone: "+923001234567", free_reason: null, sort_order: 0, is_local: false }],
    balances: [{ customer_id: "customer-1", balance: 500 }], payments: [], companyBills: [], reports: [],
  }), error: null });
  renderWithQuery(<FarmCustomers />);

  await user.click(screen.getAllByRole("button", { name: "Wusooli" })[0]);
  await user.type(screen.getByRole("textbox", { name: "Raqam" }), "100");
  await user.selectOptions(screen.getByLabelText("Kis account mein"), "account-1");
  fireEvent.submit(document.getElementById("customer-payment-form")!);
  await user.click(await screen.findByRole("button", { name: "Raseed WhatsApp karein" }));
  await waitFor(() => expect(customerDocMocks.buildPaymentReceiptPdf).toHaveBeenCalledWith(expect.objectContaining({
    customer: expect.objectContaining({ id: "customer-1" }),
    payment: expect.objectContaining({ customer_id: "customer-1", amount: 100, note: null }),
    snapshot: expect.objectContaining({ before_balance: 500, after_balance: 400 }),
  })));
  await waitFor(() => expect(customerDocMocks.shareCustomerPdf).toHaveBeenCalled());
});

it("uses the detailed sale receipt when a collection is linked to a milk sale", async () => {
  const user = userEvent.setup();
  const sale: KhataMilkReceipt = {
    id: "sale-payment", customer_id: "customer-1", delivery_id: "shift-delivery",
    sale_date: fixtures.today, payment_date: fixtures.today, method: "cash",
    litres: 20, rate: 180, bill: 3600, received: 6000, previous_outstanding: 2060,
    previous_advance: 0, advance_adjusted: 0, outstanding: 0, advance_balance: 340,
    status: "advance", updated_at: `${fixtures.today}T00:00:00Z`,
  };
  vi.mocked(loadLinkedKhataMilkReceipt).mockResolvedValue(sale);
  farmMocks.useFarmData.mockReturnValue({
    data: makeFarmData({
      customers: [{ ...fixtures.customer, id: sale.customer_id, kind: "regular", active: true, opening_date: fixtures.today, phone: null }],
      balances: [{ customer_id: sale.customer_id, balance: -340 }], companyBills: [], reports: [],
      payments: [{ id: sale.id, customer_id: sale.customer_id, payment_date: fixtures.today, amount: 6000,
        kind: "payment", method: "cash", account_id: "account-1", delivery_id: null, note: null, revision: 1 }],
    }), error: null,
  });
  customerMocks.loadCustomerPeriodLedger.mockResolvedValue([{
    entry_date: fixtures.today, entry_kind: "payment", detail: "Wusooli", litres: null, charge: 0,
    payment: 6000, credit: 6000, discount: 0, refund: 0, balance_adjustment: 0, running_balance: -340, reference_id: sale.id,
  }]);
  renderWithQuery(<FarmCustomers />);
  await user.click(screen.getByRole("tab", { name: /^Wusooli/ }));
  await user.click(await screen.findByRole("button", { name: "Receipt PDF dekhein" }));
  await waitFor(() => expect(customerDocMocks.buildKhataMilkReceiptPdf).toHaveBeenCalledWith(expect.anything(), expect.any(String), sale));
});

it("shows a clear amount validation and does not save an over-limit payment", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmCustomers />);

  await user.click(screen.getAllByRole("button", { name: "Wusooli" })[0]);
  const amount = screen.getByRole("textbox", { name: "Raqam" });
  await user.type(amount, "10000000000");
  await user.selectOptions(screen.getByLabelText("Kis account mein"), "account-1");
  await user.click(screen.getByRole("button", { name: "Wusooli save karein" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Raqam Rs 9,999,999,999.99 se zyada nahi ho sakti.");
  expect(amount).toHaveAttribute("aria-invalid", "true");
  expect(amount).toHaveAttribute("aria-describedby", "customer-payment-amount-error");
  expect(farmMocks.recordCustomerPayment).not.toHaveBeenCalled();

  await user.clear(amount);
  await user.type(amount, "100");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(amount).not.toHaveAttribute("aria-invalid", "true");
  expect(farmMocks.recordCustomerPayment).not.toHaveBeenCalled();
});

it("shows the amount error as soon as invalid text is entered and blocks saving", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmCustomers />);

  await user.click(screen.getAllByRole("button", { name: "Wusooli" })[0]);
  const amount = screen.getByRole("textbox", { name: "Raqam" });
  expect(amount).toHaveAttribute("inputmode", "decimal");
  await user.type(amount, "jidifef");

  expect(screen.getByRole("alert")).toHaveTextContent("Raqam mein sirf theek digits likhein.");
  expect(amount).toHaveAttribute("aria-invalid", "true");
  expect(amount).toHaveAttribute("aria-describedby", "customer-payment-amount-error");
  expect(farmMocks.recordCustomerPayment).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Wusooli save karein" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Raqam mein sirf theek digits likhein.");
  expect(farmMocks.recordCustomerPayment).not.toHaveBeenCalled();

  await user.clear(amount);
  await user.type(amount, "100");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("focuses the first drawer field and restores focus when Escape closes it", async () => {
  const user = userEvent.setup();
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  renderWithQuery(<FarmCustomers />);

  const trigger = screen.getAllByRole("button", { name: "Wusooli" })[0];
  await user.click(trigger);
  const amount = screen.getByRole("textbox", { name: "Raqam" });
  expect(amount).toHaveFocus();
  await user.click(document.querySelector('#customer-payment-form input[type="date"]')!);
  await user.keyboard("{Escape}");
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog", { name: "Wusooli likhein" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it("asks before closing a drawer after form values change", async () => {
  const user = userEvent.setup();
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  renderWithQuery(<FarmCustomers />);

  await user.click(screen.getAllByRole("button", { name: "Wusooli" })[0]);
  await user.click(screen.getByRole("button", { name: "Poora baqaya" }));
  await user.keyboard("{Escape}");
  expect(confirm).toHaveBeenCalledWith("Tabdeeliyan save nahi hui. Band karein?");
  expect(screen.getByRole("dialog", { name: "Wusooli likhein" })).toBeVisible();
});

it("does not mark unchanged payment shortcuts as unsaved edits", async () => {
  const user = userEvent.setup();
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  renderWithQuery(<FarmCustomers />);

  const trigger = screen.getAllByRole("button", { name: "Wusooli" })[0];
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Cash" }));
  await user.click(screen.getByRole("button", { name: "Apni raqam" }));
  await user.keyboard("{Escape}");
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog", { name: "Wusooli likhein" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it("does not warn when a payment amount is restored to its opening value", async () => {
  const user = userEvent.setup();
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  renderWithQuery(<FarmCustomers />);

  await user.click(screen.getAllByRole("button", { name: "Wusooli" })[0]);
  const amount = screen.getByRole("textbox", { name: "Raqam" });
  await user.type(amount, "100");
  await user.clear(amount);
  await user.keyboard("{Escape}");
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog", { name: "Wusooli likhein" })).not.toBeInTheDocument();
});

it("shows a focused dialog when a payment cannot be saved", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("crypto", { randomUUID: () => "12345678-1234-4234-8234-123456789099" });
  farmMocks.recordCustomerPayment.mockRejectedValueOnce(new Error("NetworkError"));
  renderWithQuery(<FarmCustomers />);

  await user.click(screen.getAllByRole("button", { name: "Wusooli" })[0]);
  await user.type(screen.getByLabelText("Raqam"), "3500");
  const paymentForm = document.getElementById("customer-payment-form");
  expect(paymentForm).not.toBeNull();
  await user.selectOptions(within(paymentForm!).getByLabelText("Kis account mein"), "account-1");
  fireEvent.submit(paymentForm!);

  const dialog = await screen.findByRole("alertdialog", { name: "Save nahi hua" });
  expect(dialog).toHaveTextContent("Internet nahi chal raha. Entry save nahi hui, dobara koshish karein.");
  const closeButton = within(dialog).getByRole("button", { name: "Theek hai" });
  await waitFor(() => expect(closeButton).toHaveFocus());
  await user.click(closeButton);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("does not call a saved payment a failure when only the refresh fails", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("crypto", { randomUUID: () => "12345678-1234-4234-8234-123456789099" });
  const { client } = renderWithQuery(<FarmCustomers />);
  vi.spyOn(client, "invalidateQueries").mockRejectedValueOnce(new Error("refresh failed"));

  await user.click(screen.getAllByRole("button", { name: "Wusooli" })[0]);
  await user.type(screen.getByLabelText("Raqam"), "3500");
  const paymentForm = document.getElementById("customer-payment-form");
  expect(paymentForm).not.toBeNull();
  await user.selectOptions(within(paymentForm!).getByLabelText("Kis account mein"), "account-1");
  fireEvent.submit(paymentForm!);

  expect(await screen.findByText(/Wusooli save ho gayi.*naya hisaab foran load nahi hua/i)).toBeVisible();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("records the exact remaining balance through a confirmed final settlement before closing a customer khata", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmCustomers />);
  await user.click(screen.getAllByRole("button", { name: "Mazeed options" })[0]);
  await user.click(screen.getAllByRole("menuitem", { name: "Khata band karein" })[0]);
  await user.selectOptions(screen.getByRole("combobox", { name: "Aakhri account" }), "account-1");
  await user.type(screen.getByPlaceholderText(/Misal: customer/), "Final payment received");
  await user.click(screen.getByRole("button", { name: "Agay barhein" }));
  const dialog = screen.getByRole("dialog", { name: /Khata band karein/ });
  expect(within(dialog).getByText(/Rs 500 wusooli le kar Khata band hoga/)).toBeVisible();
  expect(farmMocks.updateCustomerProfile).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("checkbox", { name: "Main samajhta hoon" }));
  await user.click(within(dialog).getByRole("button", { name: /Aakhri hisaab save/ }));
  await waitFor(() => expect(farmMocks.finalizeCustomerKhata).toHaveBeenCalledWith(expect.objectContaining({ customerId: "customer-1", action: "payment", accountId: "account-1" })));
});
