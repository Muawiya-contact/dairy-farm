import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import AnimalMilkTab from "@/components/AnimalMilkTab";
import type { Animal, AnimalProfileMilkSaveResult } from "@/lib/farm-data";
import type { AnimalMilkRecord } from "@/lib/animal-profile-milk";
import { renderWithQuery } from "./utils";

const milkApi = vi.hoisted(() => ({
  save: vi.fn<(...args: unknown[]) => Promise<AnimalProfileMilkSaveResult>>(),
  bulk: vi.fn<(...args: unknown[]) => Promise<AnimalProfileMilkSaveResult>>(),
  remove: vi.fn<(...args: unknown[]) => Promise<void>>(),
}));
vi.mock("@/lib/farm-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/farm-data")>();
  return { ...actual, saveAnimalProfileMilk: milkApi.save, saveAnimalProfileMilkBulk: milkApi.bulk, deleteAnimalProfileMilk: milkApi.remove };
});

const animal = { id: "animal-1", tag: "101", life_status: "active", milking_status: "milking", sex: "female" } as Animal;
const row: AnimalMilkRecord = {
  id: "milk-1", animal_id: animal.id, shift_id: "shift-1", litres: 10, notes: null, created_by: null,
  created_at: "2026-12-14T09:00:00+05:00", updated_at: null,
  shift: { id: "shift-1", milk_date: "2026-12-14", shift: "morning", total_litres: 10, mode: "per_animal", notes: null, fat_percent: null, snf_percent: null, lr: null, temperature_c: null, created_at: "2026-12-14T00:00:00Z", updated_at: "2026-12-14T00:00:00Z" },
};
const renderTab = (rows: AnimalMilkRecord[] = []) => renderWithQuery(<AnimalMilkTab animal={animal} today="2026-12-14" rows={rows} shiftConfig={[]} busy={false} run={async (task) => { await task(); return ""; }} />);

beforeEach(() => { vi.clearAllMocks(); milkApi.save.mockResolvedValue({ duplicate: false }); milkApi.bulk.mockResolvedValue({ duplicate: false, saved: 0, updated: 0 }); milkApi.remove.mockResolvedValue(); });

it("shows grouped milk records, same-day totals, filters and empty state", async () => {
  renderTab([row]);
  expect(screen.getByRole("button", { name: "+ Add Milk" })).toBeInTheDocument();
  expect(screen.getByText("Din ka total").parentElement).toHaveTextContent("10.0 L");
  expect(screen.queryByText("Is muddat mein koi doodh record nahi")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Milk from date"), { target: { value: "2026-12-15" } });
  expect(screen.getByText("Is muddat mein koi doodh record nahi")).toBeInTheDocument();
});

it("hides milk actions that the shared worker rules do not allow", () => {
  renderWithQuery(<AnimalMilkTab animal={animal} today="2026-12-14" rows={[row]} shiftConfig={[]} busy={false} run={async () => ""} canCreate={false} canEdit={false} canDelete={false} />);
  expect(screen.queryByRole("button", { name: "+ Add Milk" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  expect(screen.getAllByText("10.0 L")).toHaveLength(2); // row and daily total remain visible without actions
});

it("opens an accessible drawer and saves then keeps the date while switching shifts", async () => {
  const user = userEvent.setup(); renderTab();
  await user.click(screen.getByRole("button", { name: "+ Add Milk" }));
  const dialog = screen.getByRole("dialog", { name: "Add Milk · Tag 101" });
  expect(dialog).toHaveFocus();
  expect(screen.getByLabelText(/Date \*/)).toHaveAttribute("max", "2026-12-14");
  await user.type(screen.getByLabelText("Doodh (Litres) *"), "6.5");
  await user.click(screen.getByRole("button", { name: "Save & add another" }));
  await waitFor(() => expect(milkApi.save).toHaveBeenCalledWith(expect.objectContaining({
    animalId: "animal-1", entry: expect.objectContaining({ milk_date: "2026-12-14", milk_shift: "morning", litres: 6.5 }),
  })));
  expect(screen.getByLabelText("Doodh (Litres) *")).toHaveValue(null);
  expect(screen.getByRole("button", { name: "Shaam" })).toHaveAttribute("aria-pressed", "true");
  expect(dialog).toBeInTheDocument();
});

it("asks before replacing a duplicate milk shift", async () => {
  const user = userEvent.setup(); const previousConfirm = window.confirm; const confirm = vi.fn(() => true);
  Object.defineProperty(window, "confirm", { configurable: true, value: confirm });
  milkApi.save.mockResolvedValueOnce({ duplicate: true, old_litres: 5, new_litres: 60 });
  renderTab(); await user.click(screen.getByRole("button", { name: "+ Add Milk" }));
  await user.type(screen.getByLabelText("Doodh (Litres) *"), "60");
  fireEvent.submit(document.getElementById("single-milk-form")!);
  expect(await screen.findByRole("alertdialog", { name: "Update karein?" })).toHaveTextContent("Purani entry 5 L thi; nayi 60 L hogi.");
  expect(confirm).toHaveBeenCalledExactlyOnceWith("Zyada doodh hai, pakka?");
  await user.click(screen.getByRole("button", { name: "Update karein" }));
  await waitFor(() => expect(milkApi.save).toHaveBeenLastCalledWith(expect.objectContaining({ confirmUpdate: true })));
  expect(confirm).toHaveBeenCalledOnce();
  Object.defineProperty(window, "confirm", { configurable: true, value: previousConfirm });
});

it("keeps the high-volume warning separate from multi-day duplicate confirmation", async () => {
  const user = userEvent.setup(); const previousConfirm = window.confirm; const confirm = vi.fn(() => true);
  Object.defineProperty(window, "confirm", { configurable: true, value: confirm });
  milkApi.bulk.mockResolvedValueOnce({ duplicate: false, confirm_updates: true, conflicts: [{ date: "2026-12-13", shift: "morning", old_litres: 10, new_litres: 60 }] });
  milkApi.bulk.mockResolvedValueOnce({ duplicate: false, saved: 0, updated: 1 });
  const existing = { ...row, shift: { ...row.shift, milk_date: "2026-12-13" } };
  renderWithQuery(<AnimalMilkTab animal={animal} today="2026-12-14" rows={[existing]} shiftConfig={[]} busy={false} run={async (task) => { await task(); return ""; }} />);
  await user.click(screen.getByRole("button", { name: "+ Add Milk" }));
  await user.click(screen.getByRole("button", { name: "Pichle kai din" }));
  const cell = screen.getByRole("spinbutton", { name: "2026-12-13 Subah litres" });
  await user.clear(cell); await user.type(cell, "60");
  await user.click(screen.getByRole("button", { name: "Save all" }));
  expect(confirm).toHaveBeenCalledExactlyOnceWith("Zyada doodh hai, pakka?");
  expect(await screen.findByRole("alertdialog", { name: "Update karein?" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Update karein" }));
  await waitFor(() => expect(milkApi.bulk).toHaveBeenLastCalledWith(expect.objectContaining({ confirmUpdates: true })));
  expect(confirm).toHaveBeenCalledOnce();
  Object.defineProperty(window, "confirm", { configurable: true, value: previousConfirm });
});

it("requires delete confirmation and keeps the entry when cancelled", async () => {
  const user = userEvent.setup(); const previousConfirm = window.confirm; const confirm = vi.fn(() => false);
  Object.defineProperty(window, "confirm", { configurable: true, value: confirm });
  renderTab([row]);
  await user.click(screen.getByRole("button", { name: "Delete" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(milkApi.remove).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await user.click(screen.getByRole("button", { name: "Delete" }));
  expect(milkApi.remove).toHaveBeenCalledWith(row.id);
  Object.defineProperty(window, "confirm", { configurable: true, value: previousConfirm });
});

it("asks for confirmation before saving unusually high milk amounts", async () => {
  const user = userEvent.setup(); const previousConfirm = window.confirm; const confirm = vi.fn(() => false);
  Object.defineProperty(window, "confirm", { configurable: true, value: confirm });
  renderTab(); await user.click(screen.getByRole("button", { name: "+ Add Milk" }));
  await user.type(screen.getByLabelText("Doodh (Litres) *"), "60");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(confirm).toHaveBeenCalledWith("Zyada doodh hai, pakka?");
  expect(milkApi.save).not.toHaveBeenCalled();
  Object.defineProperty(window, "confirm", { configurable: true, value: previousConfirm });
});

it("saves only filled cells from the multi-day grid and highlights existing entries", async () => {
  const user = userEvent.setup();
  milkApi.bulk.mockResolvedValueOnce({ duplicate: false, saved: 1, updated: 1 });
  const existing = { ...row, shift: { ...row.shift, milk_date: "2026-12-13" } };
  renderWithQuery(<AnimalMilkTab animal={animal} today="2026-12-14" rows={[existing]} shiftConfig={[{ effective_from: "2026-12-01", noon_enabled: true }]} busy={false} run={async (task) => { await task(); return ""; }} />);
  await user.click(screen.getByRole("button", { name: "+ Add Milk" }));
  await user.click(screen.getByRole("button", { name: "Pichle kai din" }));
  const oldCell = screen.getByRole("spinbutton", { name: "2026-12-13 Subah litres" });
  expect(oldCell).toHaveClass("bg-[#fff1bd]");
  await user.clear(oldCell); await user.type(oldCell, "11");
  await user.type(screen.getByRole("spinbutton", { name: "2026-12-12 Subah litres" }), "7");
  await user.click(screen.getByRole("button", { name: "Save all" }));
  expect(milkApi.bulk).toHaveBeenCalledWith(expect.objectContaining({
    animalId: animal.id,
    entries: expect.arrayContaining([
      expect.objectContaining({ milk_date: "2026-12-13", milk_shift: "morning", litres: 11 }),
      expect.objectContaining({ milk_date: "2026-12-12", milk_shift: "morning", litres: 7 }),
    ]),
  }));
  expect(milkApi.bulk.mock.calls[0][0]).toMatchObject({ entries: expect.not.arrayContaining([expect.objectContaining({ litres: 0 })]) });
});
