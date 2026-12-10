import { expect, it } from "vitest";
import { herdOverview } from "@/lib/herd-overview";
import type { Animal } from "@/lib/farm-data";
import { fixtures } from "./ui/utils";

it("counts overlapping herd statuses once in the distribution and ranks only a shared day of recorded milk", () => {
  const first: Animal = { ...(fixtures.cow as Animal), id: "first", tag: "1", milking_status: "milking" };
  const second = { ...first, id: "second", tag: "2" };
  const sold = { ...first, id: "sold", life_status: "sold" as const };
  const today = "2026-12-10";
  const yesterday = "2026-12-09";
  const shift = { total_litres: 10, notes: null, updated_at: "", mode: "per_animal" as const };
  const overview = herdOverview({
    health: [], alerts: [],
    today, animals: [first, second, sold],
    animalStatus: [{ id: first.id, breeding_status: "pregnant", service_date: null, calving_due: null }],
    shifts: [
      { ...shift, id: "old", milk_date: yesterday, shift: "morning" },
      { ...shift, id: "am", milk_date: today, shift: "morning" },
      { ...shift, id: "pm", milk_date: today, shift: "evening" },
    ],
    animalMilk: [
      { id: "1", shift_id: "old", animal_id: first.id, litres: 30 },
      { id: "2", shift_id: "am", animal_id: second.id, litres: 1.1 },
      { id: "3", shift_id: "pm", animal_id: second.id, litres: 2.2 },
      { id: "4", shift_id: "am", animal_id: sold.id, litres: 50 },
    ],
  });

  expect(overview.counts).toMatchObject({ pregnant: 1, milking: 2 });
  expect(overview.distribution).toEqual({ milking: 1, pregnant: 1, dry: 0, calves: 0, other: 0 });
  expect(overview.milkDate).toBe(today);
  expect(overview.producers).toEqual([{ animal: second, litres: 3.3 }]);
});
