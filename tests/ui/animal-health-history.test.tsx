import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { farmMocks, renderWithQuery, supabaseMocks } from "./utils";
import { AnimalHealthHistory } from "@/components/AnimalHealthHistory";
import { FarmAccessProvider, type FarmAccess } from "@/lib/farm-access";
import type { HealthEvent } from "@/lib/farm-data";

const rpcResponse = (data: unknown, error: unknown = null) => {
  const response = Promise.resolve({ data, error });
  return Object.assign(response, { abortSignal: () => response });
};

const event = (overrides: Partial<HealthEvent> = {}): HealthEvent => ({
  id: "health-1", animal_id: "animal-1", event_date: "2026-10-20", kind: "treatment", title: "Vet visit",
  medicine: null, vet: null, notes: null, cost: 300, next_due_date: null, expense_id: "expense-1", created_at: "2026-10-20T10:00:00Z",
  is_mastitis_case: false,
  symptoms: "Limping", diagnosis: "Hoof check by vet", severity: "moderate", current_condition: "Recovering",
  medicine_type: "Topical", dosage: "Vet recorded dose", route: "Topical", treatment_start_date: "2026-10-20", treatment_end_date: null,
  ...overrides,
});

beforeEach(() => {
  farmMocks.canManageVeterinaryDetails.mockResolvedValue(true);
  supabaseMocks.getSupabase.mockReturnValue({
    rpc: vi.fn((name: string) => rpcResponse(name === "can_manage_veterinary_details" ? true : [])),
  } as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

it("shows accessible Sehat tabs, supports keyboard navigation, and follows browser history", async () => {
  vi.stubEnv("NEXT_PUBLIC_SHOW_UPCOMING_SEHAT", "true");
  const user = userEvent.setup();
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);

  const tablist = await screen.findByRole("tablist", { name: "Sehat ke sections" });
  const ilaj = screen.getByRole("tab", { name: "Ilaj aur milk hold" });
  const vaccination = screen.getByRole("tab", { name: "Vaccination" });
  const mastitis = await screen.findByRole("tab", { name: "Mastitis" });
  expect(tablist).toBeInTheDocument();
  expect(ilaj).toHaveAttribute("aria-selected", "true");
  expect(ilaj).toHaveAttribute("tabindex", "0");

  ilaj.focus();
  fireEvent.keyDown(ilaj, { key: "ArrowRight" });
  expect(vaccination).toHaveFocus();
  expect(vaccination).toHaveAttribute("aria-selected", "true");
  expect(new URL(window.location.href).searchParams.get("sehat")).toBe("vaccination");

  fireEvent.keyDown(vaccination, { key: "ArrowRight" });
  expect(mastitis).toHaveFocus();
  fireEvent.keyDown(mastitis, { key: "Home" });
  expect(ilaj).toHaveFocus();
  fireEvent.keyDown(ilaj, { key: "End" });
  expect(mastitis).toHaveFocus();
  fireEvent.keyDown(mastitis, { key: "ArrowLeft" });
  expect(vaccination).toHaveFocus();

  await user.click(mastitis);
  expect(new URL(window.location.href).searchParams.get("sehat")).toBe("mastitis");
  window.history.replaceState(null, "", "/janwar/?id=animal-1&sehat=vaccination");
  fireEvent(window, new PopStateEvent("popstate"));
  await waitFor(() => expect(vaccination).toHaveAttribute("aria-selected", "true"));
});

it("opens direct Sehat links, remembers the last tab, and falls back safely for unknown values", async () => {
  vi.stubEnv("NEXT_PUBLIC_SHOW_UPCOMING_SEHAT", "true");
  window.history.replaceState(null, "", "/janwar/?id=animal-1&sehat=mastitis");
  const first = renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);
  await waitFor(() => expect(screen.getByRole("tab", { name: "Mastitis" })).toHaveAttribute("aria-selected", "true"));
  first.unmount();

  window.history.replaceState(null, "", "/janwar/?id=animal-1");
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);
  await waitFor(() => expect(screen.getByRole("tab", { name: "Mastitis" })).toHaveAttribute("aria-selected", "true"));
  expect(new URL(window.location.href).searchParams.get("sehat")).toBe("mastitis");

  cleanup();
  window.history.replaceState(null, "", "/janwar/?id=animal-1&sehat=unknown");
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);
  await waitFor(() => {
    expect(screen.getByRole("tab", { name: "Ilaj aur milk hold" })).toHaveAttribute("aria-selected", "true");
    expect(new URL(window.location.href).searchParams.get("sehat")).toBe("ilaj");
  });
});

it("keeps Mastitis visible to the owner while Vaccination stays hidden when the feature flag is off", async () => {
  vi.stubEnv("NEXT_PUBLIC_SHOW_UPCOMING_SEHAT", "false");
  window.history.replaceState(null, "", "/janwar/?id=animal-1&sehat=vaccination");
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);

  await screen.findByText("Recorded medical total: Rs 0");
  expect(await screen.findByRole("tab", { name: "Mastitis" })).toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: "Vaccination" })).not.toBeInTheDocument();
  expect(screen.queryByText("Vaccine ka schedule")).not.toBeInTheDocument();
  expect(new URL(window.location.href).searchParams.get("sehat")).toBe("ilaj");
});

it("hides Mastitis from worker roles even when their animal module is visible", async () => {
  vi.stubEnv("NEXT_PUBLIC_SHOW_UPCOMING_SEHAT", "false");
  window.history.replaceState(null, "", "/janwar/?id=animal-1&sehat=mastitis");
  const workerAccess: FarmAccess = {
    role: "assistant", permissions: { "animals.view": true, "animals.edit": true },
    memberId: "worker-1", name: "QA worker", photoPath: null, mustChangePin: false,
  };
  farmMocks.canManageVeterinaryDetails.mockResolvedValue(false);
  renderWithQuery(<FarmAccessProvider access={workerAccess}>
    <AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />
  </FarmAccessProvider>, undefined, false);

  await screen.findByText("Recorded medical total: Rs 0");
  expect(screen.queryByRole("tab", { name: "Mastitis" })).not.toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: "Vaccination" })).not.toBeInTheDocument();
  expect(new URL(window.location.href).searchParams.get("sehat")).toBe("ilaj");
});

it("keeps tab navigation usable when browser storage is blocked", async () => {
  vi.stubEnv("NEXT_PUBLIC_SHOW_UPCOMING_SEHAT", "true");
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage is blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage is blocked"); });
  const user = userEvent.setup();
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);

  await user.click(await screen.findByRole("tab", { name: "Mastitis" }));
  expect(screen.getByRole("tab", { name: "Mastitis" })).toHaveAttribute("aria-selected", "true");
});

it("shows existing vaccine history read-only and an empty shell without fake actions", async () => {
  vi.stubEnv("NEXT_PUBLIC_SHOW_UPCOMING_SEHAT", "true");
  const user = userEvent.setup();
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);
  await user.click(await screen.findByRole("tab", { name: "Vaccination" }));
  const emptyPanel = screen.getByRole("tabpanel", { name: "Vaccination" });
  expect(emptyPanel).toHaveTextContent("Vaccine aur booster plan jald.");
  expect(emptyPanel.querySelectorAll("button, input, form, select, textarea, a")).toHaveLength(0);

  cleanup();
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[
    event({ id: "vaccine-1", kind: "vaccine", title: "FMD vaccine", event_date: "2026-10-19", medicine: "Batch 4", next_due_date: "2027-04-19" }),
    event({ id: "treatment-1", kind: "treatment", title: "Vet visit" }),
  ]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);
  await user.click(await screen.findByRole("tab", { name: "Vaccination" }));
  const vaccinePanel = screen.getByRole("tabpanel", { name: "Vaccination" });
  expect(vaccinePanel).toHaveTextContent("FMD vaccine");
  expect(vaccinePanel).toHaveTextContent("Batch 4");
  expect(vaccinePanel).toHaveTextContent("Agli due tareekh");
  expect(vaccinePanel).not.toHaveTextContent("Vet visit");
  expect(vaccinePanel.querySelectorAll("button, input, form, select, textarea")).toHaveLength(0);
  expect(within(vaccinePanel).getByRole("link", { name: "Nayi vaccine entry → Ilaj aur milk hold" })).toHaveAttribute("href", "/janwar/?id=animal-1&sehat=ilaj");
});

it("keeps an unsaved treatment draft while switching away and back", async () => {
  vi.stubEnv("NEXT_PUBLIC_SHOW_UPCOMING_SEHAT", "true");
  const user = userEvent.setup();
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active busy={false} run={async (task) => task()} />);

  const title = await screen.findByLabelText("Entry ka naam");
  await user.type(title, "Recorded draft");
  await user.click(screen.getByRole("tab", { name: "Mastitis" }));
  const mastitisPanel = screen.getByRole("tabpanel", { name: "Mastitis" });
  expect(mastitisPanel.querySelector("[role=dialog]")).not.toBeInTheDocument();
  expect(within(mastitisPanel).queryByLabelText("Entry ka naam")).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "Ilaj aur milk hold" }));
  expect(screen.getByLabelText("Entry ka naam")).toHaveValue("Recorded draft");
});

it("filters vaccine/deworming records and shows the full veterinary history and recorded cost total", async () => {
  const user = userEvent.setup();
  const run = vi.fn(async (task: () => Promise<void>) => task());
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[
    event(), event({ id: "vaccine-1", kind: "vaccine", title: "FMD vaccine", event_date: "2026-10-19", cost: 50 }),
    event({ id: "deworm-1", kind: "deworming", title: "Deworming", event_date: "2026-10-18", cost: 0 }),
  ]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={run} />);

  expect(screen.getByText("Recorded medical total: Rs 350")).toBeInTheDocument();
  expect(await screen.findAllByRole("button", { name: "Private file upload" })).toHaveLength(3);
  expect(screen.getAllByRole("button", { name: "Private file upload" })[0]).toHaveClass("min-h-11");
  expect(screen.getByRole("button", { name: "Vaccines" })).toHaveClass("min-h-11");
  expect(screen.getByRole("button", { name: "Deworming" })).toHaveClass("min-h-11");
  expect(screen.getAllByText(/Symptoms: Limping/)).toHaveLength(3);
  expect(screen.getAllByText(/Vet ki tashkhees: Hoof check by vet/)).toHaveLength(3);
  await user.click(screen.getByRole("button", { name: "Vaccines" }));
  expect(screen.getByText("FMD vaccine")).toBeInTheDocument();
  expect(screen.queryByText("Vet visit")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Deworming" }));
  expect(screen.getByText("Deworming", { selector: "strong" })).toBeInTheDocument();
});

it("keeps private attachment open, refresh, and download controls at least 44px tall", async () => {
  const user = userEvent.setup();
  const createSignedUrl = vi.fn().mockResolvedValue({ data: { signedUrl: "https://example.test/private-file" }, error: null });
  supabaseMocks.getSupabase.mockReturnValue({
    rpc: vi.fn(() => rpcResponse(true)),
    storage: { from: vi.fn(() => ({ createSignedUrl })) },
  } as never);
  const attachment = {
    id: "attachment-1", health_event_id: "health-1", storage_path: "health-1/11111111-1111-4111-8111-111111111111.pdf",
    file_name: "vet-report.pdf", content_type: "application/pdf", size_bytes: 1024, created_at: "2026-10-20T10:00:00Z",
  };
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[event()]} attachments={[attachment]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={async (task) => task()} />);

  const openButton = await screen.findByRole("button", { name: "Private file dekhein" });
  expect(openButton).toHaveClass("min-h-11");
  await user.click(openButton);
  expect(await screen.findByRole("link", { name: "File download karein" })).toHaveClass("min-h-11");
  const refreshButton = screen.getByRole("button", { name: "Naya private link" });
  expect(refreshButton).toHaveClass("min-h-11");
  expect(createSignedUrl).toHaveBeenCalledOnce();
  await user.click(refreshButton);
  await waitFor(() => expect(createSignedUrl).toHaveBeenCalledTimes(2));
});

it("keeps milk-hold controls for vaccine and deworming, clears them for checkups, and fills quick dates", async () => {
  const user = userEvent.setup();
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active busy={false} run={async (task) => task()} />);

  const kind = screen.getByLabelText("Health record type");
  const hold = await screen.findByRole("checkbox", { name: /Is janwar ka doodh kuch din/ });
  expect(kind).toHaveValue("vaccine");
  await user.click(hold);
  const until = screen.getByLabelText("Milk sale hold aakhri din");
  for (const [days, expected] of [[3, "2026-10-23"], [5, "2026-10-25"], [7, "2026-10-27"], [14, "2026-11-03"], [21, "2026-11-10"], [28, "2026-11-17"]] as const) {
    await user.click(screen.getByRole("button", { name: `+${days} din` }));
    expect(until).toHaveValue(expected);
  }

  await user.selectOptions(kind, "deworming");
  expect(screen.getByRole("checkbox", { name: /Is janwar ka doodh kuch din/ })).toBeChecked();
  await user.selectOptions(kind, "checkup");
  expect(screen.queryByRole("checkbox", { name: /Is janwar ka doodh kuch din/ })).not.toBeInTheDocument();
  await user.selectOptions(kind, "deworming");
  expect(screen.getByRole("checkbox", { name: /Is janwar ka doodh kuch din/ })).not.toBeChecked();
});

it("records optional vet details and one linked health expense through the atomic RPC", async () => {
  const user = userEvent.setup();
  farmMocks.recordHealthEvent.mockReset().mockResolvedValue(undefined);
  const run = vi.fn(async (task: () => Promise<void>) => task());
  const categories = [{ id: "vet-category", name: "Dawai / vet", is_farm_cost: true, is_salary: false, active: true, sort_order: 1 }];
  const accounts = [{ id: "cash", name: "Farm galla", kind: "cash", is_farm_cash: true, active: true, opening_date: "2026-01-01" }];
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={categories} accounts={accounts} today="2026-10-20" active busy={false} run={run} />);

  await user.type(screen.getByLabelText("Entry ka naam"), "FMD vaccine");
  await user.selectOptions(screen.getByLabelText("Health record type"), "vaccine");
  await user.type(screen.getByLabelText("Symptoms / nishaniyan"), "No symptoms recorded");
  await user.type(screen.getByLabelText("Vet ki likhi tashkhees"), "No diagnosis recorded");
  await user.selectOptions(screen.getByLabelText("Shiddat (optional)"), "mild");
  await user.type(screen.getByLabelText("Medicine / vaccine product"), "FMD vaccine batch 4");
  await user.type(screen.getByLabelText("Dose"), "Recorded from vet note");
  await user.type(screen.getByLabelText("Veterinarian"), "Dr. Farm");
  await user.type(screen.getByLabelText("Kharcha Rs"), "250.50");
  await user.selectOptions(screen.getByLabelText("Kharcha category"), "vet-category");
  await user.selectOptions(screen.getByLabelText("Kharcha account"), "cash");
  await user.type(screen.getByLabelText("Notes"), "Owner-entered notes");
  fireEvent.submit(screen.getByRole("button", { name: "Health entry save" }).closest("form")!);

  await waitFor(() => expect(farmMocks.recordHealthEvent).toHaveBeenCalledWith({
    animalId: "animal-1", date: "2026-10-20", kind: "vaccine", title: "FMD vaccine", cost: 250.5,
    nextDueDate: null, categoryId: "vet-category", accountId: "cash", medicine: "FMD vaccine batch 4", veterinarian: "Dr. Farm",
    notes: "Owner-entered notes", symptoms: "No symptoms recorded", diagnosis: "No diagnosis recorded", severity: "mild",
    currentCondition: null, medicineType: null, dosage: "Recorded from vet note", route: null,
    treatmentStartDate: null, treatmentEndDate: null, withdrawalStartsOn: null, withdrawalUntil: null,
  }));
  expect(run).toHaveBeenCalledTimes(1);
});

it("lets an editor save the shared health event while hiding private clinical fields", async () => {
  const user = userEvent.setup();
  farmMocks.canManageVeterinaryDetails.mockResolvedValue(false);
  farmMocks.recordHealthEvent.mockReset().mockResolvedValue(undefined);
  const run = vi.fn(async (task: () => Promise<void>) => task());
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[event()]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active busy={false} run={run} />, undefined, false);

  expect(await screen.findByText(/Private tashkhees, dose aur prescription\/report sirf farm malik dekh sakta hai/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Symptoms / nishaniyan")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Private file upload" })).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("Health record type"), "treatment");
  expect(screen.queryByRole("checkbox", { name: /Is janwar ka doodh kuch din/ })).not.toBeInTheDocument();
  expect(screen.getByText("Milk withdrawal sirf farm malik darj ya durust kar sakta hai.")).toBeInTheDocument();
  await user.type(screen.getByLabelText("Entry ka naam"), "FMD vaccination");
  await user.type(screen.getByLabelText("Medicine / vaccine product"), "Vaccine batch 4");
  await user.type(screen.getByLabelText("Veterinarian"), "Dr. Farm");
  await user.type(screen.getByLabelText("Notes"), "Routine vaccination");
  fireEvent.submit(screen.getByRole("button", { name: "Health entry save" }).closest("form")!);

  await waitFor(() => expect(farmMocks.recordHealthEvent).toHaveBeenCalledWith(expect.objectContaining({
    animalId: "animal-1", title: "FMD vaccination", medicine: "Vaccine batch 4", veterinarian: "Dr. Farm",
    notes: "Routine vaccination", symptoms: null, diagnosis: null, severity: null, currentCondition: null,
    medicineType: null, dosage: null, route: null, treatmentStartDate: null, treatmentEndDate: null,
    withdrawalStartsOn: null, withdrawalUntil: null,
  })));
  expect(run).toHaveBeenCalledOnce();
});

it("saves veterinarian-entered milk withdrawal dates with a treatment", async () => {
  const user = userEvent.setup();
  farmMocks.recordHealthEvent.mockReset().mockResolvedValue(undefined);
  const run = vi.fn(async (task: () => Promise<void>) => task());
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active busy={false} run={run} />);

  await user.type(screen.getByLabelText("Entry ka naam"), "Vet recorded treatment");
  await user.selectOptions(screen.getByLabelText("Health record type"), "treatment");
  await user.click(screen.getByRole("checkbox", { name: /Is janwar ka doodh kuch din/ }));
  expect(screen.getByLabelText("Hold shuru")).toHaveAttribute("min", "2026-10-20");
  expect(screen.getByLabelText("Hold shuru")).toHaveAttribute("max", "2026-10-20");
  expect(screen.getByLabelText("Milk sale hold aakhri din")).toBeRequired();
  expect(screen.getByLabelText("Milk sale hold aakhri din")).toHaveAttribute("max", "2036-10-17");
  fireEvent.change(screen.getByLabelText("Milk sale hold aakhri din"), { target: { value: "2026-10-23" } });
  fireEvent.submit(screen.getByRole("button", { name: "Health entry save" }).closest("form")!);

  await waitFor(() => expect(farmMocks.recordHealthEvent).toHaveBeenCalledWith(expect.objectContaining({
    animalId: "animal-1", kind: "treatment", title: "Vet recorded treatment",
    withdrawalStartsOn: "2026-10-20", withdrawalUntil: "2026-10-23",
  })));
});

it("requires an end date, rejects future or too-long holds, and removes the control for checkups", async () => {
  const user = userEvent.setup();
  farmMocks.recordHealthEvent.mockReset().mockResolvedValue(undefined);
  const run = vi.fn(async (task: () => Promise<void>) => task());
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active busy={false} run={run} />);
  await user.type(screen.getByLabelText("Entry ka naam"), "Hold validation check");
  await user.selectOptions(screen.getByLabelText("Health record type"), "treatment");
  await user.click(screen.getByRole("checkbox", { name: /Is janwar ka doodh kuch din/ }));
  const form = screen.getByRole("button", { name: "Health entry save" }).closest("form")!;

  fireEvent.submit(form);
  expect(await screen.findByRole("alert")).toHaveTextContent("aaj se aage");
  expect(farmMocks.recordHealthEvent).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Milk sale hold aakhri din"), { target: { value: "2036-10-18" } });
  fireEvent.submit(form);
  expect(screen.getByRole("alert")).toHaveTextContent("dates check karein");
  expect(farmMocks.recordHealthEvent).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Milk sale hold aakhri din"), { target: { value: "2026-10-23" } });
  await user.selectOptions(screen.getByLabelText("Health record type"), "checkup");
  expect(screen.queryByRole("checkbox", { name: /Is janwar ka doodh kuch din/ })).not.toBeInTheDocument();
  fireEvent.submit(form);
  await waitFor(() => expect(farmMocks.recordHealthEvent).toHaveBeenCalledWith(expect.objectContaining({
    kind: "checkup", withdrawalStartsOn: null, withdrawalUntil: null,
  })));
});

it("validates hold correction reasons, prevents repeat submissions, and reopens a cancelled hold", async () => {
  const user = userEvent.setup();
  const priorPeriod = {
    id: "withdrawal-1", health_event_id: "health-1", animal_id: "animal-1",
    starts_on: "2026-10-20", until_date: "2026-10-23", voided_at: "2026-10-21T10:00:00Z", void_reason: "Vet updated label",
    created_by: null, created_at: "2026-10-20T10:00:00Z", updated_by: null,
    updated_at: "2026-10-21T10:00:00Z", version: 2,
  };
  farmMocks.correctMilkWithdrawal.mockReset();
  let finish: (() => void) | undefined;
  farmMocks.correctMilkWithdrawal.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
  const run = vi.fn(async (task: () => Promise<void>) => task());
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[event({ milk_withdrawal: priorPeriod })]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={run} />);

  await user.click(await screen.findByRole("button", { name: "Hold dobara kholein" }));
  const form = screen.getByRole("button", { name: "Wapas" }).closest("form")!;
  fireEvent.submit(form);
  expect(await screen.findByRole("alert")).toHaveTextContent("kam az kam 3 harf");
  expect(farmMocks.correctMilkWithdrawal).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Withdrawal correction reason"), "Vet confirmed treatment label");
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(farmMocks.correctMilkWithdrawal).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Save ho raha hai…" })).toBeDisabled();
  expect(farmMocks.correctMilkWithdrawal).toHaveBeenCalledWith({ withdrawalId: "withdrawal-1", expectedVersion: 2,
    startsOn: "2026-10-20", untilDate: "2026-10-23", void: false, reason: "Vet confirmed treatment label" });
  finish?.();
  expect(await screen.findByRole("status")).toHaveTextContent("Milk hold ki dates update ho gayin.");
});

it("does not let a withdrawal begin before its health event date when creating or correcting", async () => {
  const user = userEvent.setup();
  farmMocks.recordHealthEvent.mockReset().mockResolvedValue(undefined);
  const run = vi.fn(async (task: () => Promise<void>) => task());
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active busy={false} run={run} />);

  await user.type(screen.getByLabelText("Entry ka naam"), "Vet recorded treatment");
  await user.selectOptions(screen.getByLabelText("Health record type"), "treatment");
  await user.click(screen.getByRole("checkbox", { name: /Is janwar ka doodh kuch din/ }));
  fireEvent.change(screen.getByLabelText("Hold shuru"), { target: { value: "2026-10-19" } });
  fireEvent.change(screen.getByLabelText("Milk sale hold aakhri din"), { target: { value: "2026-10-21" } });
  fireEvent.submit(screen.getByRole("button", { name: "Health entry save" }).closest("form")!);
  expect(await screen.findByRole("alert")).toHaveTextContent("health entry se pehle");
  expect(farmMocks.recordHealthEvent).not.toHaveBeenCalled();

  cleanup();
  const priorPeriod = {
    id: "withdrawal-1", health_event_id: "health-1", animal_id: "animal-1",
    starts_on: "2026-10-20", until_date: "2026-10-23", voided_at: null, void_reason: null,
    created_by: null, created_at: "2026-10-20T10:00:00Z", updated_by: null,
    updated_at: "2026-10-20T10:00:00Z", version: 1,
  };
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[event({ milk_withdrawal: priorPeriod })]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active={false} busy={false} run={run} />);
  await user.click(await screen.findByRole("button", { name: "Hold ki tareekh durust karein / cancel karein" }));
  expect(screen.getByLabelText("Withdrawal start date")).toHaveAttribute("min", "2026-10-20");
});

it("explains invalid treatment ranges and follow-up dates before saving", async () => {
  const user = userEvent.setup();
  farmMocks.recordHealthEvent.mockReset();
  const run = vi.fn(async (task: () => Promise<void>) => task());
  renderWithQuery(<AnimalHealthHistory animalId="animal-1" tag="QA-104" events={[]} attachments={[]} categories={[]} accounts={[]} today="2026-10-20" active busy={false} run={run} />);
  const form = screen.getByRole("button", { name: "Health entry save" }).closest("form")!;
  await user.type(screen.getByLabelText("Entry ka naam"), "Treatment check");
  fireEvent.change(screen.getByLabelText("Treatment start"), { target: { value: "2026-10-21" } });
  fireEvent.change(screen.getByLabelText("Treatment end"), { target: { value: "2026-10-20" } });
  fireEvent.submit(form);
  expect(await screen.findByRole("alert")).toHaveTextContent("Treatment end tareekh");
  expect(farmMocks.recordHealthEvent).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText("Treatment end"), { target: { value: "2026-10-22" } });
  fireEvent.change(screen.getByLabelText("Agli due tareekh"), { target: { value: "2026-10-19" } });
  fireEvent.submit(form);
  expect(await screen.findByRole("alert")).toHaveTextContent("Agli due tareekh");
  expect(farmMocks.recordHealthEvent).not.toHaveBeenCalled();
});
