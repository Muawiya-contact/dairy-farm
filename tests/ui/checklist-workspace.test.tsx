import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery } from "./utils";
import { ChecklistWorkspace } from "@/components/ChecklistWorkspace";
import { FarmAccessProvider, type FarmAccess } from "@/lib/farm-access";
import { todayPK } from "@/lib/dates";
import type { StaffTask } from "@/lib/staff-checklists";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const api = vi.hoisted(() => ({
  ensureStaffTasks: vi.fn(), loadStaffChecklist: vi.fn(), loadStaffChecklistSummary: vi.fn(), loadActiveWorkers: vi.fn(),
  completeStaffTask: vi.fn(), skipStaffTask: vi.fn(), reopenStaffTask: vi.fn(), reassignStaffTask: vi.fn(), skipOldStaffTasks: vi.fn(),
  loadStaffTaskTemplates: vi.fn(), saveStaffTaskTemplate: vi.fn(), setStaffTaskTemplateActive: vi.fn(),
  loadStaffTaskHistory: vi.fn(), loadStaffTaskWorkerStats: vi.fn(),
}));
vi.mock("@/lib/staff-checklists", async (original) => ({ ...(await original<typeof import("@/lib/staff-checklists")>()), ...api }));

const today = todayPK();
const task = (over: Partial<StaffTask>): StaffTask => ({
  id: "t1", template_id: "tpl1", task_date: today, title: "Subah ka doodh", category: "doodh", instructions: null, due_time: "05:00:00",
  assigned_staff_id: "s1", assigned_staff_name: "Muhammad Ismail", assigned_staff_no: "W-0001", status: "pending", is_late: false,
  late_minutes: null, carried_over: false, completed_at: null, completed_by_staff_name: null, skip_reason: null, note: null, version: 1, ...over,
});
const owner: FarmAccess = { role: "admin", permissions: { all: true }, memberId: null, name: null, photoPath: null, mustChangePin: false };
const superWorker: FarmAccess = { role: "assistant", permissions: { "tasks.view": true, "tasks.edit": true }, memberId: "m1", name: "Ali", photoPath: null, mustChangePin: false };
const renderAs = (access: FarmAccess, section: "checklist" | "templates" | "history" = "checklist") =>
  renderWithQuery(<FarmAccessProvider access={access}><ChecklistWorkspace section={section} /></FarmAccessProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  api.ensureStaffTasks.mockResolvedValue(0);
  api.loadActiveWorkers.mockResolvedValue([{ id: "s1", name: "Muhammad Ismail", worker_no: "W-0001" }, { id: "s2", name: "Ali Raza", worker_no: "W-0002" }]);
  api.loadStaffChecklist.mockResolvedValue([
    task({ id: "late", title: "Paani ki tankiyan", due_time: "04:00:00", is_late: true, late_minutes: 75 }),
    task({ id: "t2", title: "Shaam ka chara", category: "chara", due_time: "17:00:00" }),
    task({ id: "t3", title: "Thun dhona", due_time: "06:00:00", status: "done", completed_by_staff_name: "Muhammad Ismail", completed_at: `${today}T01:10:00Z` }),
  ]);
  api.loadStaffChecklistSummary.mockResolvedValue({ total: 3, done: 1, pending: 1, skipped: 0, late: 1, late_carried: 0, upcoming_hour: 0, next_title: "Shaam ka chara", next_due: "17:00:00" });
});

it("owner sees all tabs, summary, a Late group first and one-tap complete with undo", async () => {
  const user = userEvent.setup();
  api.completeStaffTask.mockResolvedValue({ ...task({ id: "late" }), status: "done", version: 2 });
  renderAs(owner);
  expect(screen.getByRole("link", { name: "Task Templates" })).toHaveAttribute("href", "/workers/templates/");
  const late = await screen.findByRole("region", { name: "Late — pehle yeh" });
  expect(within(late).getByText("Paani ki tankiyan")).toBeInTheDocument();
  expect(within(late).getByText("1 ghanta 15 min late")).toBeInTheDocument();
  expect(screen.getByText(/33% mukammal · Agla: Shaam ka chara 5:00 PM/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Paani ki tankiyan mukammal karein" }));
  await waitFor(() => expect(api.completeStaffTask).toHaveBeenCalledWith(expect.objectContaining({ id: "late", version: 1 }), { doneByStaffId: undefined, note: undefined }));
  expect(await screen.findByText(/"Paani ki tankiyan" mukammal ho gaya/)).toBeInTheDocument();
  api.reopenStaffTask.mockResolvedValue({});
  await user.click(screen.getByRole("button", { name: "Wapas karein" }));
  await waitFor(() => expect(api.reopenStaffTask).toHaveBeenCalledWith(expect.objectContaining({ id: "late", version: 2 }), "Ghalti se tick hua"));
});

it("filters by status without hitting the server again", async () => {
  const user = userEvent.setup();
  renderAs(owner);
  await screen.findByText("Shaam ka chara");
  await user.click(screen.getByRole("button", { name: "Mukammal" }));
  expect(screen.getByText("Thun dhona")).toBeInTheDocument();
  expect(screen.queryByText("Shaam ka chara")).not.toBeInTheDocument();
  expect(api.loadStaffChecklist).toHaveBeenCalledTimes(1);
});

it("skip needs a reason of 3+ letters and sends it", async () => {
  const user = userEvent.setup();
  api.skipStaffTask.mockResolvedValue({});
  renderAs(owner);
  await user.click(await screen.findByRole("button", { name: "Shaam ka chara ke options" }));
  await user.click(screen.getByRole("menuitem", { name: "Skip karein" }));
  const dialog = screen.getByRole("dialog", { name: "Kaam skip karein" });
  const save = within(dialog).getByRole("button", { name: "Skip karein" });
  expect(save).toBeDisabled();
  await user.click(within(dialog).getByRole("button", { name: "Barish" }));
  await user.click(save);
  await waitFor(() => expect(api.skipStaffTask).toHaveBeenCalledWith(expect.objectContaining({ id: "t2" }), "Barish"));
});

it("stale errors show Roman Urdu and refresh the list", async () => {
  const user = userEvent.setup();
  api.completeStaffTask.mockRejectedValue(Object.assign(new Error("STAFF_TASK_STALE"), { code: "40001" }));
  renderAs(owner);
  await user.click(await screen.findByRole("button", { name: "Shaam ka chara mukammal karein" }));
  expect(await screen.findByText(/kisi aur ne abhi badla/)).toBeInTheDocument();
  await waitFor(() => expect(api.loadStaffChecklist).toHaveBeenCalledTimes(2));
});

it("Super worker sees only his own tasks, no templates tab and no owner actions", async () => {
  const user = userEvent.setup();
  renderAs(superWorker);
  expect(screen.getByRole("heading", { name: "Mere kaam" })).toBeInTheDocument();
  await screen.findByText("Shaam ka chara");
  expect(api.loadStaffChecklist).toHaveBeenCalledWith(today, true);
  expect(screen.queryByRole("link", { name: "Task Templates" })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Worker")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Shaam ka chara ke options" }));
  expect(screen.queryByRole("menuitem", { name: "Doosre worker ko dein" })).not.toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Skip karein" })).toBeInTheDocument();
});

it("a read-only Super worker cannot tick tasks", async () => {
  renderAs({ ...superWorker, permissions: { "tasks.view": true } });
  await screen.findByText("Shaam ka chara");
  expect(screen.queryByRole("button", { name: /mukammal karein/ })).not.toBeInTheDocument();
});

it("template form validates, shows a plain preview and saves the weekday mask", async () => {
  const user = userEvent.setup();
  api.loadStaffTaskTemplates.mockResolvedValue([]);
  api.saveStaffTaskTemplate.mockResolvedValue("new-id");
  renderAs(owner, "templates");
  await user.click(await screen.findByRole("button", { name: "Naya template" }));
  const dialog = screen.getByRole("dialog", { name: "Naya template" });
  await user.click(within(dialog).getByRole("button", { name: "Save karein" }));
  expect(within(dialog).getByText("Kaam ka naam likhein.")).toBeInTheDocument();
  expect(within(dialog).getByText("Active worker chunein.")).toBeInTheDocument();
  expect(api.saveStaffTaskTemplate).not.toHaveBeenCalled();
  await user.type(within(dialog).getByLabelText("Kaam ka naam"), "Bari safai");
  await within(dialog).findByRole("option", { name: "Ali Raza · W-0002" });
  await user.selectOptions(within(dialog).getByLabelText("Worker"), "s2");
  await user.click(within(dialog).getByRole("button", { name: "Roz" })); // clear all days
  await user.click(within(dialog).getByRole("button", { name: "Itwar" }));
  expect(within(dialog).getByText(/har Itwar .* Ali Raza ke checklist mein "Bari safai" aayega/)).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Save karein" }));
  await waitFor(() => expect(api.saveStaffTaskTemplate).toHaveBeenCalledWith(expect.objectContaining({ title: "Bari safai", staffId: "s2", daysOfWeek: 64 })));
});

it("history blocks a reversed range", async () => {
  const user = userEvent.setup();
  api.loadStaffTaskHistory.mockResolvedValue({ items: [], total: 0 });
  api.loadStaffTaskWorkerStats.mockResolvedValue([]);
  renderAs(owner, "history");
  const end = screen.getByLabelText("Aakhir");
  await user.clear(end);
  expect(screen.getByRole("alert")).toHaveTextContent("Sahi tareekh");
});
