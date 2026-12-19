import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { fixtures, farmMocks, makeFarmData, renderWithQuery, supabaseMocks } from "./utils";
import FarmMilk from "@/components/FarmMilk";
import { AnimalManagement } from "@/components/AnimalManagement";
import { AnimalBreeding } from "@/components/AnimalBreeding";
import FarmAnimals from "@/components/FarmAnimals";
import StaffSalary from "@/components/StaffSalary";
import { todayPK } from "@/lib/dates";

const salaryMocks = vi.hoisted(() => ({ loadSalaryData: vi.fn(), recordSalaryPayment: vi.fn() }));
const animalRoute = vi.hoisted(() => ({ id: "" }));
const rpcResponse = (data: unknown, error: unknown = null) => {
  const response = Promise.resolve({ data, error });
  return Object.assign(response, { abortSignal: () => response });
};
vi.mock("@/lib/salary", async (original) => ({ ...(await original<typeof import("@/lib/salary")>()), ...salaryMocks }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(animalRoute.id ? `id=${animalRoute.id}` : "") }));
vi.mock("@/components/FarmObservances", () => ({ FarmObservances: () => null }));
vi.mock("@/components/AnimalFeeding", () => ({ AnimalFeeding: () => null }));
const cashSaleMocks = vi.hoisted(() => ({ recordCashSale: vi.fn(), cashSalesPage: vi.fn(), voidCashSale: vi.fn() }));
vi.mock("@/lib/milk-cash-sales", async (original) => ({ ...(await original<typeof import("@/lib/milk-cash-sales")>()), ...cashSaleMocks }));

beforeEach(() => {
  animalRoute.id = "";
  supabaseMocks.getSupabase.mockReturnValue({
    rpc: vi.fn((name: string) => rpcResponse(name === "khata_collection_summary" ? [{ received: 0, outstanding: 0, advance: 0 }] : true)),
  });
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData(), error: null });
  farmMocks.saveMilkEntry.mockResolvedValue("2026-10-16T12:00:00Z");
  cashSaleMocks.cashSalesPage.mockResolvedValue({ rows: [], total_count: 0 });
  cashSaleMocks.recordCashSale.mockResolvedValue({ sale_no: 7 });
  farmMocks.correctMilkEntry.mockResolvedValue("2026-10-16T12:00:01Z");
  farmMocks.closeAnimal.mockResolvedValue(undefined);
  salaryMocks.recordSalaryPayment.mockResolvedValue(undefined);
});

it("shows the replacement milk workspace, all five allocation choices, summaries and an empty activity state", async () => {
  renderWithQuery(<FarmMilk />);
  expect(screen.getByRole("heading", { name: "Milk Production Entry" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Milk Allocation / Usage" })).toBeVisible();
  expect(screen.getByRole("button", { name: /Save Production/ })).toBeDisabled();
  const qualityDetails = screen.getByText(/Doodh ki quality/).closest("details");
  expect(qualityDetails).not.toBeNull();
  expect(qualityDetails).not.toHaveAttribute("open");
  expect(screen.getByRole("alert")).toHaveTextContent("Kul doodh likhein");
  for (const label of ["Cash Sale", "Khata Sale", "Free / Khairat", "Farm / Home Use", "Wastage"]) {
    expect(screen.getByRole("button", { name: label })).toBeVisible();
  }
  expect(await screen.findByRole("heading", { name: "Milk Stock Summary" })).toBeVisible();
  expect(screen.getByRole("region", { name: "Recent Milk Activity" })).toHaveTextContent("Pehli entry save hone ke baad");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("saves production through the existing audited milk entry flow", async () => {
  const user = userEvent.setup();
  let completeSave: ((value: string) => void) | undefined;
  farmMocks.saveMilkEntry.mockImplementation(() => new Promise((resolve) => { completeSave = resolve; }));
  renderWithQuery(<FarmMilk />);
  await user.click(screen.getByRole("button", { name: /Total/ }));
  await user.type(screen.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" }), "12.5");
  await waitFor(() => expect(screen.getByRole("button", { name: /Save Production/ })).toBeEnabled());
  const productionForm = screen.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" }).closest("form")!;
  fireEvent.submit(productionForm);
  fireEvent.submit(productionForm);
  await waitFor(() => expect(farmMocks.saveMilkEntry).toHaveBeenCalledWith(expect.objectContaining({
    date: fixtures.today, shift: "morning", total: 12.5, mode: "total", deliveries: [], dispositions: [],
  })));
  expect(farmMocks.saveMilkEntry).toHaveBeenCalledOnce();
  completeSave?.("2026-10-16T12:00:00Z");
  await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" })).toHaveValue(12.5));
});

it("keeps the Khata receipt and selected sale form visible after the saved shift refreshes", async () => {
  const user = userEvent.setup();
  const previousVersion = "2026-10-16T12:00:00Z";
  const updatedVersion = "2026-10-16T12:00:02Z";
  const data = makeFarmData({
    customers: [{ ...fixtures.customer, name: "QA credit buyer", kind: "regular", active: true, opening_date: fixtures.today }],
    rates: [{ id: "rate-1", customer_id: fixtures.customer.id, rate: 100, effective_from: fixtures.today }],
    shifts: [{ id: "shift-1", milk_date: fixtures.today, shift: "morning", total_litres: 100, mode: "total", notes: null, updated_at: previousVersion }],
  });
  const shifts = data.shifts as Array<Record<string, unknown>>;
  farmMocks.useFarmData.mockImplementation(() => ({ data, error: null }));
  farmMocks.loadMilkDayDistribution.mockResolvedValue({ report_date: fixtures.today, opening_litres: 0, produced_litres: 100, available_litres: 100, khata_litres: 0, cash_litres: 0, free_litres: 0, farm_use_litres: 0, wasted_litres: 0, allocated_litres: 0, remaining_litres: 100, khata_amount: 0, cash_sale_amount: 0, cash_received: 0, shifts: [] });
  const receipt = { id: "receipt-1", customer_id: fixtures.customer.id, delivery_id: "delivery-1", sale_date: fixtures.today,
    payment_date: fixtures.today, method: "cash", litres: 1, rate: 100, bill: 100, received: 125,
    previous_outstanding: 0, previous_advance: 0, advance_adjusted: 0, outstanding: 0, advance_balance: 25,
    status: "advance", updated_at: updatedVersion };
  const balanceQuery = { select: () => balanceQuery, eq: () => balanceQuery, single: () => Promise.resolve({ data: { balance: 0 }, error: null }) };
  const rpc = vi.fn((name: string) => {
    if (name === "save_khata_milk_sale") {
      shifts[0] = { ...shifts[0], updated_at: updatedVersion };
      return rpcResponse(receipt);
    }
    return rpcResponse(name === "khata_collection_summary" ? [{ received: 0, outstanding: 0, advance: 0 }] : true);
  });
  supabaseMocks.getSupabase.mockReturnValue({
    from: () => balanceQuery,
    rpc,
  });

  const rendered = renderWithQuery(<FarmMilk />);
  const allocation = screen.getByRole("heading", { name: "Milk Allocation / Usage" }).closest("section")!;
  await user.click(within(allocation).getByRole("button", { name: /Khata Sale/ }));
  await user.type(within(allocation).getByRole("searchbox", { name: "Khata customer search" }), "QA credit buyer");
  await user.click(within(allocation).getByRole("option", { name: /QA credit buyer/ }));
  await user.type(within(allocation).getByRole("spinbutton", { name: "Khata quantity" }), "1");
  await user.type(within(allocation).getByRole("spinbutton", { name: "Amount received" }), "125");
  const save = within(allocation).getByRole("button", { name: /Save Allocation/ });
  await waitFor(() => expect(save).toBeEnabled());
  // happy-dom can mark decimal inputs with min=step=0.01 invalid even for whole numbers.
  save.closest("form")!.noValidate = true;
  await user.click(save);
  expect(rpc).toHaveBeenCalledWith("save_khata_milk_sale", expect.anything());

  const savedReceipt = await screen.findByRole("article", { name: "Khata sale receipt" });
  expect(savedReceipt).toHaveTextContent("Bill ada, advance baqi");
  expect(savedReceipt).toHaveTextContent("Rs 25");
  expect(within(allocation).getByRole("button", { name: /Khata Sale/ })).toHaveAttribute("aria-pressed", "true");
  expect(within(allocation).getByRole("status")).toHaveTextContent("Allocation save ho gayi");

  shifts[0] = { ...shifts[0], updated_at: "2026-10-16T12:00:04Z" };
  rendered.rerender(<FarmMilk />);
  expect(await screen.findByRole("article", { name: "Khata sale receipt" })).toBeVisible();
  const refreshedAllocation = screen.getByRole("heading", { name: "Milk Allocation / Usage" }).closest("section")!;
  expect(within(refreshedAllocation).getByRole("button", { name: /Khata Sale/ })).toHaveAttribute("aria-pressed", "true");
});

it("shows quality errors on the first bad field and keeps unusual readings when corrected", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmMilk />);
  await user.type(screen.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" }), "100");
  await user.click(screen.getByText(/Doodh ki quality/));
  const fat = screen.getByRole("textbox", { name: "Fat percent" });
  await user.type(fat, "abc");
  const form = fat.closest("form")!;
  fireEvent.submit(form);
  expect(await screen.findByRole("alert")).toHaveTextContent("Fat ka number theek likhein");
  expect(document.activeElement).toBe(fat);

  await user.clear(fat);
  await user.type(fat, "11");
  fireEvent.submit(form);
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("button", { name: "Durust karein" })).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Durust karein" }));
  await waitFor(() => expect(document.activeElement).toBe(fat));
  expect(fat).toHaveValue("11");
  expect(farmMocks.saveMilkEntry).not.toHaveBeenCalled();
  expect(screen.getAllByRole("button", { name: /Save Production/ })).toHaveLength(2);
});

it("shows saved quality chips, clears one reading, and resyncs when the saved version changes", async () => {
  const user = userEvent.setup();
  const shift = { id: "quality-shift", milk_date: fixtures.today, shift: "morning" as const, total_litres: 100, mode: "total" as const,
    notes: null, updated_at: "2026-10-16T12:00:00Z", fat_percent: 4.2, snf_percent: 8.5, lr: 28, temperature_c: 4 };
  let data: Record<string, unknown> = makeFarmData({ shifts: [shift] });
  farmMocks.useFarmData.mockImplementation(() => ({ data, error: null }));
  farmMocks.correctMilkEntry.mockImplementation(async () => {
    data = makeFarmData({ shifts: [{ ...shift, fat_percent: null, updated_at: "2026-10-16T12:00:02Z" }] });
    return "2026-10-16T12:00:02Z";
  });
  const { rerender } = renderWithQuery(<FarmMilk />);
  expect(screen.getByRole("navigation", { name: "Saved shift quality readings" })).toHaveTextContent("Fat 4.2% · SNF 8.5% · LR 28 · Temperature 4°C");
  const fat = screen.getByRole("textbox", { name: "Fat percent" });
  expect(fat).toHaveValue("4.2");
  await user.clear(fat);
  const form = fat.closest("form")!;
  fireEvent.submit(form);
  await user.type(await screen.findByRole("textbox", { name: "Tabdeeli ki wajah" }), "Dobara naap kar durust kiya");
  fireEvent.submit(form);
  await waitFor(() => expect(farmMocks.correctMilkEntry).toHaveBeenCalledWith(expect.objectContaining({
    quality: { fat_percent: null, snf_percent: 8.5, lr: 28, temperature_c: 4 }, clearQuality: ["fat_percent"],
  })));
  rerender(<FarmMilk />);
  expect(await screen.findByRole("textbox", { name: "Fat percent" })).toHaveValue("");
  expect(screen.getByRole("textbox", { name: "SNF percent" })).toHaveValue("8.5");
});

it("refreshes the correction version and quality fields after another device edits a shift", async () => {
  const user = userEvent.setup();
  const first = { id: "quality-shift", milk_date: fixtures.today, shift: "morning" as const, total_litres: 100, mode: "total" as const,
    notes: null, updated_at: "2026-10-16T12:00:00Z", fat_percent: 4.2, snf_percent: 8.5, lr: 28, temperature_c: 4 };
  let data: Record<string, unknown> = makeFarmData({ shifts: [first] });
  farmMocks.useFarmData.mockImplementation(() => ({ data, error: null }));
  const { rerender } = renderWithQuery(<FarmMilk />);
  const cashQuantity = screen.getByRole("textbox", { name: "Quantity (Litres)" });
  await user.type(cashQuantity, "2");
  data = makeFarmData({ shifts: [{ ...first, total_litres: 105, updated_at: "2026-10-16T12:05:00Z", fat_percent: 4.6, snf_percent: 8.7 }] });
  rerender(<FarmMilk />);

  expect(screen.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" })).toHaveValue(105);
  expect(screen.getByRole("textbox", { name: "Fat percent" })).toHaveValue("4.6");
  expect(screen.getByRole("textbox", { name: "SNF percent" })).toHaveValue("8.7");
  expect(screen.getByRole("textbox", { name: "Quantity (Litres)" })).toHaveValue("2");

  const total = screen.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" });
  await user.clear(total);
  await user.type(total, "110");
  const form = total.closest("form")!;
  fireEvent.submit(form);
  await user.type(await screen.findByRole("textbox", { name: "Tabdeeli ki wajah" }), "Dobara naap liya");
  fireEvent.submit(form);
  await waitFor(() => expect(farmMocks.correctMilkEntry).toHaveBeenCalledWith(expect.objectContaining({
    total: 110, expectedUpdatedAt: "2026-10-16T12:05:00Z", quality: { fat_percent: 4.6, snf_percent: 8.7, lr: 28, temperature_c: 4 },
  })));
});

it("offers a one-tap Per Animal switch when Total mode would hold the whole shift", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ milkWithdrawals: [{
    id: "hold-1", animal_id: fixtures.cow.id, starts_on: fixtures.today, until_date: "2026-10-18", voided_at: null,
  }] }), error: null });
  renderWithQuery(<FarmMilk />);

  expect(await screen.findByText(/Total mode mein is shift ki poori nayi production hold hogi/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Per Animal par jayein" }));
  expect(screen.getByRole("button", { name: "Per Animal" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("spinbutton", { name: "101 litres" })).toBeInTheDocument();
});

it("keeps the Per Animal list usable with 12 held animals and shows the latest hold date", async () => {
  const user = userEvent.setup();
  const animals = Array.from({ length: 12 }, (_, index) => ({
    ...fixtures.cow,
    id: `animal-${index + 1}`,
    tag: `A${index + 1}`,
    name: `Gaye A${index + 1}`,
  }));
  const milkWithdrawals = animals.map((animal, index) => ({
    id: `hold-${index + 1}`,
    animal_id: animal.id,
    starts_on: fixtures.today,
    until_date: `2026-10-${String(20 + index).padStart(2, "0")}`,
    voided_at: null,
  }));
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ animals, milkWithdrawals }), error: null });
  renderWithQuery(<FarmMilk />);

  expect(await screen.findByRole("status")).toHaveTextContent("Milk sale hold is active through 31 Oct");
  await user.click(screen.getByRole("button", { name: "Per Animal" }));

  expect(screen.getAllByRole("spinbutton", { name: /litres$/ })).toHaveLength(12);
  expect(screen.getByRole("spinbutton", { name: "A12 litres" })).toBeInTheDocument();
  expect(screen.getByText("Hold · 31 Oct tak")).toBeInTheDocument();
});

it("sends a treatment hold once when the owner submits twice and shows its pending state", async () => {
  animalRoute.id = fixtures.cow.id;
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData(), error: null });
  let finishSave: (() => void) | undefined;
  farmMocks.recordHealthEvent.mockImplementation(() => new Promise<void>((resolve) => { finishSave = resolve; }));
  renderWithQuery(<FarmAnimals />);
  await user.type(screen.getByLabelText("Entry ka naam"), "Vet treatment");
  await user.selectOptions(screen.getByLabelText("Health record type"), "treatment");
  await user.click(screen.getByRole("checkbox", { name: /Is janwar ka doodh kuch din/ }));
  fireEvent.change(screen.getByLabelText("Milk sale hold aakhri din"), { target: { value: "2026-10-18" } });
  const form = screen.getByRole("button", { name: "Health entry save" }).closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(farmMocks.recordHealthEvent).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Health entry save" })).toBeDisabled();
  finishSave?.();
  expect(await screen.findByRole("status")).toHaveTextContent("Health entry aur milk hold save ho gaye.");
  expect(farmMocks.recordHealthEvent).toHaveBeenCalledWith(expect.objectContaining({
    kind: "treatment", title: "Vet treatment", withdrawalStartsOn: fixtures.today, withdrawalUntil: "2026-10-18",
  }));
});

it("keeps treatment and hold fields after a save error and returns the button to ready", async () => {
  animalRoute.id = fixtures.cow.id;
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData(), error: null });
  farmMocks.recordHealthEvent.mockRejectedValueOnce(new Error("Failed to fetch"));
  renderWithQuery(<FarmAnimals />);
  await user.type(screen.getByLabelText("Entry ka naam"), "Vet treatment to retry");
  await user.selectOptions(screen.getByLabelText("Health record type"), "treatment");
  await user.click(screen.getByRole("checkbox", { name: /Is janwar ka doodh kuch din/ }));
  fireEvent.change(screen.getByLabelText("Milk sale hold aakhri din"), { target: { value: "2026-10-18" } });
  fireEvent.submit(screen.getByRole("button", { name: "Health entry save" }).closest("form")!);
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("Internet nahi chal raha");
  expect(screen.getByLabelText("Entry ka naam")).toHaveValue("Vet treatment to retry");
  expect(screen.getByLabelText("Milk sale hold aakhri din")).toHaveValue("2026-10-18");
  expect(screen.getByRole("checkbox", { name: /Is janwar ka doodh kuch din/ })).toBeChecked();
  expect(screen.getByRole("button", { name: "Health entry save" })).toBeEnabled();
  expect(farmMocks.recordHealthEvent).toHaveBeenCalledOnce();
});

it("keeps every category inline and saves a free allocation without changing the schema", async () => {
  const user = userEvent.setup();
  farmMocks.loadMilkDayDistribution.mockResolvedValue({
    report_date: fixtures.today, opening_litres: 50, produced_litres: 0, available_litres: 50,
    khata_litres: 0, cash_litres: 0, free_litres: 0, farm_use_litres: 0, wasted_litres: 0,
    allocated_litres: 0, remaining_litres: 50, khata_amount: 0, cash_sale_amount: 0, cash_received: 0, shifts: [],
  });
  renderWithQuery(<FarmMilk />);
  await user.click(screen.getByRole("button", { name: "Free / Khairat" }));
  await user.type(screen.getByRole("textbox", { name: "Free note" }), "Masjid ki madad");
  await user.type(screen.getByRole("spinbutton", { name: "Free quantity" }), "2.5");
  const save = screen.getByRole("button", { name: /Save Allocation/ });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.submit(save.closest("form")!);
  fireEvent.submit(save.closest("form")!);
  await waitFor(() => expect(farmMocks.saveMilkEntry.mock.calls.length + farmMocks.correctMilkEntry.mock.calls.length).toBe(1));
  const payload = farmMocks.saveMilkEntry.mock.calls[0]?.[0] ?? farmMocks.correctMilkEntry.mock.calls[0]?.[0];
  expect(payload).toEqual(expect.objectContaining({
    date: fixtures.today, shift: "morning", total: 0,
    dispositions: [expect.objectContaining({ disposition_type: "free", category: "charity", litres: 2.5, recipient: null, note: "Masjid ki madad" })],
  }));
  expect(farmMocks.saveMilkEntry).toHaveBeenCalledOnce();
});

it("uses decimal number inputs for every non-sale milk quantity", async () => {
  const user = userEvent.setup();
  renderWithQuery(<FarmMilk />);
  for (const [category, quantity] of [
    ["Free / Khairat", "Free quantity"],
    ["Farm / Home Use", "Home use quantity"],
    ["Wastage", "Wastage quantity"],
  ] as const) {
    await user.click(screen.getByRole("button", { name: category }));
    const input = screen.getByRole("spinbutton", { name: quantity });
    expect(input).toHaveAttribute("type", "number");
    expect(input).toHaveAttribute("inputmode", "decimal");
    expect(input).toHaveAttribute("min", "0.01");
  }
});

it("sums per-animal production in hundredths before saving", async () => {
  const user = userEvent.setup();
  const secondCow = { ...fixtures.cow, id: "animal-2", tag: "102", name: "Gaye 102" };
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ animals: [fixtures.cow, secondCow] }), error: null });
  renderWithQuery(<FarmMilk />);
  await user.click(screen.getByRole("button", { name: "Per Animal" }));
  await user.type(screen.getByRole("spinbutton", { name: "101 litres" }), "3.25");
  await user.type(screen.getByRole("spinbutton", { name: "102 litres" }), "4.05");
  const production = screen.getByRole("spinbutton", { name: "101 litres" }).closest("form")!;
  fireEvent.submit(production);
  await waitFor(() => expect(farmMocks.saveMilkEntry).toHaveBeenCalledWith(expect.objectContaining({
    total: 7.3, mode: "per_animal", animals: [
      { animal_id: fixtures.cow.id, litres: 3.25 }, { animal_id: secondCow.id, litres: 4.05 },
    ],
  })));
});

it("requires an audit reason before correcting saved production", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ shifts: [{ id: "shift-1", milk_date: fixtures.today,
    shift: "morning", total_litres: 10, mode: "total", notes: null, updated_at: "2026-10-16T12:00:00Z" }] }), error: null });
  renderWithQuery(<FarmMilk />);
  const total = screen.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" });
  await user.clear(total);
  await user.type(total, "11");
  fireEvent.submit(total.closest("form")!);
  expect(await screen.findByRole("alert")).toHaveTextContent("wajah likhein");
  await user.type(screen.getByRole("textbox", { name: "Tabdeeli ki wajah" }), "Dobara naap liya");
  fireEvent.submit(total.closest("form")!);
  await waitFor(() => expect(farmMocks.correctMilkEntry).toHaveBeenCalledWith(expect.objectContaining({
    total: 11, expectedUpdatedAt: "2026-10-16T12:00:00Z", reason: "Dobara naap liya",
  })));
  expect(farmMocks.saveMilkEntry).not.toHaveBeenCalled();
});

it("direct cash sale: settings rate, a typed total stays locked, and the receipt account is chosen (no customer needed)", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({
    settings: { default_milk_rate: 150.5 },
    accounts: [fixtures.account, { id: "bank-1", name: "JazzCash", kind: "bank", active: true, is_farm_cash: false, opening_date: "2025-01-01" }],
    shifts: [{ id: "shift-1", milk_date: fixtures.today, shift: "morning", total_litres: 50, mode: "total", notes: null, updated_at: "2026-10-16T12:00:00Z" }],
  }), error: null });
  renderWithQuery(<FarmMilk />);
  await user.type(screen.getByRole("textbox", { name: "Quantity (Litres)" }), "2");
  const rate = screen.getByRole("textbox", { name: "Rate per Litre (Rs.)" });
  const total = screen.getByRole("textbox", { name: "Total Amount (Rs.)" });
  expect(rate).toHaveValue("150.5");
  expect(total).toHaveValue("301.00");
  await user.clear(rate);
  await user.type(rate, "175");
  expect(total).toHaveValue("350.00");
  await user.clear(total);
  await user.type(total, "325.50");
  expect(screen.getByText(/Rs 24.50 kam · hisaab Rs 350.00/)).toBeInTheDocument();
  await user.clear(screen.getByRole("textbox", { name: "Quantity (Litres)" }));
  await user.type(screen.getByRole("textbox", { name: "Quantity (Litres)" }), "3");
  expect(total).toHaveValue("325.50"); // typed amount is not overwritten
  await user.selectOptions(screen.getByRole("combobox", { name: "Receiving Account" }), "bank-1");
  expect(screen.getByRole("combobox", { name: "Receiving Account" })).toHaveValue("bank-1");
});

it("saves a direct cash sale on an existing shift as its own record, without rewriting the shift or asking for an audit reason", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({
    settings: { default_milk_rate: 200 },
    shifts: [{ id: "shift-1", milk_date: fixtures.today, shift: "morning", total_litres: 257, mode: "total", notes: null, updated_at: "2026-10-16T12:00:00Z" }],
  }), error: null });
  farmMocks.loadMilkDayDistribution.mockResolvedValue({
    report_date: fixtures.today, opening_litres: 0, produced_litres: 257, available_litres: 257,
    khata_litres: 0, cash_litres: 10, free_litres: 0, farm_use_litres: 0, wasted_litres: 0,
    allocated_litres: 10, remaining_litres: 247, khata_amount: 0, cash_sale_amount: 2000, cash_received: 2000,
    shifts: [{ milk_shift: "morning", opening_litres: 0, produced_litres: 257, available_litres: 257, khata_litres: 0, cash_litres: 0, free_litres: 0, farm_use_litres: 0, wasted_litres: 0, allocated_litres: 0, remaining_litres: 247, khata_amount: 0, cash_sale_amount: 0, cash_received: 0 }] as never[],
  });
  renderWithQuery(<FarmMilk />);
  await screen.findByRole("heading", { name: "Milk Stock Summary" });
  const quantity = await screen.findByRole("textbox", { name: "Quantity (Litres)" });
  expect(quantity).toHaveValue("");
  await user.type(quantity, "30");
  expect(screen.getByRole("textbox", { name: "Total Amount (Rs.)" })).toHaveValue("6,000.00");
  const save = screen.getByRole("button", { name: /Save Cash Sale/ });
  await waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
  await waitFor(() => expect(cashSaleMocks.recordCashSale).toHaveBeenCalledWith(expect.objectContaining({
    date: fixtures.today, shift: "morning", litres: 30, rate: 200, finalAmount: 6000, accountId: fixtures.account.id, requestId: expect.any(String),
  })));
  expect(farmMocks.saveMilkEntry).not.toHaveBeenCalled();
  expect(farmMocks.correctMilkEntry).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox", { name: "Allocation correction reason" })).not.toBeInTheDocument();
});

it("blocks a direct cash sale above the shift's remaining chiller stock with a clear error", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({
    settings: { default_milk_rate: 200 },
    shifts: [{ id: "shift-1", milk_date: fixtures.today, shift: "morning", total_litres: 247, mode: "total", notes: null, updated_at: "2026-10-16T12:00:00Z" }],
  }), error: null });
  farmMocks.loadMilkDayDistribution.mockResolvedValue({
    report_date: fixtures.today, opening_litres: 0, produced_litres: 247, available_litres: 247,
    khata_litres: 0, cash_litres: 0, free_litres: 0, farm_use_litres: 0, wasted_litres: 0,
    allocated_litres: 0, remaining_litres: 247, khata_amount: 0, cash_sale_amount: 0, cash_received: 0,
    shifts: [{ milk_shift: "morning", opening_litres: 0, produced_litres: 247, available_litres: 247, khata_litres: 0, cash_litres: 0, free_litres: 0, farm_use_litres: 0, wasted_litres: 0, allocated_litres: 0, remaining_litres: 247, khata_amount: 0, cash_sale_amount: 0, cash_received: 0 }] as never[],
  });
  renderWithQuery(<FarmMilk />);
  await screen.findByRole("heading", { name: "Milk Stock Summary" });
  await user.type(await screen.findByRole("textbox", { name: "Quantity (Litres)" }), "300");
  expect(await screen.findByText(/Sirf 247(\.00)? L bacha hai/)).toBeVisible();
  expect(screen.getByRole("button", { name: /Save Cash Sale/ })).toBeDisabled();
  expect(cashSaleMocks.recordCashSale).not.toHaveBeenCalled();
});

it("confirms an animal sale before writing and refreshes all dependent views", async () => {
  const user = userEvent.setup();
  const { client } = renderWithQuery(<AnimalManagement animal={fixtures.cow as never} animals={[fixtures.cow] as never} accounts={[fixtures.account] as never} today={fixtures.today} />);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  await user.click(screen.getByRole("button", { name: /Farokht \/ wafat/ }));
  await user.type(screen.getByRole("spinbutton", { name: /Mili hui raqam/ }), "50000.01");
  await user.selectOptions(screen.getByRole("combobox", { name: /Raqam kis account/ }), fixtures.account.id);
  const saleForm = screen.getByRole("button", { name: "Farokht darj karein" }).closest("form")!;
  // happy-dom marks valid money values as stepMismatch when min and step are both 0.01.
  saleForm.noValidate = true;
  await user.click(screen.getByRole("button", { name: "Farokht darj karein" }));
  expect(farmMocks.closeAnimal).not.toHaveBeenCalled();
  const dialog = screen.getByRole("dialog", { name: /Farokht/ });
  await user.click(within(dialog).getByRole("button", { name: /Farokht/ }));
  await waitFor(() => expect(farmMocks.closeAnimal).toHaveBeenCalledOnce());
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["customer-report"] }, { throwOnError: true }));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["farm-data"] }, { throwOnError: true });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["galla"] }, { throwOnError: true });
});

it("confirms calving and ignores two fast confirmation taps", async () => {
  const user = userEvent.setup();
  const rpc = vi.fn().mockResolvedValue({ error: null });
  supabaseMocks.getSupabase.mockReturnValue({ rpc });
  const run = vi.fn(async (action: () => Promise<void>) => action());
  const record = { id: "service-1", animal_id: fixtures.cow.id, status: "pregnant", service_date: "2026-01-01",
    calving_due: fixtures.today, ultrasound_due: "2026-02-01", checkup_due: "2026-03-01", dry_off_due: "2026-08-01",
    semen_type: "normal", updated_at: "2026-01-01T00:00:00Z" };
  renderWithQuery(<AnimalBreeding animal={fixtures.cow as never} animals={[fixtures.cow] as never} records={[record] as never}
    calvings={[]} offspring={[]} today={fixtures.today} busy={false} run={run} />);
  await user.selectOptions(screen.getByRole("combobox", { name: /Jins \(zaroori\)/ }), "female");
  await user.click(screen.getByRole("button", { name: "Paidaish aur bachay save karein" }));
  expect(rpc).not.toHaveBeenCalled();
  const confirm = within(screen.getByRole("dialog", { name: /Paidaish/ })).getByRole("button", { name: /Paidaish/ });
  fireEvent.click(confirm); fireEvent.click(confirm);
  await waitFor(() => expect(rpc).toHaveBeenCalledOnce());
});

it("confirms salary payment and ignores two fast confirmation taps", async () => {
  const user = userEvent.setup();
  const today = todayPK();
  salaryMocks.loadSalaryData.mockResolvedValue({
    staff: [{ id: "staff-1", name: "Ismail", active: true, monthly_salary: 25000 }],
    periods: [{ id: "period-1", staff_id: "staff-1", salary_month: `${today.slice(0, 7)}-01`, agreed_amount: 25000 }],
    payments: [], accounts: [fixtures.account], categories: [{ id: "salary-category", name: "Tankhwah", active: true, is_salary: true, is_farm_cost: true }],
  });
  const { client } = renderWithQuery(<StaffSalary />);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  await screen.findByRole("button", { name: "Tankhwah save karein" });
  await user.selectOptions(screen.getByRole("combobox", { name: /Paisa kis account/ }), fixtures.account.id);
  await user.type(screen.getByRole("spinbutton", { name: /Adaigi ki raqam/ }), "5000.01");
  const payForm = screen.getByRole("button", { name: "Tankhwah save karein" }).closest("form")!;
  payForm.noValidate = true;
  await user.click(screen.getByRole("button", { name: "Tankhwah save karein" }));
  expect(salaryMocks.recordSalaryPayment).not.toHaveBeenCalled();
  const confirm = within(screen.getByRole("dialog", { name: /Tankhwah/ })).getByRole("button", { name: /Tankhwah/ });
  fireEvent.click(confirm); fireEvent.click(confirm);
  await waitFor(() => expect(salaryMocks.recordSalaryPayment).toHaveBeenCalledOnce());
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["customer-report"] }, { throwOnError: true }));
});

it("excludes sold and dead animals from active species filters", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ animals: [fixtures.cow,
    { ...fixtures.cow, id: "sold-1", tag: "SOLD", name: "Sold cow", life_status: "sold" },
    { ...fixtures.cow, id: "dead-1", tag: "DEAD", name: "Dead buffalo", species: "buffalo", life_status: "dead" },
  ] }), error: null });
  renderWithQuery(<FarmAnimals />);
  await user.click(screen.getByRole("button", { name: "Gayein" }));
  expect(screen.queryByText("Sold cow")).not.toBeInTheDocument();
  expect(screen.queryByText("Dead buffalo")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Bhainsein" }));
  expect(screen.queryByText("Sold cow")).not.toBeInTheDocument();
  expect(screen.queryByText("Dead buffalo")).not.toBeInTheDocument();
});
