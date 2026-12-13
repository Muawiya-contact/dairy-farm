import { describe, expect, it } from "vitest";
import { buildAnimalTimeline, buildUpcoming, currentStatusDays, filterAnimalTimeline, pageAnimalTimeline, type TimelineData } from "@/lib/animal-timeline";
import type { Animal } from "@/lib/farm-data";

const animal: Animal = {
  id: "animal-1", tag: "101", name: null, species: "cow", breed: "Sahiwal", sex: "female", category: "cow",
  birth_date: "2024-01-01", arrival_date: "2024-01-03", estimated_age_months_at_arrival: null, mother_id: null,
  purchase_date: null, purchase_price: 300000, seller_name: null, purchase_location: null, photo_path: null,
  source: "purchased", sire: null, milking_status: "milking", life_status: "active", exit_date: null,
  exit_reason: null, sale_price: null, notes: "Check appetite", updated_at: "2026-12-10T10:00:00Z",
};
const base: TimelineData = { milk: [], weights: [], health: [], inseminations: [], calvings: [], careTasks: [], status: undefined, alerts: [] };

describe("animal profile timeline", () => {
  it("builds farm and note history even when module sources are empty", () => {
    const rows = buildAnimalTimeline(animal, base, "2026-12-14");
    expect(rows.map((row) => row.kind)).toEqual(["note", "arrival", "birth"]);
  });

  it("aggregates all milk sessions to one daily row and computes chronological weight change", () => {
    const data: TimelineData = {
      ...base,
      milk: [
        { id: "m1", animal_id: animal.id, shift_id: "s1", litres: 6.5, shift: { id: "s1", milk_date: "2026-12-14", shift: "morning", total_litres: 6.5, mode: "per_animal", notes: null, updated_at: "2026-12-14T09:00:00Z", fat_percent: null, snf_percent: null, lr: null, temperature_c: null } },
        { id: "m2", animal_id: animal.id, shift_id: "s2", litres: 5.9, shift: { id: "s2", milk_date: "2026-12-14", shift: "evening", total_litres: 5.9, mode: "per_animal", notes: null, updated_at: "2026-12-14T18:00:00Z", fat_percent: null, snf_percent: null, lr: null, temperature_c: null } },
      ],
      weights: [
        { id: "w1", animal_id: animal.id, weight_date: "2026-12-12", weight_kg: 500, notes: null, created_at: "2026-12-12T10:00:00Z" },
        { id: "w2", animal_id: animal.id, weight_date: "2026-12-14", weight_kg: 600, notes: null, created_at: "2026-12-14T10:00:00Z" },
      ],
    };
    const rows = buildAnimalTimeline(animal, data, "2026-12-14");
    expect(rows.filter((row) => row.source === "milk")).toHaveLength(1);
    expect(rows.find((row) => row.source === "milk")?.title).toBe("Aaj ka doodh: 12.4 L");
    expect(rows.find((row) => row.id === "weight:w2")?.detail).toContain("+100.00 kg");
    expect(rows.slice(0, 2).map((row) => row.source)).toEqual(["weight", "milk"]);
  });

  it("sorts upcoming overdue first and excludes completed care and inactive animals", () => {
    const status = { id: animal.id, breeding_status: "pregnant", service_date: "2026-11-01", calving_due: "2027-08-08", ultrasound_due: "2026-12-10", checkup_due: null, dry_off_due: null, last_calving_date: null };
    const overdue = { id: "care-1", animal_id: animal.id, category: "vaccination", title: "FMD", due_date: "2026-12-12", completed_date: null, completion_notes: null, notes: null, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" };
    const upcoming = buildUpcoming(animal, { ...base, status, careTasks: [overdue] }, "2026-12-14");
    expect(upcoming[0].daysLeft).toBe(-4);
    expect(upcoming.map((item) => item.source)).toContain("breeding");
    expect(buildUpcoming({ ...animal, life_status: "sold" }, { ...base, status, careTasks: [overdue] }, "2026-12-14")).toEqual([]);
  });

  it("uses the current pregnancy event for status age and ignores replaced health due dates", () => {
    const status = { id: animal.id, breeding_status: "pregnant", service_date: "2026-12-01", last_calving_date: "2026-01-01", ultrasound_due: null, checkup_due: null, dry_off_due: null, calving_due: null };
    const health = [
      { id: "old", animal_id: animal.id, kind: "vaccination", title: "FMD", event_date: "2026-01-01", next_due_date: "2026-02-01", vet: null, cost: 0, created_at: "2026-01-01T00:00:00Z", expense_id: null, medicine: null, notes: null },
      { id: "new", animal_id: animal.id, kind: "vaccination", title: "FMD", event_date: "2026-11-01", next_due_date: "2027-05-01", vet: null, cost: 0, created_at: "2026-11-01T00:00:00Z", expense_id: null, medicine: null, notes: null },
    ];
    const upcoming = buildUpcoming(animal, { ...base, status, health }, "2026-12-14");
    expect(upcoming.filter((item) => item.source === "health")).toHaveLength(1);
    expect(upcoming.find((item) => item.source === "health")?.id).toBe("health-due:new");
    expect(currentStatusDays(animal, status, "2026-12-14")).toBe(13);
  });

  it("does not retain dry-off or calving tasks after the animal has completed them", () => {
    const status = { id: animal.id, breeding_status: "pregnant", service_date: "2026-01-01", calving_due: "2026-10-01", ultrasound_due: null, checkup_due: null, dry_off_due: "2026-07-01", last_calving_date: null };
    const completed = { ...animal, milking_status: "dry" } as Animal;
    const upcoming = buildUpcoming(completed, { ...base, status, calvings: [{ id: "calving", animal_id: animal.id, calving_date: "2026-10-02", outcome: "alive" } as TimelineData["calvings"][number]] }, "2026-12-14");
    expect(upcoming.filter((item) => item.kind === "dry_off" || item.kind === "calving")).toEqual([]);
  });

  it("filters history by source and date, pages 20 at a time, and calculates status days", () => {
    const rows = Array.from({ length: 22 }, (_, index) => ({ id: String(index), source: index % 2 ? "milk" as const : "health" as const, kind: "test", date: `2026-12-${String(14-index).padStart(2,"0")}`, title: "Event", detail: "", actionLabel: "View", actionUrl: "/" }));
    expect(filterAnimalTimeline(rows, "milk", "all", "2026-12-14")).toHaveLength(11);
    expect(filterAnimalTimeline(rows, "all", "30", "2026-12-14")).toHaveLength(22);
    expect(pageAnimalTimeline(rows, 1)).toEqual({ items: rows.slice(0, 20), hasMore: true });
    expect(currentStatusDays(animal, { id: animal.id, breeding_status: "pregnant", service_date: "2026-12-01", calving_due: null }, "2026-12-14")).toBe(13);
  });
});
