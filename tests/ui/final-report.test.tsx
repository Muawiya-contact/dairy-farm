import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery } from "./utils";
import { addDays, todayPK } from "@/lib/dates";

const mocks = vi.hoisted(() => ({
  loadFinalReport: vi.fn(), finalReportExportSections: vi.fn(), buildPdfReport: vi.fn(),
  buildXlsx: vi.fn(), downloadBlob: vi.fn(), sharePdfFile: vi.fn(),
}));

vi.mock("@/lib/final-report", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/final-report")>()),
  loadFinalReport: mocks.loadFinalReport,
  finalReportExportSections: mocks.finalReportExportSections,
}));
vi.mock("@/lib/export-data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/export-data")>()),
  buildPdfReport: mocks.buildPdfReport, buildXlsx: mocks.buildXlsx, downloadBlob: mocks.downloadBlob,
}));
vi.mock("@/lib/pdf-share", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pdf-share")>()), sharePdfFile: mocks.sharePdfFile,
}));

import FinalReport from "@/components/FinalReport";

const reportData = {
  financial: {
    period: {
      farmName: "Test Dairy",
      summary: { produced: 70, delivered: 60, sold_litres: 60, free_litres: 2, milk_income: 1800,
        cash_collected: 900, other_income: 100, farm_expenses: 500, home_expenses: 50, profit: 1400 },
      customers: [{ customer_id: "customer-1", name: "Ali", kind: "regular", sort_order: 1,
        litres: 40, charged: 1200, paid: 500, discount: 0, refund: 0, balance_adjustment: 0, period_balance_change: 700 }],
      expenses: [{ expense_date: "2026-11-10", category: "Feed", is_farm_cost: true, account: "Farm cash", amount: 500, note: null }],
    },
    customers: [{ customer_id: "customer-1", name: "Ali", kind: "regular", active: true, sort_order: 1,
      litres: 40, charges: 1200, payments: 500, discounts: 0, refunds: 0, balance_adjustments: 0, opening_balance: 0, opening_added: 0, closing_balance: 700 }],
    accounts: [{ account_id: "cash-1", account_name: "Farm cash", account_kind: "cash", opening_balance: 400,
      money_received: 900, money_paid: 300, transfers_in: 0, transfers_out: 0, closing_balance: 1000,
      opening_date: "2026-11-01", opening_amount: 400 }],
      salaryPayables: [], otherIncome: [], trends: [{ bucket_start: "2026-11-10", milk_income: 1800, other_income: 0,
        customer_collections: 900, farm_expenses: 500, home_expenses: 50, total_income: 1800,
        net_profit: 1300, cash_received: 900, cash_paid: 300 }],
  },
  milk: {
    daily: [{ report_date: "2026-11-10", opening_litres: 5, produced_litres: 20, available_litres: 25,
      khata_litres: 12, cash_litres: 5, free_litres: 1, farm_use_litres: 2, wasted_litres: 1,
      allocated_litres: 21, remaining_litres: 4, khata_delivery_amount: 300, company_bill_amount: 0,
      khata_amount: 300, cash_sale_amount: 250, total_sales_amount: 550, cash_received: 250, galla_cash_received: 250,
      free_details: [], farm_use_details: [], waste_details: [] }],
    shifts: [{ report_date: "2026-11-10", milk_shift: "morning", produced_litres: 20, khata_litres: 12,
      cash_litres: 5, free_litres: 1, farm_use_litres: 2, wasted_litres: 1, allocated_litres: 21,
      remaining_litres: 4, khata_delivery_amount: 300, cash_sale_amount: 250, cash_received: 250,
      galla_cash_received: 250, free_details: [], farm_use_details: [], waste_details: [] }],
    animals: [
      { animal_id: "animal-1", tag: "COW-1", name: "Gori", morning_litres: 10, noon_litres: 0, evening_litres: 5, total_litres: 15, recorded_days: 2, is_grand_total: false },
      { animal_id: "animal-2", tag: "COW-2", name: "Moti", morning_litres: 20, noon_litres: 0, evening_litres: 10, total_litres: 30, recorded_days: 3, is_grand_total: false },
      { animal_id: null, tag: "—", name: "Grand Total", morning_litres: 30, noon_litres: 0, evening_litres: 15, total_litres: 45, recorded_days: 3, is_grand_total: true },
    ],
    totals: { opening_litres: 5, produced_litres: 20, available_litres: 25, khata_litres: 12,
      cash_litres: 5, free_litres: 1, farm_use_litres: 2, wasted_litres: 1, allocated_litres: 21,
      closing_litres: 4, khata_delivery_amount: 300, company_bill_amount: 0, khata_amount: 300,
      cash_sale_amount: 250, total_sales_amount: 550, cash_received: 250, galla_cash_received: 250,
      outstanding_khata_amount: 700 },
  },
  ownerTransfers: { total_withdrawals: 100, total_deposits: 200, net_amount: 100, withdrawal_count: 1, deposit_count: 2 },
  khata: [
    { is_grand_total: false, customer_id: "customer-1", name: "Ali", sort_order: 1, litres: 40,
      opening_balance: 0, opening_added: 0, charges: 1200, total_payable: 1200, payments: 500,
      discounts: 0, refunds: 0, balance_adjustments: 0, closing_balance: 700, receivables_due: 700, customer_credits: 0 },
    { is_grand_total: true, customer_id: null, name: "Grand total", sort_order: 2147483647, litres: 40,
      opening_balance: 0, opening_added: 0, charges: 1200, total_payable: 1200, payments: 500,
      discounts: 0, refunds: 0, balance_adjustments: 0, closing_balance: 700, receivables_due: 700, customer_credits: 0 },
  ],
  cashPosition: { closing_cash_bank_balance: 1000, cash_bank_account_count: 1 },
  expenses: [{ category: "Feed", is_farm_cost: true, entries: 1, amount: 500 }],
};

beforeEach(() => {
  mocks.loadFinalReport.mockReset().mockResolvedValue(reportData);
  mocks.finalReportExportSections.mockReset().mockReturnValue([{ title: "Final", columns: ["item"], rows: [{ item: "milk" }] }]);
  mocks.buildPdfReport.mockReset().mockResolvedValue(new Uint8Array([1, 2, 3]));
  mocks.buildXlsx.mockReset().mockResolvedValue(new Uint8Array([1, 2, 3]));
  mocks.downloadBlob.mockReset();
  mocks.sharePdfFile.mockReset().mockResolvedValue("downloaded");
});

it("shows the master report with saved milk, Khata, expense, profit, and cash-flow data", async () => {
  renderWithQuery(<FinalReport />);
  expect(await screen.findByText("Total milk (kul doodh)")).toBeInTheDocument();
  expect(screen.getByText("Total milk (kul doodh)").closest("div")).toHaveTextContent("20 L");
  expect(screen.getByText("Total sales (kul farokht)").closest("div")).toHaveTextContent("Rs 550");
  expect(screen.getByText("Total expenses (kul akhrajaat)").closest("div")).toHaveTextContent("Rs 550");
  expect(screen.getByRole("heading", { name: /Customer khata aur doodh sales/ })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Non-sale milk ka khulasa" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Kharcha (akhrajaat)" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: /Cash flow/ })).toBeInTheDocument();
  expect(screen.getByText("Cash baqaya (cash + bank)").parentElement).toHaveTextContent("Rs 1,000");
  expect(screen.queryByRole("heading", { name: "Farm munafa / nuqsan" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Doodh ka stock milan" })).not.toBeInTheDocument();
  expect(screen.queryByText("Farm Analytics: trend aur rankings")).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Owner deposits aur withdrawals" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Milk Report kholein →" })).toHaveAttribute("href", expect.stringContaining("/reports/milk?from="));
  expect(screen.getByText(/Rate database se available nahi; andaza nahi lagaya/)).toBeInTheDocument();
});

it("uses the prior month, custom dates, and rejects a future range", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FinalReport />);
  await screen.findByText("Total milk (kul doodh)");
  const monthStart = `${todayPK().slice(0, 7)}-01`;
  const previousDay = addDays(monthStart, -1);
  const previousMonthStart = `${previousDay.slice(0, 7)}-01`;
  await user.selectOptions(screen.getByRole("combobox", { name: "Report ki muddat" }), "previous");
  await waitFor(() => expect(mocks.loadFinalReport).toHaveBeenLastCalledWith(previousMonthStart, previousDay));

  const endDate = screen.getByLabelText("Final Report aakhri tareekh");
  fireEvent.change(endDate, { target: { value: addDays(todayPK(), 1) } });
  expect(await screen.findByRole("alert")).toHaveTextContent("Aaj tak ki sahi muddat");
  expect(mocks.loadFinalReport).toHaveBeenCalledTimes(2);
});

it("exports the selected consolidated report and gives a download fallback when sharing is unavailable", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FinalReport />);
  await screen.findByText("Total milk (kul doodh)");
  await user.click(screen.getByRole("button", { name: "Excel" }));
  await waitFor(() => expect(mocks.buildXlsx).toHaveBeenCalledOnce());
  expect(mocks.downloadBlob).toHaveBeenCalledWith(expect.stringMatching(/^master-monthly-report-.*\.xlsx$/), expect.any(Blob));

  await user.click(screen.getByRole("button", { name: "WhatsApp Share" }));
  await waitFor(() => expect(mocks.sharePdfFile).toHaveBeenCalledOnce());
  expect(await screen.findByText("Is device par PDF share nahi ho saki; file download ho gayi. WhatsApp mein khud attach karein.")).toBeInTheDocument();
});

it("labels cash sale and non-sale milk separately without inventing a rate", async () => {
  mocks.loadFinalReport.mockResolvedValueOnce({
    ...reportData,
    milk: { ...reportData.milk, daily: [{
      ...reportData.milk.daily[0],
      free_details: [{ category: "Gift", recipient: "Amina", note: "Family use", litres: 1 }],
    }] },
  });
  renderWithQuery(<FinalReport />);
  await screen.findByText("Total milk (kul doodh)");
  expect(await screen.findByRole("heading", { name: "Non-sale milk (ghair farokht doodh)" })).toBeInTheDocument();
  expect(screen.getByText("Amina")).toBeInTheDocument();
  expect(screen.getByText("Cash sale (naqad)").parentElement).toHaveTextContent("Local milk customer");
  expect(screen.getByText(/Rate database se available nahi; andaza nahi lagaya/)).toBeInTheDocument();
});
