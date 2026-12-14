import type { Animal } from "./farm-data";
import { compareAnimalTags } from "./animal-life";

export type AnimalParentRole = "mother" | "father";
export type AnimalFamilyChild = {
  animal: Animal;
  role: AnimalParentRole;
  note: string | null;
  removable: boolean;
};

export function animalFamilyChildren(parent: Animal, animals: Animal[], calvingChildIds: Set<string>): AnimalFamilyChild[] {
  const children = new Map<string, AnimalFamilyChild>();
  const byId = new Map(animals.map((animal) => [animal.id, animal]));
  for (const animal of animals) {
    if (animal.mother_id === parent.id) {
      children.set(animal.id, {
        animal, role: "mother", note: animal.mother_relation_note ?? null,
        removable: !calvingChildIds.has(animal.id),
      });
    } else if (animal.father_id === parent.id) {
      children.set(animal.id, {
        animal, role: "father", note: animal.father_relation_note ?? null, removable: true,
      });
    }
  }
  for (const childId of calvingChildIds) {
    if (children.has(childId)) continue;
    const animal = byId.get(childId);
    if (animal) children.set(childId, { animal, role: "mother", note: null, removable: false });
  }
  return [...children.values()].sort((a, b) => compareAnimalTags(a.animal, b.animal));
}

/**
 * Children already related to this parent, candidates that already have this
 * parent role, and the parent's ancestors are excluded before showing choices.
 */
export function animalFamilyCandidates(parent: Animal, animals: Animal[], existingChildIds: Set<string>): Animal[] {
  const role: AnimalParentRole = parent.sex === "female" ? "mother" : "father";
  const ancestors = new Set<string>();
  const byId = new Map(animals.map((animal) => [animal.id, animal]));
  const pending = [parent.mother_id, parent.father_id].filter((id): id is string => Boolean(id));
  while (pending.length) {
    const id = pending.pop()!;
    if (id === parent.id || ancestors.has(id)) continue;
    ancestors.add(id);
    const ancestor = byId.get(id);
    if (ancestor?.mother_id) pending.push(ancestor.mother_id);
    if (ancestor?.father_id) pending.push(ancestor.father_id);
  }

  return animals.filter((animal) => animal.id !== parent.id
    && !existingChildIds.has(animal.id)
    && !ancestors.has(animal.id)
    && !(parent.birth_date && animal.birth_date && animal.birth_date <= parent.birth_date)
    && (role === "mother" ? !animal.mother_id : !animal.father_id))
    .sort(compareAnimalTags);
}

export function animalFamilyCategory(animal: Pick<Animal, "species" | "category">): string {
  if (animal.category === "heifer") return "Heifer";
  if (animal.category === "calf") return "Calf";
  if (animal.category === "bull") return "Bull";
  return animal.species === "buffalo" ? "Buffalo" : "Cow";
}

export function animalFamilyStatus(animal: Animal, breedingStatus?: string): string {
  const status = animal.herd_status;
  if (status === "pregnant" || breedingStatus === "pregnant") return "Gaabhan";
  if (status === "dry" || animal.milking_status === "dry") return "Khushk";
  if (status === "milking" || animal.milking_status === "milking") return "Doodh de rahi";
  if (status === "calf" || animal.category === "calf") return "Bacha";
  if (status === "breeder" || animal.category === "bull") return "Breeder";
  if (status === "pre_milk") return "Doodh se pehle";
  if (status === "other" || animal.milking_status === "none") return "Ghair doodh wala";
  return status || "Status darj nahi";
}
