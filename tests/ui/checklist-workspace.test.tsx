import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { ChecklistWorkspace } from "@/components/ChecklistWorkspace";

it("links the checklist workspace to each worker section", () => {
  render(<ChecklistWorkspace section="checklist" />);
  expect(screen.getByRole("link", { name: "Mazdoor" })).toHaveAttribute("href", "/workers");
  expect(screen.getByRole("link", { name: "Rozana Checklist" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Task Templates" })).toHaveAttribute("href", "/workers/templates");
  expect(screen.getByRole("link", { name: "Task History" })).toHaveAttribute("href", "/workers/history");
});

it("updates the selected status filter in the checklist preview", async () => {
  const user = userEvent.setup();
  render(<ChecklistWorkspace section="checklist" />);
  await user.click(screen.getByRole("button", { name: "Late" }));
  expect(screen.getByRole("button", { name: "Late" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Sab" })).toHaveAttribute("aria-pressed", "false");
});

it("warns when the history range is reversed", async () => {
  const user = userEvent.setup();
  render(<ChecklistWorkspace section="history" />);
  const end = screen.getByLabelText("Aakhir");
  await user.clear(end);
  expect(screen.getByRole("alert")).toHaveTextContent("Sahi tareekh");
});
