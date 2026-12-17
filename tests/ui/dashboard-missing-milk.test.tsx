import { screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { fixtures, farmMocks, makeFarmData, renderWithQuery } from "./utils";
import FarmDashboard from "@/components/FarmDashboard";

vi.mock("@/components/FarmObservances", () => ({ FarmObservances: () => null }));
vi.mock("@/lib/farm-inventory", async (original) => ({
  ...(await original<typeof import("@/lib/farm-inventory")>()),
  getInventoryAlerts: vi.fn(() => Promise.resolve([])),
  getInventoryStock: vi.fn(() => Promise.resolve([])),
}));
vi.mock("@/lib/farm-dashboard", () => ({ loadDashboardTransactions: vi.fn(() => Promise.resolve([])) }));
vi.mock("@/lib/reporting", () => ({ loadMilkReportDistributionDaily: vi.fn(() => Promise.resolve([])) }));
vi.mock("@/lib/financial-report", () => ({ loadFinancialTrends: vi.fn(() => Promise.resolve([])) }));
vi.mock("@/lib/month-close", async (original) => ({ ...(await original<typeof import("@/lib/month-close")>()),
  shouldRemindCloseMonth: () => false,
}));

const base = { settings: { owner_name: "Maalik", go_live_date: "2026-10-01" }, alerts: [],
  monthlyPnl: [], expenses: [], categories: [], companyBills: [], otherIncome: [], deliveries: [], animalStatus: [] };

it("shows expected milk entries as pending when today's records are missing", () => {
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ ...base, shifts: [
    { id: "yesterday", milk_date: "2026-10-15", shift: "morning", total_litres: 10 },
  ] }), error: null });
  renderWithQuery(<FarmDashboard />);
  expect(screen.getByText("Aaj ka doodh abhi nahi likha")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "Doodh likhein" })[0]).toHaveAttribute("href", "/doodh");
  expect(screen.getByText("Today's Pending Tasks")).toBeInTheDocument();
});

it("marks configured milk shifts complete when zero litre entries were recorded", () => {
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ ...base, milkShiftConfig: [{ effective_from: "2026-10-16", noon_enabled: false }], shifts: [
    { id: "morning", milk_date: "2026-10-16", shift: "morning", total_litres: 0 },
    { id: "evening", milk_date: "2026-10-16", shift: "evening", total_litres: 0 },
    { id: "yesterday", milk_date: "2026-10-15", shift: "morning", total_litres: 10 },
    { id: "yesterday-evening", milk_date: "2026-10-15", shift: "evening", total_litres: 0 },
  ] }), error: null });
  renderWithQuery(<FarmDashboard />);
  expect(screen.getByText("Aaj ki tamam expected milk entries darj hain.")).toBeInTheDocument();
  expect(screen.queryByText("Aaj ka doodh abhi nahi likha")).not.toBeInTheDocument();
});

it("shows yesterday's carried milk as chiller stock, separate from income", async () => {
  farmMocks.loadMilkDayDistribution.mockResolvedValueOnce({
    report_date: "2026-10-16", opening_litres: 4219, produced_litres: 500, available_litres: 4719,
    khata_litres: 0, cash_litres: 0, free_litres: 0, farm_use_litres: 0, wasted_litres: 0,
    allocated_litres: 0, remaining_litres: 4719, khata_amount: 0, cash_sale_amount: 0, cash_received: 0, shifts: [],
  });
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ ...base, shifts: [
    { id: "morning", milk_date: "2026-10-16", shift: "morning", total_litres: 500 },
  ] }), error: null });
  renderWithQuery(<FarmDashboard />);
  expect(await screen.findByText("Chiller ka pichla doodh (income nahi)")).toBeVisible();
  expect(screen.getByText("4,219 L")).toBeVisible();
  const milkSummary = screen.getByRole("region", { name: "Aaj ke doodh ka hisaab" });
  expect(within(milkSummary).getByText("Chiller mein baqi")).toBeVisible();
  expect(within(milkSummary).getAllByText("4,719 L")).toHaveLength(2);
  expect(within(milkSummary).getByText("+")).toBeInTheDocument();
  expect(within(milkSummary).getAllByText("=")).toHaveLength(2);
  expect(within(milkSummary).getByText("−")).toBeInTheDocument();
  expect(within(milkSummary).getByText("4,219 L + 500 L = 4,719 L, minus 0 L = 4,719 L chiller mein baqi")).toHaveClass("sr-only");
});

it("shows today's held animals on Home and warns on the last hold day", async () => {
  farmMocks.loadMilkWithdrawalOverview.mockResolvedValueOnce([
    { animal_id: "animal-1", tag: "101", name: "Gaye 101", withdrawal_until: fixtures.today },
  ]);
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ ...base }), error: null });
  renderWithQuery(<FarmDashboard />);

  const alert = await screen.findByRole("region", { name: "Aaj doodh hold par janwar" });
  expect(alert).toHaveTextContent("Aaj 1 janwar doodh hold par");
  expect(alert).toHaveTextContent("101: kal se doodh bech sakte hain");
  expect(within(alert).getByRole("link")).toHaveAttribute("href", "/doodh");
});

it("keeps Home usable when the milk-hold overview cannot load", async () => {
  farmMocks.loadMilkWithdrawalOverview.mockRejectedValueOnce(new Error("offline"));
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ ...base }), error: null });
  renderWithQuery(<FarmDashboard />);

  expect(await screen.findByRole("heading", { name: /Assalam o Alaikum/ })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Aaj doodh hold par janwar" })).not.toBeInTheDocument();
});
