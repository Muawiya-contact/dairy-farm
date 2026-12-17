import { describe, expect, it } from "vitest";
import { animalFamilyCandidates, animalFamilyCategory, animalFamilyChildren, animalFamilyStatus } from "@/lib/animal-family";
import type { Animal } from "@/lib/farm-data";

const animal = (id: string, overrides: Partial<Animal> = {}): Animal => ({
  id, tag: id, name: null, species: "cow", breed: null, sex: "female", category: "cow", birth_date: null,
  arrival_date: "2020-01-01", estimated_age_months_at_arrival: null, mother_id: null, father_id: null,
  mother_relation_note: null, father_relation_note: null, purchase_date: null, purchase_price: null, seller_name: null,
  purchase_location: null, photo_path: null, source: "purchased", sire: null, milking_status: "none", life_status: "active",
  exit_date: null, exit_reason: null, sale_price: null, notes: null, updated_at: "2026-12-14T00:00:00Z", ...overrides,
});

describe("animal family relationships", () => {
  it("lists only children and keeps calving-linked mothers protected", () => {
    const mother = animal("mother");
    const child = animal("child", { mother_id: mother.id, mother_relation_note: "Born on farm" });
    const fatherChild = animal("father-child", { sex: "male", father_id: mother.id });
    const calvingChild = animal("calving-child");
    expect(animalFamilyChildren(mother, [mother, child, fatherChild, calvingChild], new Set(["child", "calving-child"])))
      .toEqual([
        { animal: calvingChild, role: "mother", note: null, removable: false },
        { animal: child, role: "mother", note: "Born on farm", removable: false },
        { animal: fatherChild, role: "father", note: null, removable: true },
      ]);
  });

  it("filters self, existing children, assigned same-role parents and ancestors", () => {
    const grandma = animal("grandma");
    const mother = animal("mother", { mother_id: grandma.id });
    const child = animal("child");
    const alreadyHasMother = animal("has-mother", { mother_id: grandma.id });
    const fatherAssigned = animal("father-assigned", { father_id: "another-father" });
    expect(animalFamilyCandidates(mother, [grandma, mother, child, alreadyHasMother, fatherAssigned], new Set(["child"])).map((row) => row.id))
      .toEqual(["father-assigned"]);

    const male = animal("male-parent", { sex: "male" });
    expect(animalFamilyCandidates(male, [male, animal("has-father", { father_id: "other" }), animal("open")], new Set()).map((row) => row.id))
      .toEqual(["open"]);

    const datedParent = animal("dated-parent", { birth_date: "2020-01-01" });
    const olderAnimal = animal("older", { birth_date: "2019-12-31" });
    const sameDayAnimal = animal("same-day", { birth_date: "2020-01-01" });
    const youngerAnimal = animal("younger", { birth_date: "2020-01-02" });
    expect(animalFamilyCandidates(datedParent, [datedParent, olderAnimal, sameDayAnimal, youngerAnimal], new Set()).map((row) => row.id))
      .toEqual(["younger"]);
  });

  it("uses animal species, category and status to produce family labels", () => {
    expect(animalFamilyCategory(animal("buffalo", { species: "buffalo" }))).toBe("Buffalo");
    expect(animalFamilyCategory(animal("heifer", { category: "heifer" }))).toBe("Heifer");
    expect(animalFamilyStatus(animal("dry", { milking_status: "dry" }))).toBe("Khushk");
    expect(animalFamilyStatus(animal("pregnant"), "pregnant")).toBe("Gaabhan");
  });

  it("filters and orders a 5,000-animal herd", () => {
    const parent = animal("parent", { tag: "PARENT" });
    const herd = Array.from({ length: 5_000 }, (_, index) => animal(`herd-${index}`, { tag: String(5_000 - index) }));
    const started = performance.now();
    const candidates = animalFamilyCandidates(parent, [parent, ...herd], new Set(["herd-0"]));
    const elapsedMs = performance.now() - started;

    expect(candidates).toHaveLength(4_999);
    expect(candidates[0].tag).toBe("1");
    expect(candidates.at(-1)?.tag).toBe("4999");
    expect(elapsedMs).toBeLessThan(1_000);
  });
});
