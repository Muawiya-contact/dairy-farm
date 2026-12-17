import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { MastitisRegister } from "@/components/MastitisRegister";
import { renderWithQuery } from "./utils";

const mocks = vi.hoisted(() => ({
  loadMastitisCaseHistory: vi.fn(),
  loadMastitisQuarterSummary: vi.fn(),
  loadMastitisRepeatAlerts: vi.fn(),
  createMastitisRequestId: vi.fn(() => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"),
  recordMastitisCase: vi.fn(),
  correctMastitisCase: vi.fn(),
  voidMastitisCase: vi.fn(),
  getSettings: vi.fn(),
}));

vi.mock("@/lib/mastitis", async (original) => ({
  ...(await original<typeof import("@/lib/mastitis")>()),
  ...mocks,
}));
vi.mock("@/lib/settings", async (original) => ({
  ...(await original<typeof import("@/lib/settings")>()),
  getSettings: mocks.getSettings,
}));

const props = {
  animalId: "animal-1", tag: "QA-104", today: "2026-12-31", active: true, selected: true,
  categories: [], accounts: [],
};

beforeEach(() => {
  mocks.loadMastitisCaseHistory.mockResolvedValue({ items: [], totalRows: 0, windowCaseCount: 0 });
  mocks.loadMastitisQuarterSummary.mockResolvedValue([
    { quarter: "AB", cases_in_window: 0, last_cmt: null, last_case_date: null },
    { quarter: "AD", cases_in_window: 0, last_cmt: null, last_case_date: null },
    { quarter: "PB", cases_in_window: 0, last_cmt: null, last_case_date: null },
    { quarter: "PD", cases_in_window: 0, last_cmt: null, last_case_date: null },
  ]);
  mocks.loadMastitisRepeatAlerts.mockResolvedValue([]);
  mocks.recordMastitisCase.mockResolvedValue("case-1");
  mocks.correctMastitisCase.mockResolvedValue(2);
  mocks.voidMastitisCase.mockResolvedValue(2);
  mocks.getSettings.mockResolvedValue({ mastitis_repeat_window_days: 30 });
});

it("shows the empty register and validates required scope and quarter before saving", async () => {
  const user = userEvent.setup();
  renderWithQuery(<MastitisRegister {...props} />);

  expect(await screen.findByText("Abhi koi mastitis case nahi")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("button", { name: "Case save karein" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Kaunsa hissa? lazmi chunein.");
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Case save karein" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("kam az kam aik quarter chunein");
  await user.click(screen.getByRole("button", { name: /AB · Agla baayan/ }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(mocks.recordMastitisCase).not.toHaveBeenCalled();
});

it("shows the Roman Urdu date error when the native required date is cleared", async () => {
  const user = userEvent.setup();
  renderWithQuery(<MastitisRegister {...props} />);
  await user.click(await screen.findByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  await user.click(screen.getByRole("button", { name: /AB · Agla baayan/ }));
  await user.clear(screen.getByLabelText("Mastitis case date"));
  await user.click(screen.getByRole("button", { name: "Case save karein" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Case ki tareekh chunein.");
  expect(mocks.recordMastitisCase).not.toHaveBeenCalled();
});

it("shows the Roman Urdu date error for a future case date", async () => {
  const user = userEvent.setup();
  renderWithQuery(<MastitisRegister {...props} />);
  await user.click(await screen.findByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  await user.click(screen.getByRole("button", { name: /AB · Agla baayan/ }));
  fireEvent.change(screen.getByLabelText("Mastitis case date"), { target: { value: "2027-01-01" } });
  await user.click(screen.getByRole("button", { name: "Case save karein" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Case ki tareekh aaj ya is se pehle chunein.");
  expect(mocks.recordMastitisCase).not.toHaveBeenCalled();
});

it("lets the quarter controls be selected with Space and Enter", async () => {
  const user = userEvent.setup();
  renderWithQuery(<MastitisRegister {...props} />);
  await user.click(await screen.findByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  const ab = screen.getByRole("button", { name: /AB · Agla baayan/ });
  ab.focus();
  await user.keyboard("{Space}");
  expect(ab).toHaveAttribute("aria-pressed", "true");
  await user.keyboard("{Enter}");
  expect(ab).toHaveAttribute("aria-pressed", "false");
});

it("keeps the form open and the typed amount when the paise format is invalid", async () => {
  const user = userEvent.setup();
  renderWithQuery(<MastitisRegister {...props} />);
  await user.click(await screen.findByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  await user.click(screen.getByRole("button", { name: /AB · Agla baayan/ }));
  const cost = screen.getByRole("spinbutton", { name: "Mastitis case ka kharcha" });
  fireEvent.change(cost, { target: { value: "1.234" } });
  const form = screen.getByRole("dialog").querySelector("form");
  expect(form).not.toBeNull();
  fireEvent.submit(form!);

  expect(await screen.findByRole("alert")).toHaveTextContent("Raqam 0 ya is se zyada ho aur 2 decimal tak ho.");
  expect(cost).toHaveValue(1.234);
  expect(mocks.recordMastitisCase).not.toHaveBeenCalled();
});

it("rejects a negative expense amount with the Roman Urdu validation message", async () => {
  const user = userEvent.setup();
  renderWithQuery(<MastitisRegister {...props} />);
  await user.click(await screen.findByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  await user.click(screen.getByRole("button", { name: /AB · Agla baayan/ }));
  fireEvent.change(screen.getByRole("spinbutton", { name: "Mastitis case ka kharcha" }), { target: { value: "-1" } });
  await user.click(screen.getByRole("button", { name: "Case save karein" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Raqam 0 ya is se zyada ho aur 2 decimal tak ho.");
  expect(mocks.recordMastitisCase).not.toHaveBeenCalled();
});

it("saves a selected quarter with its CMT and condition, then refreshes the register", async () => {
  const user = userEvent.setup();
  const fullProps = {
    ...props,
    categories: [{ id: "category-1", name: "Dawai / vet", is_farm_cost: true, is_salary: false, active: true, sort_order: 1 }],
    accounts: [{ id: "account-1", name: "Farm galla", kind: "cash", is_farm_cash: true, active: true, opening_date: "2025-01-01" }],
  };
  renderWithQuery(<MastitisRegister {...fullProps} />);

  await user.click(await screen.findByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  await user.click(screen.getByRole("button", { name: /AB · Agla baayan/ }));
  const cmtGroup = screen.getByRole("group", { name: "AB CMT" });
  await user.click(within(cmtGroup).getByRole("button", { name: "3" }));
  await user.click(screen.getByRole("button", { name: "Subclinical" }));
  await user.click(screen.getByRole("checkbox", { name: "Milk hold poore janwar par lagayega" }));
  fireEvent.change(screen.getByLabelText("Hold aakhri din"), { target: { value: "2027-01-10" } });
  const cost = screen.getByRole("spinbutton", { name: "Mastitis case ka kharcha" });
  await user.clear(cost);
  await user.type(cost, "2400");
  fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);

  await waitFor(() => expect(mocks.recordMastitisCase).toHaveBeenCalledOnce());
  expect(mocks.recordMastitisCase).toHaveBeenCalledWith(expect.objectContaining({
    requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    animalId: "animal-1",
    caseDate: "2026-12-31",
    scope: "quarters",
    quarters: [{ quarter: "AB", cmt: "3", condition: "subclinical" }],
    cost: 2400,
    categoryId: "category-1",
    accountId: "account-1",
    withdrawalStartsOn: "2026-12-31",
    withdrawalUntil: "2027-01-10",
  }));
  expect(await screen.findByRole("status")).toHaveTextContent("Mastitis case save ho gaya. Kharcha aik martaba darj hua.");
});

it("does not claim an expense was recorded when the case cost is zero", async () => {
  const user = userEvent.setup();
  renderWithQuery(<MastitisRegister {...props} />);

  await user.click(await screen.findByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  await user.click(screen.getByRole("button", { name: /AB · Agla baayan/ }));
  await user.click(screen.getByRole("button", { name: "Case save karein" }));

  const status = await screen.findByRole("status");
  expect(status).toHaveTextContent("Mastitis case save ho gaya.");
  expect(status).not.toHaveTextContent("Kharcha aik martaba darj hua");
  expect(mocks.recordMastitisCase).toHaveBeenCalledWith(expect.objectContaining({ cost: 0, categoryId: null, accountId: null }));
});

it("keeps Save busy and accepts a case only once during a repeated submit", async () => {
  let finishSave: (caseId: string) => void = () => undefined;
  mocks.recordMastitisCase.mockImplementationOnce(() => new Promise((resolve) => { finishSave = resolve; }));
  const user = userEvent.setup();
  renderWithQuery(<MastitisRegister {...props} />);

  await user.click(await screen.findByRole("button", { name: "Naya case" }));
  await user.click(screen.getByRole("radio", { name: /Khaas quarter/ }));
  await user.click(screen.getByRole("button", { name: /AB · Agla baayan/ }));
  const form = screen.getByRole("dialog").querySelector("form");
  expect(form).not.toBeNull();
  fireEvent.submit(form!);

  const saveButton = screen.getByRole("button", { name: "Save ho raha hai…" });
  expect(saveButton).toBeDisabled();
  fireEvent.submit(form!);
  expect(mocks.recordMastitisCase).toHaveBeenCalledOnce();

  finishSave("case-1");
  expect(await screen.findByRole("status")).toHaveTextContent("Mastitis case save ho gaya");
  expect(mocks.recordMastitisCase).toHaveBeenCalledOnce();
});

it("uses server pagination for long history and applies sort/void filters", async () => {
  const user = userEvent.setup();
  mocks.loadMastitisCaseHistory.mockImplementation(async () => ({ items: [], totalRows: 51, windowCaseCount: 0 }));
  renderWithQuery(<MastitisRegister {...props} />);

  expect(await screen.findByText("51 cases · Safha 1 / 2")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Agla" }));
  await waitFor(() => expect(mocks.loadMastitisCaseHistory).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 })));
  await user.click(screen.getByRole("button", { name: "Naya pehle" }));
  await waitFor(() => expect(mocks.loadMastitisCaseHistory).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0, newestFirst: false })));
  await user.click(screen.getByRole("button", { name: "Void chhupayein" }));
  await waitFor(() => expect(mocks.loadMastitisCaseHistory).toHaveBeenLastCalledWith(expect.objectContaining({ includeVoided: true })));
});

const savedCase = {
  id: "case-1", animal_id: props.animalId, health_event_id: "health-1", case_date: "2026-12-30", scope: "quarters" as const,
  private_details: {}, owner_notes: null, version: 1, voided_at: null, void_reason: null, voided_by: null,
  created_by: "owner-1", created_at: "2026-12-30T12:00:00Z", updated_at: "2026-12-30T12:00:00Z",
  // Database rows include case_id; the edit RPC accepts only the three domain fields.
  quarters: [{ quarter: "AB" as const, cmt: "1" as const, condition: "clinical" as const, case_id: "case-1" }],
  withdrawal: { id: "withdrawal-1", health_event_id: "health-1", animal_id: props.animalId,
    starts_on: "2026-12-30", until_date: "2027-01-02", voided_at: null, void_reason: null,
    created_by: "owner-1", created_at: "2026-12-30T12:00:00Z", updated_by: "owner-1", updated_at: "2026-12-30T12:00:00Z", version: 1 },
  health_event: { id: "health-1", cost: 2400, expense_id: "expense-1", title: "Health record" }, revisions: [],
};

it("labels an unrecorded CMT and displays whole-udder and unknown scope without quarter rows", async () => {
  const unrecorded = { ...savedCase, quarters: [{ quarter: "AB" as const, cmt: null, condition: "clinical" as const, case_id: "case-1" }] };
  const wholeUdder = { ...savedCase, id: "case-whole", scope: "whole_udder" as const, quarters: [], withdrawal: null, health_event: null };
  const unknown = { ...savedCase, id: "case-unknown", scope: "unknown" as const, quarters: [], withdrawal: null, health_event: null };
  mocks.loadMastitisCaseHistory.mockResolvedValue({ items: [unknown, wholeUdder, unrecorded], totalRows: 3, windowCaseCount: 3 });
  renderWithQuery(<MastitisRegister {...props} />);

  const register = screen.getByRole("region", { name: "Mastitis register" });
  await waitFor(() => expect(register.querySelectorAll("ol > li")).toHaveLength(3));
  const rows = Array.from(register.querySelectorAll("ol > li"), (row) => row.textContent ?? "");
  expect(rows.some((row) => row.includes("AB") && row.includes("CMT Darj nahi") && row.includes("Clinical"))).toBe(true);
  expect(rows.some((row) => row.includes("Poora thun"))).toBe(true);
  expect(rows.some((row) => row.includes("Quarter maloom nahi"))).toBe(true);
});

it("distinguishes the repeat gap from the current rolling-window case count", async () => {
  mocks.loadMastitisCaseHistory.mockResolvedValue({ items: [savedCase], totalRows: 1, windowCaseCount: 1 });
  mocks.loadMastitisRepeatAlerts.mockResolvedValue([{
    alert_id: "mastitis:repeat:animal-1:case-2", animal_id: props.animalId, tag: props.tag, name: "Gauri",
    latest_case_id: "case-2", previous_case_id: "case-1", latest_date: "2026-11-30", previous_date: "2026-11-02",
    same_quarter: false, repeated_quarters: [], days_between: 28,
  }]);
  renderWithQuery(<MastitisRegister {...props} />);

  const alert = await screen.findByRole("status");
  expect(alert).toHaveTextContent("Pichlay case se 28 din baad");
  expect(alert).toHaveTextContent("Aakhri 30 din mein 1 case");
});

it("submits a versioned correction with a reason and updated quarter value", async () => {
  const user = userEvent.setup();
  mocks.loadMastitisCaseHistory.mockResolvedValue({ items: [savedCase], totalRows: 1, windowCaseCount: 1 });
  renderWithQuery(<MastitisRegister {...props} />);
  await user.click(await screen.findByRole("button", { name: "Durust karein" }));
  await user.click(within(screen.getByRole("group", { name: "AB CMT" })).getByRole("button", { name: "2" }));
  await user.type(screen.getByLabelText("Tabdeeli ki wajah"), "CMT dobara dekha");
  await user.click(screen.getByRole("button", { name: "Tabdeeli save karein" }));
  await waitFor(() => expect(mocks.correctMastitisCase).toHaveBeenCalledWith(expect.objectContaining({
    caseId: "case-1", expectedVersion: 1, reason: "CMT dobara dekha",
    quarters: [{ quarter: "AB", cmt: "2", condition: "clinical" }],
  })));
});

it("shows the Roman Urdu correction error for a reason shorter than three characters", async () => {
  const user = userEvent.setup();
  mocks.loadMastitisCaseHistory.mockResolvedValue({ items: [savedCase], totalRows: 1, windowCaseCount: 1 });
  renderWithQuery(<MastitisRegister {...props} />);
  await user.click(await screen.findByRole("button", { name: "Durust karein" }));
  await user.type(screen.getByLabelText("Tabdeeli ki wajah"), "ab");
  await user.click(screen.getByRole("button", { name: "Tabdeeli save karein" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("kam az kam 3 harf");
  expect(mocks.correctMastitisCase).not.toHaveBeenCalled();
});

it("shows the corrected quarter, private-field change, reason, actor, and revision badge", async () => {
  mocks.loadMastitisCaseHistory.mockResolvedValue({
    items: [{ ...savedCase, version: 2, quarters: [{ quarter: "AB", cmt: "2", condition: "subclinical" }],
      private_details: { diagnosis: "Vet follow-up" }, revisions: [{
        version: 2, before_row: { scope: "quarters", quarters: [{ quarter: "AB", cmt: "1", condition: "clinical" }], private_details: { diagnosis: "Initial" }, owner_notes: null },
        after_row: { scope: "quarters", quarters: [{ quarter: "AB", cmt: "2", condition: "subclinical" }], private_details: { diagnosis: "Vet follow-up" }, owner_notes: null },
        reason: "CMT dobara dekha", actor: "owner-1", at: "2026-12-31T10:00:00Z",
      }] }], totalRows: 1, windowCaseCount: 1,
  });
  renderWithQuery(<MastitisRegister {...props} />);

  expect(await screen.findByText("Durust kiya · v2")).toBeInTheDocument();
  expect(screen.getByText(/AB CMT 1 → 2/)).toBeInTheDocument();
  expect(screen.getByText(/AB haalat clinical → subclinical/)).toBeInTheDocument();
  expect(screen.getByText(/Tashkhees mein tabdeeli/)).toBeInTheDocument();
  expect(screen.getByText(/Wajah: CMT dobara dekha · Farm malik/)).toBeInTheDocument();
});

it("labels a voided case as void history rather than a correction", async () => {
  const voidedAt = "2026-12-31T11:00:00Z";
  mocks.loadMastitisCaseHistory.mockResolvedValue({
    items: [{ ...savedCase, version: 2, voided_at: voidedAt, void_reason: "Duplicate QA case", revisions: [{
      version: 2,
      before_row: { scope: "quarters", quarters: [{ quarter: "AB", cmt: "1", condition: "clinical" }], private_details: {}, owner_notes: null, voided_at: null },
      after_row: { scope: "quarters", quarters: [{ quarter: "AB", cmt: "1", condition: "clinical" }], private_details: {}, owner_notes: null, voided_at: voidedAt },
      reason: "Duplicate QA case", actor: "owner-1", at: voidedAt,
    }] }], totalRows: 1, windowCaseCount: 0,
  });
  renderWithQuery(<MastitisRegister {...props} />);

  expect(await screen.findByText("Void kiya · v2")).toBeInTheDocument();
  expect(screen.getByText("Void: Case void kiya gaya.")).toBeInTheDocument();
  expect(screen.getByText(/Wajah: Duplicate QA case · Farm malik/)).toBeInTheDocument();
  expect(screen.queryByText("Durust kiya · v2")).not.toBeInTheDocument();
});

it("leaves the milk hold active by default when voiding and keeps its linked expense", async () => {
  const user = userEvent.setup();
  mocks.loadMastitisCaseHistory.mockResolvedValue({ items: [savedCase], totalRows: 1, windowCaseCount: 1 });
  renderWithQuery(<MastitisRegister {...props} />);
  await user.click(await screen.findByRole("button", { name: "Void karein" }));
  const cancelHold = screen.getByRole("checkbox", { name: "Is case ka milk hold bhi cancel karein" });
  expect(cancelHold).not.toBeChecked();
  await user.type(screen.getByLabelText("Void ki wajah"), "Ghalat janwar");
  await user.click(screen.getByRole("button", { name: "Case void karein" }));
  await waitFor(() => expect(mocks.voidMastitisCase).toHaveBeenCalledWith({
    caseId: "case-1", expectedVersion: 1, reason: "Ghalat janwar", voidHold: false,
  }));
  expect(await screen.findByText("Rs 2,400")).toBeInTheDocument();
});

it("blocks a too-short void reason without calling the write RPC", async () => {
  const user = userEvent.setup();
  mocks.loadMastitisCaseHistory.mockResolvedValue({ items: [savedCase], totalRows: 1, windowCaseCount: 1 });
  renderWithQuery(<MastitisRegister {...props} />);

  await user.click(await screen.findByRole("button", { name: "Void karein" }));
  await user.type(screen.getByLabelText("Void ki wajah"), "ab");
  await user.click(screen.getByRole("button", { name: "Case void karein" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("kam az kam 3 harf");
  expect(mocks.voidMastitisCase).not.toHaveBeenCalled();
});
