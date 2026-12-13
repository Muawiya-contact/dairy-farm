import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery, supabaseMocks } from "./utils";
import MilkReport from "@/components/MilkReport";

const reportMocks = vi.hoisted(() => ({
  loadMilkReportBounds: vi.fn(), loadMilkReportDaily: vi.fn(), loadMilkReportCustomers: vi.fn(),
  loadMilkReportTotals: vi.fn(), loadMilkReportDistributionDaily: vi.fn(), loadMilkReportDistributionShifts: vi.fn(),
  loadMilkReportDistributionTotals: vi.fn(), saveMilkDayWaste: vi.fn(), getSettings: vi.fn(),
  loadMilkQualityReportDaily: vi.fn(), loadMilkQualityReportSummary: vi.fn(), loadMilkQualityReportShifts: vi.fn(),
  buildPdfReport: vi.fn(), downloadBlob: vi.fn(), downloadFile: vi.fn(), sharePdfFile: vi.fn(),
}));
const withdrawalRpc = vi.hoisted(() => vi.fn());
const abortableWithdrawalResponse = (data: unknown, error: unknown = null) => {
  const response = Promise.resolve({ data, error });
  return Object.assign(response, { abortSignal: () => response });
};
vi.mock("@/lib/reporting", async (original) => ({ ...(await original<typeof import("@/lib/reporting")>()), ...reportMocks }));
vi.mock("@/lib/settings", async (original) => ({ ...(await original<typeof import("@/lib/settings")>()), getSettings: reportMocks.getSettings }));
vi.mock("@/lib/export-data", async (original) => ({ ...(await original<typeof import("@/lib/export-data")>()), buildPdfReport: reportMocks.buildPdfReport, downloadBlob: reportMocks.downloadBlob, downloadFile: reportMocks.downloadFile }));
vi.mock("@/lib/pdf-share", async (original) => ({ ...(await original<typeof import("@/lib/pdf-share")>()), sharePdfFile: reportMocks.sharePdfFile }));
vi.mock("@/lib/dates", async (original) => ({ ...(await original<typeof import("@/lib/dates")>()), todayPK: () => "2026-10-16" }));

beforeEach(() => {
  withdrawalRpc.mockImplementation(() => {
    return abortableWithdrawalResponse([]);
  });
  supabaseMocks.getSupabase.mockReturnValue({ rpc: withdrawalRpc });
  reportMocks.loadMilkReportBounds.mockResolvedValue({ first_date: "2026-09-01", last_date: "2026-10-16" });
  reportMocks.loadMilkQualityReportDaily.mockResolvedValue([{ report_date: "2026-10-16", shift_count: 2, fat_coverage: 1, fat_percent: 4.25, snf_coverage: 1, snf_percent: 8.5, lr_coverage: 1, lr: 28, temperature_coverage: 1, temperature_avg_c: 4, temperature_min_c: 4, temperature_max_c: 4 }]);
  reportMocks.loadMilkQualityReportSummary.mockResolvedValue({ shift_count: 2, fat_coverage: 1, fat_percent: 4.25, snf_coverage: 1, snf_percent: 8.5, lr_coverage: 1, lr: 28, temperature_coverage: 1, temperature_avg_c: 4, temperature_min_c: 4, temperature_max_c: 4 });
  reportMocks.loadMilkQualityReportShifts.mockResolvedValue([{ report_date: "2026-10-16", milk_shift: "morning", total_litres: 10, fat_percent: 4.25, snf_percent: 8.5, lr: 28, temperature_c: 4 }]);
  reportMocks.loadMilkReportDaily.mockResolvedValue([{ report_date: "2026-10-16", opening_litres: 2, produced_litres: 10, available_litres: 12, sold_litres: 4, charity_litres: 2, farm_use_litres: 0, wasted_litres: 1, waste_reason: "Balti gir gayi", day_wasted_litres: 1, day_waste_reason: "Balti gir gayi", closing_litres: 5 }]);
  reportMocks.loadMilkReportDistributionDaily.mockResolvedValue([{
    report_date: "2026-10-16", opening_litres: 2, produced_litres: 10, available_litres: 12,
    khata_litres: 4, cash_litres: 0, free_litres: 2, farm_use_litres: 0, wasted_litres: 1,
    allocated_litres: 7, remaining_litres: 5, khata_delivery_amount: 600, company_bill_amount: 0, khata_amount: 600, cash_sale_amount: 0, total_sales_amount: 600,
    cash_received: 300, galla_cash_received: 0, free_details: [], farm_use_details: [], waste_details: [],
  }]);
  reportMocks.loadMilkReportDistributionShifts.mockResolvedValue([{
    report_date: "2026-10-16", milk_shift: "morning", opening_litres: 2, produced_litres: 10, available_litres: 12,
    khata_litres: 4, cash_litres: 0,
    free_litres: 2, farm_use_litres: 0, wasted_litres: 0, allocated_litres: 6, remaining_litres: 4,
    khata_delivery_amount: 600, cash_sale_amount: 0, cash_received: 0, galla_cash_received: 0,
    free_details: [], farm_use_details: [], waste_details: [],
  }]);
  reportMocks.loadMilkReportCustomers.mockResolvedValue([{ customer_id: "buyer-1", name: "Ali", kind: "regular", sort_order: 1, litres: 4, charged: 600, paid: 300, outstanding: 900 }]);
  reportMocks.loadMilkReportTotals.mockResolvedValue({ opening_litres: 2, produced_litres: 10, available_litres: 12, sold_litres: 4, charity_litres: 2, farm_use_litres: 0, wasted_litres: 1, closing_litres: 5, sales_amount: 600, received_amount: 300, outstanding_amount: 900 });
  reportMocks.loadMilkReportDistributionTotals.mockResolvedValue({
    opening_litres: 2, produced_litres: 10, available_litres: 12, khata_litres: 4, cash_litres: 0,
    free_litres: 2, farm_use_litres: 0, wasted_litres: 1, allocated_litres: 7, closing_litres: 5,
    khata_delivery_amount: 600, company_bill_amount: 0, khata_amount: 600, cash_sale_amount: 0, total_sales_amount: 600, cash_received: 300,
    galla_cash_received: 0, outstanding_khata_amount: 900,
  });
  reportMocks.saveMilkDayWaste.mockResolvedValue(undefined);
  reportMocks.getSettings.mockResolvedValue({ farm_name: "Saim Dairy Farm" });
  reportMocks.buildPdfReport.mockResolvedValue(new Uint8Array([1, 2, 3]));
  reportMocks.downloadBlob.mockReset();
  reportMocks.downloadFile.mockReset();
  reportMocks.sharePdfFile.mockResolvedValue("shared");
});

it("shows reconciled daily and customer results and exports the selected period", async () => {
  const user = userEvent.setup();
  withdrawalRpc.mockImplementation(() => abortableWithdrawalResponse([{ report_date: "2026-10-16", milk_shift: "morning", withheld_litres: 2,
    held_animals: [{ tag: "101", litres: 2, until: "2026-10-19", event_types: ["vaccine"] }] }]));
  reportMocks.loadMilkReportDistributionDaily.mockResolvedValueOnce([{
    report_date: "2026-10-16", opening_litres: 2, produced_litres: 10, available_litres: 12, khata_litres: 4, cash_litres: 0,
    free_litres: 2, farm_use_litres: 0, wasted_litres: 1, allocated_litres: 7, remaining_litres: 5,
    khata_delivery_amount: 600, company_bill_amount: 0, khata_amount: 600, cash_sale_amount: 0, total_sales_amount: 600,
    cash_received: 300, galla_cash_received: 0, free_details: [{ category: "charity", recipient: "QA guest", note: "QA note", litres: 2 }],
    farm_use_details: [], waste_details: [],
  }]);
  reportMocks.loadMilkReportDistributionShifts.mockResolvedValueOnce([{
    report_date: "2026-10-16", milk_shift: "morning", opening_litres: 2, produced_litres: 10, available_litres: 12,
    khata_litres: 4, cash_litres: 0, free_litres: 2, farm_use_litres: 0, wasted_litres: 0, allocated_litres: 6, remaining_litres: 4,
    khata_delivery_amount: 600, cash_sale_amount: 0, cash_received: 0, galla_cash_received: 0,
    free_details: [{ category: "charity", recipient: "QA guest", note: "QA note", litres: 2 }], farm_use_details: [], waste_details: [],
  }]);
  renderWithQuery(<MilkReport />);
  await screen.findByRole("heading", { name: "2026-10-16 se 2026-10-16 ka grand summary" });
  expect(withdrawalRpc).toHaveBeenCalledWith("milk_withdrawal_report_distribution", { p_from: "2026-10-16", p_to: "2026-10-16" });
  expect(screen.getByRole("heading", { name: "Milk hold" })).toBeInTheDocument();
  expect(screen.getByText("101")).toBeInTheDocument();
  expect(screen.getByText("Vaccine")).toBeInTheDocument();
  expect(screen.getAllByText("5 L").length).toBeGreaterThan(1);
  expect(screen.getByRole("link", { name: "Ali" })).toHaveAttribute("href", "/reports/customer?id=buyer-1&from=2026-10-16&to=2026-10-16");
  await user.click(screen.getByRole("button", { name: "PDF download" }));
  await waitFor(() => expect(reportMocks.buildPdfReport).toHaveBeenCalledOnce());
  expect(reportMocks.buildPdfReport).toHaveBeenCalledWith(
    "Milk Report — 2026-10-16 se 2026-10-16",
    expect.arrayContaining([
      expect.objectContaining({ title: "Grand summary" }),
      expect.objectContaining({ title: "Milk quality summary" }),
      expect.objectContaining({ title: "Milk quality by shift" }),
      expect.objectContaining({ title: "Daily milk balance", orientation: "landscape" }),
      expect.objectContaining({ title: "Daily allocation by use" }),
      expect.objectContaining({ title: "Daily sales and collections" }),
      expect.objectContaining({ title: "Daily use details" }),
      expect.objectContaining({ title: "Shift milk balance" }),
      expect.objectContaining({ title: "Shift allocation breakdown" }),
      expect.objectContaining({ title: "Shift sales and collections" }),
      expect.objectContaining({ title: "Shift use details" }),
      expect.objectContaining({ title: "Customer sales and outstanding" }),
    ]),
    "Saim Dairy Farm",
  );
  expect(screen.getByText("Rozana doodh ki taqseem aur wasooli")).toBeInTheDocument();
  expect(screen.getByText("Shift-wise milk distribution")).toBeInTheDocument();
  expect(screen.getByText("Rozana quality readings")).toBeInTheDocument();
  expect(screen.getByText("Shift-wise quality readings")).toBeInTheDocument();
  expect(screen.getAllByText("4.25%").length).toBeGreaterThan(1);
  expect(screen.getAllByText("8.5%").length).toBeGreaterThan(1);
  expect(screen.getAllByText("Subah").length).toBeGreaterThan(0);
  expect(screen.queryByText("morning")).not.toBeInTheDocument();
  expect(screen.getAllByText("Rs 900").length).toBeGreaterThan(0);
  expect(reportMocks.buildPdfReport.mock.calls[0]?.[1]).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: "Grand summary", rows: expect.arrayContaining([expect.objectContaining({ item: "Khata billed", value: "Rs 600" })]) }),
    expect.objectContaining({ title: "Milk quality summary", rows: expect.arrayContaining([expect.objectContaining({ item: "Fat weighted avg", value: "4.25% · 1 / 2 shifts mein napa gaya" })]) }),
    expect.objectContaining({ title: "Milk quality by shift", rows: expect.arrayContaining([expect.objectContaining({ milk_shift: "Subah", total_litres: "10 L", temperature: "4°C" })]) }),
    expect.objectContaining({ title: "Daily milk balance", rows: expect.arrayContaining([expect.objectContaining({ allocated_litres: "7 L", produced_litres: "10 L" })]) }),
    expect.objectContaining({ title: "Daily allocation by use", rows: expect.arrayContaining([expect.objectContaining({ khata_litres: "4 L", milk_hold_litres: "2 L" })]) }),
    expect.objectContaining({ title: "Daily sales and collections", rows: expect.arrayContaining([expect.objectContaining({ khata_litres: "4 L", cash_received: "Rs 300" })]) }),
    expect.objectContaining({ title: "Daily use details", rows: [expect.objectContaining({ free_details: "Khairat · QA guest · QA note · 2 L" })] }),
    expect.objectContaining({ title: "Shift milk balance", rows: expect.arrayContaining([expect.objectContaining({ milk_shift: "Subah", produced_litres: "10 L" })]) }),
    expect.objectContaining({ title: "Shift allocation breakdown", rows: expect.arrayContaining([expect.objectContaining({ milk_shift: "Subah", khata_litres: "4 L" })]) }),
    expect.objectContaining({ title: "Shift sales and collections", rows: expect.arrayContaining([expect.objectContaining({ milk_shift: "Subah", khata_delivery_amount: "Rs 600" })]) }),
    expect.objectContaining({ title: "Shift use details", rows: [expect.objectContaining({ free_details: "Khairat · QA guest · QA note · 2 L" })] }),
    expect.objectContaining({ title: "Milk hold (included in allocated; not sold or income)", rows: [expect.objectContaining({ animal_or_scope: "101", event_type: "Vaccine", held_litres: "2 L", hold_through: "2026-10-19" })] }),
  ]));
  expect(reportMocks.downloadBlob).toHaveBeenCalledWith("milk-report-2026-10-16-to-2026-10-16.pdf", expect.any(Blob));
});

it("exports matching summary, daily, shift, hold, and customer values to CSV", async () => {
  const user = userEvent.setup();
  withdrawalRpc.mockImplementation(() => abortableWithdrawalResponse([{ report_date: "2026-10-16", milk_shift: "morning", withheld_litres: 2,
    held_animals: [{ tag: "101", litres: 2, until: "2026-10-19", event_types: ["deworming"] }] }]));
  renderWithQuery(<MilkReport />);
  await screen.findByRole("heading", { name: "2026-10-16 se 2026-10-16 ka grand summary" });
  await user.click(screen.getByRole("button", { name: "CSV download" }));
  await waitFor(() => expect(reportMocks.downloadFile).toHaveBeenCalledOnce());
  const [filename, csv, mime] = reportMocks.downloadFile.mock.calls[0] as [string, string, string];
  expect(filename).toBe("milk-report-2026-10-16-to-2026-10-16.csv");
  expect(mime).toBe("text/csv;charset=utf-8");
  expect(csv).toContain("Milk hold");
  expect(csv).toContain('"Grand summary",,,"Aakhir ka doodh balance","5 L"');
  expect(csv).toContain('"Grand summary",,,"Temperature","Avg 4°C · Min 4°C · Max 4°C"');
  expect(csv).toContain('"Daily milk distribution","2026-10-16"');
  expect(csv).toContain('"Shift distribution","2026-10-16","Subah"');
  expect(csv).toContain('"Milk hold","2026-10-16","Subah"');
  expect(csv).toContain('"Deworming"');
  expect(csv).toContain('"Customer sales and outstanding"');
  expect(csv).toContain('"Milk quality by shift","2026-10-16","Subah"');
  expect(csv).toContain('"Milk quality","2026-10-16"');
  expect(screen.getByRole("status")).toHaveTextContent("CSV download ho gayi");
});

it("paginates long report tables but keeps every row in CSV and PDF exports", async () => {
  const user = userEvent.setup();
  const dates = Array.from({ length: 61 }, (_, index) => new Date(Date.UTC(2026, 7, 17 + index)).toISOString().slice(0, 10));
  reportMocks.loadMilkReportBounds.mockResolvedValueOnce({ first_date: dates[0], last_date: "2026-10-16" });

  const { client } = renderWithQuery(<MilkReport />);
  await screen.findByRole("heading", { name: "2026-10-16 se 2026-10-16 ka grand summary" });

  reportMocks.loadMilkReportDistributionDaily.mockResolvedValueOnce(dates.map((report_date) => ({
    report_date, opening_litres: 0, produced_litres: 1, available_litres: 1, khata_litres: 0, cash_litres: 0,
    free_litres: 0, farm_use_litres: 0, wasted_litres: 0, allocated_litres: 0, remaining_litres: 1,
    khata_delivery_amount: 0, company_bill_amount: 0, khata_amount: 0, cash_sale_amount: 0, total_sales_amount: 0,
    cash_received: 0, galla_cash_received: 0, free_details: [], farm_use_details: [], waste_details: [],
  })));
  reportMocks.loadMilkReportDistributionShifts.mockResolvedValueOnce(dates.slice(0, 51).map((report_date) => ({
    report_date, milk_shift: "morning", opening_litres: 0, produced_litres: 1, available_litres: 1, khata_litres: 0,
    cash_litres: 0, free_litres: 0, farm_use_litres: 0, wasted_litres: 0, allocated_litres: 0, remaining_litres: 1,
    khata_delivery_amount: 0, cash_sale_amount: 0, cash_received: 0, galla_cash_received: 0,
    free_details: [], farm_use_details: [], waste_details: [],
  })));
  reportMocks.loadMilkQualityReportDaily.mockResolvedValueOnce(dates.map((report_date, index) => ({
    report_date, shift_count: 3, fat_coverage: 1, fat_percent: 4 + index / 100,
    snf_coverage: 1, snf_percent: 8.5, lr_coverage: 1, lr: 28,
    temperature_coverage: 1, temperature_avg_c: 4, temperature_min_c: 4, temperature_max_c: 4,
  })));
  reportMocks.loadMilkQualityReportShifts.mockResolvedValueOnce(dates.flatMap((report_date) => ["morning", "noon", "evening"].map((milk_shift) => ({
    report_date, milk_shift, total_litres: 1, fat_percent: 4.25, snf_percent: 8.5, lr: 28, temperature_c: 4,
  }))));
  reportMocks.loadMilkReportCustomers.mockResolvedValueOnce(Array.from({ length: 51 }, (_, index) => ({
    customer_id: `buyer-${index + 1}`, name: `Buyer ${index + 1}`, kind: "regular", sort_order: index,
    litres: 1, charged: 1, paid: 0, outstanding: 1,
  })));
  withdrawalRpc.mockImplementationOnce(() => abortableWithdrawalResponse(dates.slice(0, 51).map((report_date, index) => ({
    report_date, milk_shift: "morning", withheld_litres: 1,
    held_animals: [{ tag: `A${index + 1}`, litres: 1, until: report_date, event_types: ["vaccine"] }],
  }))));

  await user.click(screen.getByRole("button", { name: "Sab record" }));
  await screen.findByRole("heading", { name: "2026-08-17 se 2026-10-16 ka grand summary" });

  const dailyPanel = screen.getByRole("heading", { name: "Rozana doodh ki taqseem aur wasooli" }).closest("section");
  expect(dailyPanel).not.toBeNull();
  expect(within(dailyPanel!).getAllByRole("row")).toHaveLength(51);
  expect(within(dailyPanel!).getByText(dates[49])).toBeInTheDocument();
  expect(within(dailyPanel!).queryByText(dates[50])).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Rozana agla safha" }));
  expect(within(dailyPanel!).getAllByRole("row")).toHaveLength(12);
  expect(within(dailyPanel!).getByText(dates[50])).toBeInTheDocument();
  expect(within(dailyPanel!).getByText(dates[60])).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Rozana pichla safha" }));

  const qualityDailyHeading = screen.getByRole("heading", { name: "Rozana quality readings" });
  const qualityDailyTable = qualityDailyHeading.nextElementSibling?.querySelector("table");
  expect(qualityDailyTable).not.toBeNull();
  expect(within(qualityDailyTable as HTMLElement).getAllByRole("row")).toHaveLength(51);
  await user.click(screen.getByRole("button", { name: "Daily quality agla safha" }));
  expect(within(qualityDailyTable as HTMLElement).getAllByRole("row")).toHaveLength(12);
  expect(within(qualityDailyTable as HTMLElement).getByText(dates[60])).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Daily quality pichla safha" }));

  const qualityShiftHeading = screen.getByRole("heading", { name: "Shift-wise quality readings" });
  const qualityShiftTable = qualityShiftHeading.nextElementSibling?.querySelector("table");
  expect(qualityShiftTable).not.toBeNull();
  expect(within(qualityShiftTable as HTMLElement).getAllByRole("row")).toHaveLength(51);
  await user.click(screen.getByRole("button", { name: "Shift quality agla safha" }));
  expect(within(qualityShiftTable as HTMLElement).getAllByRole("row")).toHaveLength(51);
  await user.click(screen.getByRole("button", { name: "Shift quality agla safha" }));
  expect(within(qualityShiftTable as HTMLElement).getAllByRole("row")).toHaveLength(51);
  await user.click(screen.getByRole("button", { name: "Shift quality agla safha" }));
  expect(within(qualityShiftTable as HTMLElement).getAllByRole("row")).toHaveLength(34);
  expect(within(qualityShiftTable as HTMLElement).getAllByText(dates[60])).toHaveLength(3);
  await user.click(screen.getByRole("button", { name: "Shift quality pichla safha" }));

  const shiftPanel = screen.getByRole("heading", { name: "Shift-wise milk distribution" }).closest("section");
  expect(shiftPanel).not.toBeNull();
  expect(within(shiftPanel!).getAllByRole("row")).toHaveLength(51);
  await user.click(screen.getByRole("button", { name: "Shift agla safha" }));
  expect(within(shiftPanel!).getAllByRole("row")).toHaveLength(2);

  const holdPanel = screen.getByRole("heading", { name: "Milk hold" }).closest("section");
  expect(holdPanel).not.toBeNull();
  expect(within(holdPanel!).getAllByRole("row")).toHaveLength(51);
  await user.click(screen.getByRole("button", { name: "Milk hold agla safha" }));
  expect(within(holdPanel!).getAllByRole("row")).toHaveLength(2);

  const customerPanel = screen.getByRole("heading", { name: "Customer-wise sales aur baqaya" }).closest("section");
  expect(customerPanel).not.toBeNull();
  expect(within(customerPanel!).getAllByRole("row")).toHaveLength(51);
  await user.click(screen.getByRole("button", { name: "Customer agla safha" }));
  expect(within(customerPanel!).getAllByRole("row")).toHaveLength(2);

  await user.click(screen.getByRole("button", { name: "CSV download" }));
  await waitFor(() => expect(reportMocks.downloadFile).toHaveBeenCalledOnce());
  expect(reportMocks.downloadFile.mock.calls[0]?.[1]).toContain(dates[60]);
  expect(reportMocks.downloadFile.mock.calls[0]?.[1]).toContain("Buyer 51");

  await user.click(screen.getByRole("button", { name: "PDF download" }));
  await waitFor(() => expect(reportMocks.buildPdfReport).toHaveBeenCalledOnce());
  const sections = reportMocks.buildPdfReport.mock.calls[0]?.[1] as Array<{ title: string; columns: string[]; rows: unknown[]; orientation?: "landscape" }>;
  expect(sections.find((section) => section.title === "Daily milk balance")?.rows).toHaveLength(61);
  expect(sections.find((section) => section.title === "Daily allocation by use")?.rows).toHaveLength(61);
  expect(sections.find((section) => section.title === "Daily sales and collections")?.rows).toHaveLength(61);
  expect(sections.find((section) => section.title === "Shift milk balance")?.rows).toHaveLength(51);
  expect(sections.find((section) => section.title === "Shift allocation breakdown")?.rows).toHaveLength(51);
  expect(sections.find((section) => section.title === "Shift sales and collections")?.rows).toHaveLength(51);
  expect(Math.max(...sections.map((section) => section.columns.length))).toBe(9);
  expect(sections.find((section) => section.title === "Daily milk balance")?.orientation).toBe("landscape");
  expect(sections.flatMap((section) => section.columns)).toEqual(expect.arrayContaining([
    "opening_litres", "produced_litres", "available_litres", "khata_litres", "cash_litres", "free_litres",
    "farm_use_litres", "wasted_litres", "milk_hold_litres", "allocated_litres", "remaining_litres",
    "khata_delivery_amount", "company_bill_amount", "khata_amount", "cash_sale_amount", "total_sales_amount",
    "cash_received", "galla_cash_received",
  ]));
  expect(sections.some((section) => section.title === "Daily use details" || section.title === "Shift use details")).toBe(false);
  expect(sections.find((section) => section.title === "Milk hold (included in allocated; not sold or income)")?.rows).toHaveLength(51);
  expect(sections.find((section) => section.title === "Customer sales and outstanding")?.rows).toHaveLength(51);
  expect(sections.find((section) => section.title === "Milk quality")?.rows).toHaveLength(61);
  expect(sections.find((section) => section.title === "Milk quality by shift")?.rows).toHaveLength(183);

  const queryKey = ["milk-report", dates[0], "2026-10-16"] as const;
  const currentReport = client.getQueryData<{ withdrawals: unknown[] } & Record<string, unknown>>(queryKey);
  expect(currentReport?.withdrawals).toHaveLength(51);
  client.setQueryData(queryKey, { ...currentReport, withdrawals: currentReport!.withdrawals.slice(0, 10) });
  await waitFor(() => expect(within(holdPanel!).getAllByRole("row")).toHaveLength(11));
  expect(within(holdPanel!).getByText("A10")).toBeInTheDocument();
  expect(within(holdPanel!).queryByText("A51")).not.toBeInTheDocument();
});

it("waits for the database date bounds before enabling all-records period", async () => {
  reportMocks.loadMilkReportBounds.mockImplementationOnce(() => new Promise(() => {}));
  renderWithQuery(<MilkReport />);
  expect(screen.getByRole("button", { name: "Sab record" })).toBeDisabled();
  expect(screen.getByText("Sab records ki pehli tareekh load ho rahi hai…")).toBeInTheDocument();
});

it("requires a waste reason and saves corrections through the guarded database action", async () => {
  const user = userEvent.setup();
  renderWithQuery(<MilkReport />);
  const amount = await screen.findByRole("spinbutton", { name: "Shift ke baghair waste litre" });
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Waste ki wajah" })).toHaveValue("Balti gir gayi"));
  await user.clear(amount);
  await user.type(amount, "1.5");
  await user.clear(screen.getByRole("textbox", { name: "Waste ki wajah" }));
  await user.click(screen.getByRole("button", { name: "Waste save karein" }));
  expect(screen.getByRole("textbox", { name: "Waste ki wajah" })).toHaveValue("");
  expect(await screen.findByText(/Entry save nahi hui:/)).toHaveTextContent("kam az kam 3 harf");
  expect(reportMocks.saveMilkDayWaste).not.toHaveBeenCalled();
  await user.type(screen.getByRole("textbox", { name: "Waste ki wajah" }), "Do balti gir gayin");
  await user.click(screen.getByRole("button", { name: "Waste save karein" }));
  await waitFor(() => expect(reportMocks.saveMilkDayWaste).toHaveBeenCalledWith("2026-10-16", 1.5, "Do balti gir gayin"));
  expect(await screen.findByRole("status")).toHaveTextContent("Closing balance dobara calculate ho gaya");
});

it("explains and retries a farm-settings error before PDF export", async () => {
  const user = userEvent.setup();
  reportMocks.getSettings.mockRejectedValueOnce(new Error("failed to fetch"));
  renderWithQuery(<MilkReport />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Farm ki tafseel nahi mili: Internet nahi chal raha.");
  const download = screen.getByRole("button", { name: "PDF download" });
  expect(download).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Dobara koshish" }));
  await waitFor(() => expect(download).toBeEnabled());
});
