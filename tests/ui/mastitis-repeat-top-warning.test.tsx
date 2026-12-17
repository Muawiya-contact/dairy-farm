import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { MastitisRepeatTopWarning } from "@/components/MastitisRepeatTopWarning";
import { farmMocks, renderWithQuery, supabaseMocks } from "./utils";

const mocks = vi.hoisted(() => ({
  loadMastitisTopAlerts: vi.fn(),
  markMastitisRepeatAlertSeen: vi.fn(),
  mastitisClientId: vi.fn(() => "client-1"),
}));

vi.mock("@/lib/mastitis", async (original) => ({
  ...(await original<typeof import("@/lib/mastitis")>()),
  ...mocks,
}));

const alert = {
  alert_id: "mastitis:repeat:animal-1:case-2", animal_id: "animal-1", tag: "QA-104", name: "Gauri",
  latest_case_id: "case-2", previous_case_id: "case-1", latest_date: "2026-12-13", previous_date: "2026-12-01",
  same_quarter: true, repeated_quarters: ["AB"], days_between: 12,
};

beforeEach(() => {
  farmMocks.canManageVeterinaryDetails.mockResolvedValue(true);
  mocks.loadMastitisTopAlerts.mockReset();
  mocks.markMastitisRepeatAlertSeen.mockReset().mockResolvedValue(undefined);
  mocks.mastitisClientId.mockReturnValue("client-1");
  const response = Promise.resolve({ data: true, error: null });
  supabaseMocks.getSupabase.mockReturnValue({ rpc: vi.fn(() => Object.assign(response, { abortSignal: () => response })) } as never);
});

it("shows the top warning once, links to the animal tab, and remembers dismissal", async () => {
  const user = userEvent.setup();
  mocks.loadMastitisTopAlerts.mockResolvedValueOnce([alert]).mockResolvedValueOnce([]);
  renderWithQuery(<MastitisRepeatTopWarning enabled />);

  expect(await screen.findByRole("status")).toHaveTextContent("QA-104 · Mastitis dobara · Pichlay case se 12 din baad · AB dono baar");
  expect(screen.getByRole("link", { name: "Mastitis tab kholein" })).toHaveAttribute("href", "/janwar?id=animal-1&sehat=mastitis");
  await user.click(screen.getByRole("button", { name: "Mastitis alert band karein" }));
  await waitFor(() => expect(mocks.markMastitisRepeatAlertSeen).toHaveBeenCalledWith(alert.alert_id, "client-1"));
  await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
});

it("dismisses the active top warning with Escape", async () => {
  const user = userEvent.setup();
  mocks.loadMastitisTopAlerts.mockResolvedValueOnce([alert]).mockResolvedValueOnce([]);
  renderWithQuery(<MastitisRepeatTopWarning enabled />);
  await screen.findByRole("status");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(mocks.markMastitisRepeatAlertSeen).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
});
