import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { farmMocks, renderWithQuery } from "./utils";
import { HerdReminders } from "@/components/HerdReminders";
import { todayPK } from "@/lib/dates";
import type { HerdAlert } from "@/lib/farm-data";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/farm-inventory", async (original) => ({
  ...(await original<typeof import("@/lib/farm-inventory")>()),
  getInventoryAlerts: vi.fn(() => Promise.resolve([])),
}));

const alerts: HerdAlert[] = [
  { alert_kind: "calving", severity: "overdue", due_date: "2026-10-14", animal_id: "animal-1", tag: "C-101", message: "C-101: bachay ki paidaish — 2 din late", days_left: -2 },
  { alert_kind: "care_task_vet", severity: "today", due_date: "2026-10-16", animal_id: "animal-2", tag: "C-102", message: "C-102: Vet check — Aaj", days_left: 0 },
];

beforeEach(() => {
  window.localStorage.clear();
  farmMocks.loadHerdAlerts.mockResolvedValue([...alerts] as never);
});

afterEach(() => window.localStorage.clear());

it("shows live alerts and updates unread state for individual and bulk reads", async () => {
  renderWithQuery(<HerdReminders />);
  const bell = await screen.findByRole("button", { name: "2 unread notifications" });
  fireEvent.click(bell);
  expect(await screen.findByRole("region", { name: "Farm notifications" })).toBeInTheDocument();
  expect(screen.getByText("Bachay ki paidaish · C-101")).toBeInTheDocument();
  expect(screen.getByText("C-102: Vet check — Aaj")).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: "Parh liya" })[0]);
  await waitFor(() => expect(screen.getByRole("button", { name: "1 unread notifications" })).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Sab parh liya" }));
  expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
  expect(screen.queryByLabelText("2 unread")).not.toBeInTheDocument();
  expect(screen.getAllByText("Parh liya")).toHaveLength(2);
  expect(JSON.parse(window.localStorage.getItem("farm-herd-reminders") ?? "null")).toEqual({ date: todayPK(), ids: expect.any(Array) });
});

it("marks a notification read when its animal link is opened", async () => {
  const onNavigate = vi.fn();
  renderWithQuery(<HerdReminders onNavigate={onNavigate} />);
  fireEvent.click(await screen.findByRole("button", { name: "2 unread notifications" }));
  fireEvent.click(await screen.findByRole("link", { name: /Bachay ki paidaish · C-101/ }));
  expect(onNavigate).toHaveBeenCalledWith(expect.anything(), "/janwar/?id=animal-1");
  expect(screen.queryByRole("region", { name: "Farm notifications" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "1 unread notifications" })).toBeInTheDocument();
});

it("shows one bell without a red unread badge when there are no alerts", async () => {
  farmMocks.loadHerdAlerts.mockResolvedValueOnce([]);
  renderWithQuery(<HerdReminders />);
  expect(await screen.findByRole("button", { name: "Notifications" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
  expect(await screen.findByText("Abhi koi farm notification nahi.")).toBeInTheDocument();
});

it("shows Mastitis repeat details in the bell and opens the animal's Mastitis tab", async () => {
  farmMocks.loadHerdAlerts.mockResolvedValueOnce([...alerts, {
    alert_id: "mastitis:repeat:animal-3:case-latest", alert_kind: "mastitis_repeat", severity: "today",
    due_date: "2026-10-15", animal_id: "animal-3", tag: "QA-104", message: "AB dono baar · Vet se mashwara karein.",
    days_left: 0, same_quarter: true, repeated_quarters: ["AB"], latest_case_id: "case-latest",
  }] as never);
  renderWithQuery(<HerdReminders />);

  fireEvent.click(await screen.findByRole("button", { name: "3 unread notifications" }));
  const link = await screen.findByRole("link", { name: /Mastitis dobara · QA-104/ });
  expect(link).toHaveAttribute("href", "/janwar/?id=animal-3&sehat=mastitis");
  expect(link).toHaveTextContent("AB dono baar");
  fireEvent.click(within(link.parentElement!).getByRole("button", { name: "Parh liya" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "2 unread notifications" })).toBeInTheDocument());
  expect(within(link.closest("li")!).getByText("Parh liya")).toBeInTheDocument();
});
