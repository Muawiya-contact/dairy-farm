import { compareAnimalTags } from "./animal-life";
import type { FarmData } from "./farm-data";
import { sumMilkLitres } from "./milk-entry";

export function herdOverview(data: Pick<FarmData, "today" | "animals" | "animalStatus" | "health" | "shifts" | "animalMilk" | "alerts">) {
  const animals = data.animals.filter((animal) => animal.life_status === "active");
  const pregnant = new Set(data.animalStatus.filter((row) => row.breeding_status === "pregnant").map((row) => row.id));
  const treated = new Set(data.health.filter((row) => row.kind === "treatment" && row.treatment_start_date && row.treatment_end_date
    && row.treatment_start_date <= data.today && row.treatment_end_date >= data.today).map((row) => row.animal_id));
  const counts = { milking: 0, pregnant: 0, dry: 0, calves: 0, sick: 0 };
  const distribution = { milking: 0, pregnant: 0, dry: 0, calves: 0, other: 0 };
  for (const animal of animals) {
    const isPregnant = pregnant.has(animal.id);
    const isCalf = animal.category === "calf";
    if (animal.milking_status === "milking") counts.milking++;
    if (animal.milking_status === "dry") counts.dry++;
    if (isPregnant) counts.pregnant++;
    if (isCalf) counts.calves++;
    if (treated.has(animal.id)) counts.sick++;
    // Compare each animal once in the distribution, even when herd statuses overlap.
    const group = isCalf ? "calves" : isPregnant ? "pregnant" : animal.milking_status === "none" ? "other" : animal.milking_status;
    distribution[group]++;
  }

  const datesByShift = new Map(data.shifts.filter((row) => row.mode === "per_animal" && row.milk_date <= data.today).map((row) => [row.id, row.milk_date]));
  const animalsById = new Map(animals.map((animal) => [animal.id, animal]));
  const ranksByDate = new Map<string, Map<string, number[]>>();
  for (const row of data.animalMilk) {
    const date = datesByShift.get(row.shift_id);
    if (!date || !animalsById.has(row.animal_id)) continue;
    const producers = ranksByDate.get(date) ?? new Map<string, number[]>();
    const amounts = producers.get(row.animal_id) ?? [];
    amounts.push(Number(row.litres));
    producers.set(row.animal_id, amounts);
    ranksByDate.set(date, producers);
  }
  const milkDate = [...ranksByDate.keys()].sort().at(-1);
  const producers = [...(milkDate ? ranksByDate.get(milkDate)! : [])].map(([id, amounts]) => ({
    animal: animalsById.get(id)!,
    litres: sumMilkLitres(amounts),
  })).sort((a, b) => b.litres - a.litres || compareAnimalTags(a.animal, b.animal)).slice(0, 5);

  const alerts = data.alerts.filter((alert) => animalsById.has(alert.animal_id))
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.tag.localeCompare(b.tag));
  return { total: animals.length, counts, distribution, milkDate, producers, alerts };
}
