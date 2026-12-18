import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { farmMocks, renderWithQuery, supabaseMocks } from "./utils";

const mocks = vi.hoisted(() => ({
  loadAnimalReport: vi.fn(), loadAnimalHealthReportPage: vi.fn(), getSettings: vi.fn(),
  buildPdfReport: vi.fn(), downloadBlob: vi.fn(), sharePdfFile: vi.fn(),
}));

vi.mock("@/lib/animal-reports", async (original) => ({ ...(await original<typeof import("@/lib/animal-reports")>()), loadAnimalReport: mocks.loadAnimalReport }));
vi.mock("@/lib/mastitis", async (original) => ({ ...(await original<typeof import("@/lib/mastitis")>()), loadAnimalHealthReportPage: mocks.loadAnimalHealthReportPage }));
vi.mock("@/lib/settings", async (original) => ({ ...(await original<typeof import("@/lib/settings")>()), getSettings: mocks.getSettings }));
vi.mock("@/lib/export-data", async (original) => ({
  ...(await original<typeof import("@/lib/export-data")>()), buildPdfReport: mocks.buildPdfReport, downloadBlob: mocks.downloadBlob,
}));
vi.mock("@/lib/pdf-share", async (original) => ({ ...(await original<typeof import("@/lib/pdf-share")>()), sharePdfFile: mocks.sharePdfFile }));
vi.mock("@/lib/dates", async (original) => ({ ...(await original<typeof import("@/lib/dates")>()), todayPK: () => "2026-10-16" }));

import AnimalReportPage from "@/app/reports/animal/page";

const animal = { id: "animal-1", tag: "101", name: "Gauri", species: "cow", life_status: "active" };
const reportData = { summary: [{ label: "Janwar", value: "1" }], sections: [{
  title: "Janwaron ki fehrist", columns: ["tag", "name"], rows: [{ tag: "101", name: "Gauri" }],
}] };
const rpcResponse = (data: unknown, error: unknown = null) => {
  const response = Promise.resolve({ data, error });
  return Object.assign(response, { abortSignal: () => response });
};

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  farmMocks.canManageVeterinaryDetails.mockResolvedValue(true);
  const query = { select: vi.fn(), order: vi.fn(), range: vi.fn() };
  query.select.mockReturnValue(query);
  query.order.mockReturnValue(query);
  query.range.mockResolvedValue({ data: [animal], error: null });
  supabaseMocks.getSupabase.mockReturnValue({ from: vi.fn(() => query), rpc: vi.fn(() => rpcResponse(true)) });
  mocks.loadAnimalReport.mockResolvedValue(reportData);
  mocks.loadAnimalHealthReportPage.mockResolvedValue({ rows: [], totalRows: 0, totalCases: 0, totalQuarterRows: 0, animalsWithRepeat: 0, totalCost: 0 });
  mocks.getSettings.mockResolvedValue({ farm_name: "Saim Dairy Farm" });
  mocks.buildPdfReport.mockResolvedValue(new Uint8Array([1, 2, 3]));
  mocks.downloadBlob.mockReset();
  mocks.sharePdfFile.mockResolvedValue("shared");
});

it("shows all ten animal report types inside the existing report destination", async () => {
  renderWithQuery(<AnimalReportPage />);
  await screen.findByRole("heading", { name: "Janwaron ki fehrist" });
  expect(screen.getByRole("navigation", { name: "Animal report types" }).querySelectorAll("button")).toHaveLength(10);
  expect(screen.getByRole("button", { name: /Gaye ki report/ })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("link", { name: "Wapas" })).toHaveAttribute("href", "/reports");
});

it("prints every report row even when the on-screen table is paginated", async () => {
  const rows = Array.from({ length: 51 }, (_, index) => ({ tag: String(index + 1), name: `Animal ${index + 1}` }));
  mocks.loadAnimalReport.mockResolvedValueOnce({
    summary: [{ label: "Janwar", value: "51" }],
    sections: [{ title: "Janwaron ki fehrist", columns: ["tag", "name"], rows }],
  });

  renderWithQuery(<AnimalReportPage />);
  await screen.findByRole("heading", { name: "Janwaron ki fehrist" });

  const screenTable = screen.getByRole("table", { name: "Janwaron ki fehrist (screen)" });
  const printTable = screen.getByRole("table", { name: "Janwaron ki fehrist (print)" });
  expect(within(screenTable).getAllByRole("row")).toHaveLength(51);
  expect(within(printTable).getAllByRole("row")).toHaveLength(52);

  await userEvent.setup().click(screen.getByRole("button", { name: "Agla" }));
  expect(within(screenTable).getAllByRole("row")).toHaveLength(2);
  expect(within(printTable).getAllByRole("row")).toHaveLength(52);
});

it("applies animal and date filters to the selected milk report", async () => {
  const user = userEvent.setup();
  renderWithQuery(<AnimalReportPage />);
  await screen.findByRole("heading", { name: "Janwaron ki fehrist" });
  await user.click(screen.getByRole("button", { name: /Rozana aur maahana doodh/ }));
  await user.selectOptions(screen.getByRole("combobox", { name: "Animal report janwar" }), "animal-1");
  await user.type(screen.getByRole("searchbox", { name: "Animal report search" }), "101");
  await waitFor(() => expect(mocks.loadAnimalReport).toHaveBeenLastCalledWith("milk", {
    from: "2026-10-01", to: "2026-10-16", animalId: "animal-1", species: "all", search: "101",
  }, [animal]));
});

it("puts the chosen report, filters, and generation date into the PDF and supports native sharing", async () => {
  const user = userEvent.setup();
  renderWithQuery(<AnimalReportPage />);
  await screen.findByRole("heading", { name: "Janwaron ki fehrist" });
  await user.click(screen.getByRole("button", { name: "PDF download" }));
  await waitFor(() => expect(mocks.buildPdfReport).toHaveBeenCalledOnce());
  expect(mocks.buildPdfReport).toHaveBeenCalledWith("Tamam janwar", expect.arrayContaining([
    expect.objectContaining({ title: "Report ki tafseel", rows: expect.arrayContaining([
      expect.objectContaining({ detail: "PDF ki tareekh", value: "2026-10-16" }),
      expect.objectContaining({ detail: "Janwar", value: "Tamam janwar" }),
    ]) }),
    expect.objectContaining({ title: "Report ka khulasa", rows: [{ detail: "Janwar", value: "1" }] }),
    expect.objectContaining({ title: "Janwaron ki fehrist", rows: [{ tag: "101", name: "Gauri" }] }),
  ]), "Saim Dairy Farm");
  expect(mocks.downloadBlob).toHaveBeenCalledWith("animal-report-inventory.pdf", expect.any(Blob));

  await user.click(screen.getByRole("button", { name: "PDF share karein" }));
  await waitFor(() => expect(mocks.sharePdfFile).toHaveBeenCalledOnce());
  expect(await screen.findByRole("status")).toHaveTextContent("Share sheet khul gayi");
});

it("allows an empty report PDF and explains report query failures", async () => {
  const user = userEvent.setup();
  mocks.loadAnimalReport.mockResolvedValueOnce({ summary: [{ label: "Janwar", value: "0" }], sections: [{ title: "Empty", columns: ["tag"], rows: [] }] });
  renderWithQuery(<AnimalReportPage />);
  expect(await screen.findByText(/database mein koi record nahi mila/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "PDF download" })).toBeEnabled();
  mocks.loadAnimalReport.mockRejectedValueOnce(new Error("failed to fetch"));
  await user.click(screen.getByRole("button", { name: /Gaabhan janwar/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Animal Report nahi khuli");
});

it("exports every filtered health-report page with the same filters, order, and totals", async () => {
  const user = userEvent.setup();
  const rows = Array.from({ length: 251 }, (_, index) => ({
    row_id: `case-${index}`, report_date: "2026-10-15", tag: `QA-${index}`, animal_name: "Synthetic",
    species: "cow", event_type: "mastitis", title: "Mastitis case", quarter: "AB", cmt: "2",
    condition: "clinical", scope: "quarters", cost: 100, voided: false, version: 1,
  }));
  mocks.loadAnimalHealthReportPage.mockImplementation(async ({ page, pageSize: requestedPageSize }: { page: number; pageSize: number }) => ({
    rows: rows.slice(page * requestedPageSize, (page + 1) * requestedPageSize),
    totalRows: rows.length, totalCases: rows.length, totalQuarterRows: rows.length,
    animalsWithRepeat: 4, totalCost: 25_100,
  }));

  renderWithQuery(<AnimalReportPage />);
  await screen.findByRole("heading", { name: "Janwaron ki fehrist" });
  await user.click(screen.getByRole("button", { name: /Sehat, teekay aur ilaj/ }));
  const mastitisOnly = await screen.findByRole("checkbox", { name: "Sirf mastitis" });
  await user.click(mastitisOnly);
  await user.selectOptions(screen.getByRole("combobox", { name: "Health report quarter" }), "AB");
  await user.click(screen.getByRole("checkbox", { name: "Void bhi dikhayein" }));
  expect(await screen.findByText("251 rows · Safha 1 / 6")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "PDF download" }));
  await waitFor(() => expect(mocks.buildPdfReport).toHaveBeenCalled());
  expect(mocks.loadAnimalHealthReportPage).toHaveBeenCalledWith(expect.objectContaining({
    mastitisOnly: true, quarter: "AB", includeVoided: true, page: 1, pageSize: 250,
  }));
  const sections = mocks.buildPdfReport.mock.calls.at(-1)?.[1] as Array<{ title: string; columns: string[]; rows: Record<string, unknown>[] }>;
  const healthSections = sections.slice(2);
  expect(healthSections.map((section) => section.title)).toEqual([
    "Sehat aur mastitis case", "Case status, kharcha aur follow-up", "Vet ki clinical tafseel", "Dawa aur treatment",
  ]);
  expect(healthSections.every((section) => section.columns.length <= 9)).toBe(true);
  for (const section of healthSections) {
    expect(section.rows).toHaveLength(251);
    expect(section.rows[0]).toMatchObject({ report_date: "2026-10-15", tag: "QA-0", title: "Mastitis case" });
  }
  const allHealthColumns = new Set(healthSections.flatMap((section) => section.columns));
  expect([...allHealthColumns].sort()).toEqual([
    "report_date", "tag", "animal_name", "species", "event_type", "title", "quarter", "cmt", "condition",
    "scope", "voided", "version", "cost", "vet", "next_due_date", "symptoms", "diagnosis", "severity",
    "current_condition", "notes", "medicine", "medicine_type", "dosage", "route", "treatment_start_date", "treatment_end_date",
  ].sort());
  expect(healthSections[0].rows[0]).toMatchObject({ animal_name: "Synthetic", event_type: "Mastitis", quarter: "AB", cmt: "2", condition: "clinical" });
  expect(healthSections[1].rows[0]).toMatchObject({ scope: "Khaas quarter", voided: "Chaloo", version: "v1" });
  expect(sections[0].rows).toEqual(expect.arrayContaining([
    { detail: "Sirf Mastitis", value: "Haan" },
    { detail: "Quarter", value: "AB" },
    { detail: "Void cases", value: "Shamil" },
  ]));
});

it("prints all health-report pages rather than only the visible screen page", async () => {
  const user = userEvent.setup();
  const rows = Array.from({ length: 51 }, (_, index) => ({ row_id: `health-${index}`, tag: `QA-${index}`, event_type: "treatment" }));
  mocks.loadAnimalHealthReportPage.mockImplementation(async ({ page, pageSize: requestedPageSize }: { page: number; pageSize: number }) => ({
    rows: rows.slice(page * requestedPageSize, (page + 1) * requestedPageSize),
    totalRows: rows.length, totalCases: 0, totalQuarterRows: 0, animalsWithRepeat: 0, totalCost: 0,
  }));
  const print = vi.fn();
  vi.stubGlobal("print", print);
  renderWithQuery(<AnimalReportPage />);
  await screen.findByRole("heading", { name: "Janwaron ki fehrist" });
  await user.click(screen.getByRole("button", { name: /Sehat, teekay aur ilaj/ }));
  await screen.findByText("51 rows · Safha 1 / 2");
  await user.click(screen.getByRole("button", { name: "Print" }));
  await waitFor(() => expect(print).toHaveBeenCalledOnce());
  expect(mocks.loadAnimalHealthReportPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0, pageSize: 250 }));
  expect(within(screen.getByRole("table", { name: "Sehat, teekay aur mastitis cases (print)" })).getAllByRole("row")).toHaveLength(52);
});

it("shows a clear phone-safe limit before loading an oversized health report for print or PDF", async () => {
  const user = userEvent.setup();
  mocks.loadAnimalHealthReportPage.mockResolvedValue({
    rows: Array.from({ length: 50 }, (_, index) => ({ row_id: `health-${index}`, tag: `QA-${index}` })),
    totalRows: 2001, totalCases: 0, totalQuarterRows: 0, animalsWithRepeat: 0, totalCost: 0,
  });
  const print = vi.fn();
  vi.stubGlobal("print", print);
  renderWithQuery(<AnimalReportPage />);
  await screen.findByRole("heading", { name: "Janwaron ki fehrist" });
  await user.click(screen.getByRole("button", { name: /Sehat, teekay aur ilaj/ }));
  await screen.findByText("2,001 rows · Safha 1 / 41");
  await user.click(screen.getByRole("button", { name: "Print" }));
  expect(await screen.findByRole("status")).toHaveTextContent("2,000 tak rows chhantein");
  expect(print).not.toHaveBeenCalled();
  expect(mocks.loadAnimalHealthReportPage).toHaveBeenCalledOnce();
  await user.click(screen.getByRole("button", { name: "PDF download" }));
  expect(await screen.findByRole("status")).toHaveTextContent("2,000 tak rows chhantein");
  expect(mocks.buildPdfReport).not.toHaveBeenCalled();
});
