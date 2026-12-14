import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import AnimalFamilyTab from "@/components/AnimalFamilyTab";
import type { Animal } from "@/lib/farm-data";
import { renderWithQuery } from "./utils";

const animal = (id: string, tag: string, overrides: Partial<Animal> = {}): Animal => ({
  id, tag, name: null, species: "cow", breed: "Holstein", sex: "female", category: "cow", birth_date: "2022-10-15",
  arrival_date: null, estimated_age_months_at_arrival: null, mother_id: null, father_id: null,
  mother_relation_note: null, father_relation_note: null, purchase_date: null, purchase_price: null, seller_name: null,
  purchase_location: null, photo_path: null, source: "purchased", sire: null, milking_status: "dry", life_status: "active",
  exit_date: null, exit_reason: null, sale_price: null, notes: null, updated_at: "2026-12-14T00:00:00Z", ...overrides,
});

beforeEach(() => vi.restoreAllMocks());

it("matches the family layout, filters farm animals by tag, and saves a selected child with its note", async () => {
  const user = userEvent.setup();
  const mother = animal("mother", "109", { birth_date: "2022-10-15", breed: "Holstein", milking_status: "dry" });
  const child = animal("child", "214", { sex: "female", category: "heifer", birth_date: "2025-04-15", breed: "Holstein cross" });
  const unrelated = animal("unrelated", "310", { sex: "male", category: "calf" });
  const onAdd = vi.fn().mockResolvedValue(undefined);
  renderWithQuery(<AnimalFamilyTab animal={mother} animals={[mother, child, unrelated]} today="2026-12-15" childRelations={[]}
    canEdit busy={false} onAdd={onAdd} onRemove={vi.fn()} />);

  expect(screen.getByRole("heading", { name: "Family (Khandaan)" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "109" })).toBeInTheDocument();
  expect(screen.getByText("Mada", { selector: "span" })).toBeInTheDocument();
  expect(screen.getByText("Khushk")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Bachay (Children) · 0" })).toBeInTheDocument();
  expect(screen.getByText("No family relations recorded.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "+ Add Family Relation" }));
  const search = screen.getByRole("searchbox", { name: "Bachcha chunein" });
  await user.type(search, "21");
  expect(screen.getByRole("option", { name: /214/ })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /310/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("option", { name: /214/ }));
  await user.type(screen.getByLabelText("Note (optional)"), "Farm born");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(onAdd).toHaveBeenCalledWith(child, "Farm born");
});

it("renders child cards with detail links and confirms removable family relationships", async () => {
  const user = userEvent.setup();
  const mother = animal("mother", "109");
  const child = animal("child", "214", { mother_id: mother.id, category: "heifer", breed: "Holstein cross", mother_relation_note: "Born at farm" });
  const confirm = vi.fn().mockReturnValue(true);
  vi.stubGlobal("confirm", confirm);
  const onRemove = vi.fn().mockResolvedValue(undefined);
  renderWithQuery(<AnimalFamilyTab animal={mother} animals={[mother, child]} today="2026-12-15"
    childRelations={[{ animal: child, role: "mother", note: "Born at farm", removable: true }]}
    canEdit busy={false} onAdd={vi.fn()} onRemove={onRemove} />);

  const cardLink = screen.getByRole("link", { name: /214.*Mada.*Heifer.*Holstein cross.*CHILD/i });
  expect(cardLink).toHaveAttribute("href", "/janwar?id=child");
  await user.click(screen.getByRole("button", { name: "Remove family relation for 214" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(onRemove).toHaveBeenCalledWith(child, "mother");
});

it("shows a friendly database validation error and hides edit controls without permission", async () => {
  const user = userEvent.setup();
  const mother = animal("mother", "109");
  const child = animal("child", "214", { birth_date: "2025-04-15", category: "heifer" });
  const onAdd = vi.fn().mockRejectedValue(new Error("ANIMAL_FAMILY_CYCLE"));
  const { rerender } = renderWithQuery(<AnimalFamilyTab animal={mother} animals={[mother, child]} today="2026-12-15" childRelations={[]}
    canEdit busy={false} onAdd={onAdd} onRemove={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "+ Add Family Relation" }));
  await user.click(screen.getByRole("option", { name: /214/ }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Yeh rishta khandaan mein chakkar banayega.");

  rerender(<AnimalFamilyTab animal={mother} animals={[mother, child]} today="2026-12-15" childRelations={[]}
    canEdit={false} busy={false} onAdd={onAdd} onRemove={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "+ Add Family Relation" })).not.toBeInTheDocument();
});

it("keeps keyboard focus in the add dialog and restores it when closed", async () => {
  const user = userEvent.setup();
  const mother = animal("mother", "109");
  const child = animal("child", "214");
  renderWithQuery(<AnimalFamilyTab animal={mother} animals={[mother, child]} today="2026-12-15" childRelations={[]}
    canEdit busy={false} onAdd={vi.fn()} onRemove={vi.fn()} />);
  const trigger = screen.getByRole("button", { name: "+ Add Family Relation" });
  await user.click(trigger);
  const search = screen.getByRole("searchbox", { name: "Bachcha chunein" });
  expect(search).toHaveFocus();
  await user.keyboard("{Shift>}{Tab}{/Shift}");
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.keyboard("{Tab}");
  expect(search).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});
