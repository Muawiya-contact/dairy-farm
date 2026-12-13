import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import AnimalWeightsTab from "@/components/AnimalWeightsTab";
import { animalWeightHistory, type AnimalWeightHistoryItem } from "@/lib/animal-weight-history";
import { renderWithQuery } from "./utils";

const records = (count: number): AnimalWeightHistoryItem[] => Array.from({ length: count }, (_, index) => ({
  id: `weight-${index}`, weight_date: `2026-${String(index + 8).padStart(2, "0")}-12`, weight_kg: 370 + index * 5,
  notes: index === count - 1 ? "Morning" : null, source: "measurement", created_at: `2026-${String(index + 8).padStart(2, "0")}-12T08:00:00Z`,
}));

it("shows the empty state and Add Weight link for zero records", () => {
  renderWithQuery(<AnimalWeightsTab history={[]} animalId="animal-1" />);
  expect(screen.getByText("Abhi koi wazan darj nahi")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Add Weight" })).toHaveAttribute("href", "/janwar/add-weight?animal=animal-1");
});

it("shows neutral previous/change values and one chart point for one record", () => {
  renderWithQuery(<AnimalWeightsTab history={records(1)} />);
  expect(screen.getByText("Total records").parentElement).toHaveTextContent("1");
  expect(screen.getAllByText("--").length).toBeGreaterThanOrEqual(2);
  expect(screen.getByRole("img", { name: "Weight trend chart" })).toBeInTheDocument();
});

it("shows the prior date's last weight when the latest date has repeat entries", () => {
  const history = animalWeightHistory([
    { id: "dec-12", animal_id: "animal-1", weight_date: "2026-12-12", weight_kg: 500, notes: null, created_at: "2026-12-12T10:00:00Z" },
    { id: "dec-14-first", animal_id: "animal-1", weight_date: "2026-12-14", weight_kg: 600, notes: null, created_at: "2026-12-14T08:00:00Z" },
    { id: "dec-14-latest", animal_id: "animal-1", weight_date: "2026-12-14", weight_kg: 600, notes: null, created_at: "2026-12-14T12:00:00Z" },
  ]);

  renderWithQuery(<AnimalWeightsTab history={history} />);

  expect(screen.getByText("Latest weight").parentElement).toHaveTextContent("600.00 kg");
  expect(screen.getByText("Previous weight").parentElement).toHaveTextContent("500.00 kg");
  expect(screen.getByText("Previous weight").parentElement).toHaveTextContent("12 Dec 2026");
  expect(screen.getByText("Weight change").parentElement).toHaveTextContent("+100.00 kg");
});

it("renders five newest-first rows and gain deltas", () => {
  renderWithQuery(<AnimalWeightsTab history={records(5)} />);
  expect(screen.getByText("Total records").parentElement).toHaveTextContent("5");
  expect(screen.getAllByRole("row")).toHaveLength(6);
  expect(screen.getAllByText(/↑ \+/).length).toBe(5);
  expect(screen.getByText("Morning")).toBeInTheDocument();
});
