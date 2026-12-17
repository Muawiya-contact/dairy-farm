import { fireEvent, screen, waitFor } from "@testing-library/react";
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

it("closes on outside pointer and Escape while keeping inside clicks open", async () => {
  renderWithQuery(<HerdReminders />);
  fireEvent.click(await screen.findByRole("button", { name: "2 unread notifications" }));
  const panel = await screen.findByRole("region", { name: "Farm notifications" });
  fireEvent.pointerDown(panel);
  expect(screen.getByRole("region", { name: "Farm notifications" })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("region", { name: "Farm notifications" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "2 unread notifications" }));
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("region", { name: "Farm notifications" })).not.toBeInTheDocument();
});
