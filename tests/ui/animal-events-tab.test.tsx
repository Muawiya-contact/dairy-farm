import { fireEvent, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import AnimalEventsTab from "@/components/AnimalEventsTab";
import type { TimelineItem, UpcomingItem } from "@/lib/animal-timeline";
import { renderWithQuery } from "./utils";

const item = (id: string, source: TimelineItem["source"], date: string): TimelineItem => ({ id, source, date, kind: source, title: `${source} ${id}`, detail: "Details", actionLabel: `View in ${source}`, actionUrl: `/janwar/?tab=${source}`, editable: source === "farm" });
const upcoming: UpcomingItem[] = [{ ...item("late", "health", "2026-12-12"), daysLeft: -2, severity: "overdue" }];

it("renders upcoming separately, filters history by source and range, and keeps farm rows editable", () => {
  const onEditFarm = vi.fn();
  renderWithQuery(<AnimalEventsTab today="2026-12-14" upcoming={upcoming} items={[
    item("milk", "milk", "2026-12-14"), item("farm", "farm", "2026-12-13"), item("old", "weight", "2026-07-01"),
  ]} onEditFarm={onEditFarm} />);
  expect(screen.getByRole("heading", { name: "Aane wale / Upcoming" })).toBeInTheDocument();
  expect(screen.getByText("2 din late")).toBeInTheDocument();
  expect(screen.getByText("milk milk")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Farm" }));
  expect(screen.getByText("farm farm")).toBeInTheDocument();
  expect(screen.queryByText("milk milk")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  fireEvent.change(screen.getByLabelText("History date range"), { target: { value: "30" } });
  expect(screen.queryByText("weight old")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(onEditFarm).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: /Add Event/i })).not.toBeInTheDocument();
});
