import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import AnimalMilkGraphTab, { type MilkGraphDay } from "@/components/AnimalMilkGraphTab";
import { renderWithQuery } from "./utils";

const records = (count: number): MilkGraphDay[] => Array.from({ length: count }, (_, index) => {
  const date = new Date(Date.UTC(2026, 10, 13 + index));
  return { date: date.toISOString().slice(0, 10), litres: 18 + (index % 6) };
});

it("shows the empty state for zero entries", () => {
  renderWithQuery(<AnimalMilkGraphTab today="2026-12-12" records={[]} />);
  expect(screen.getByText("Is muddat mein doodh ki entry nahi")).toBeInTheDocument();
  expect(screen.getAllByText("—")).toHaveLength(3);
});

it("uses slim bars for two entries", () => {
  renderWithQuery(<AnimalMilkGraphTab today="2026-12-12" records={records(2)} />);
  expect(screen.queryByRole("img", { name: "Milk trend chart" })).not.toBeInTheDocument();
  expect(screen.getAllByText(/L$/).length).toBeGreaterThanOrEqual(2);
});

it("renders the smooth chart for thirty entries", () => {
  const { container } = renderWithQuery(<AnimalMilkGraphTab today="2026-12-12" records={records(30)} />);
  expect(screen.getByRole("img", { name: "Milk trend chart" })).toBeInTheDocument();
  expect(container.querySelectorAll("svg title")).toHaveLength(30);
});

it("updates the selected range accessibly and labels its recorded-day average", async () => {
  const user = userEvent.setup();
  const { container } = renderWithQuery(<AnimalMilkGraphTab today="2026-12-12" records={records(30)} />);
  expect(screen.getByText("7 din ka ausat (darj din)")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "30 din" })).toHaveAttribute("aria-pressed", "true");

  await user.click(screen.getByRole("button", { name: "7 din" }));
  expect(screen.getByRole("button", { name: "7 din" })).toHaveAttribute("aria-pressed", "true");
  expect(container.querySelectorAll("svg title")).toHaveLength(7);

  await user.click(screen.getByRole("button", { name: "90 din" }));
  expect(screen.getByRole("button", { name: "90 din" })).toHaveAttribute("aria-pressed", "true");
  expect(container.querySelectorAll("svg title")).toHaveLength(30);
});
