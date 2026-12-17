import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQuery, supabaseMocks } from "./utils";
import SettingsPage from "@/app/settings/page";

const settingsMocks = vi.hoisted(() => ({ getSettings: vi.fn(), getSettingsWithSignal: vi.fn(), getSettingsWithLogoWithSignal: vi.fn(), updateSettings: vi.fn(), getAccountsPage: vi.fn(), getMonthLocks: vi.fn(), getMonthLocksWithSignal: vi.fn() }));
vi.mock("@/lib/settings", async (original) => ({
  ...(await original<typeof import("@/lib/settings")>()),
  ...settingsMocks,
}));
vi.mock("@/lib/accounts", async (original) => ({ ...(await original<typeof import("@/lib/accounts")>()), getAccountsPage: settingsMocks.getAccountsPage }));
vi.mock("@/lib/month-close", async (original) => ({ ...(await original<typeof import("@/lib/month-close")>()), getMonthLocks: settingsMocks.getMonthLocks, getMonthLocksWithSignal: settingsMocks.getMonthLocksWithSignal }));

const settings = {
  id: 1,
  farm_name: "Test Farm",
  owner_name: "Owner",
  contact_phone: "",
  go_live_date: null,
  default_milk_rate: 180,
  ultrasound_days: 30,
  checkup_days: 75,
  dry_off_days: 210,
  calving_days: 270,
  fresh_days: 60,
  reminder_days: 7,
  calving_reminder_days: 30,
  milk_drop_threshold_percent: 20,
  mastitis_repeat_window_days: 30,
  inventory_expiry_warning_days: 30,
  whatsapp_footer: "Shukriya",
  gyarhwin_reminder_enabled: true,
  hijri_date_adjustment: 0,
  eid_fitr_start_date: null,
  eid_adha_start_date: null,
  last_backup_at: null,
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, "", "/settings/?section=milk");
  localStorage.setItem("farm-settings-section", "milk");
  settingsMocks.getSettings.mockResolvedValue(settings);
  settingsMocks.getSettingsWithSignal.mockResolvedValue(settings);
  settingsMocks.getSettingsWithLogoWithSignal.mockResolvedValue(settings);
  settingsMocks.updateSettings.mockImplementation(async (values) => ({ ...settings, ...values }));
  settingsMocks.getAccountsPage.mockResolvedValue({ accounts: [], count: 0, page: 0, pageSize: 20 });
  settingsMocks.getMonthLocks.mockResolvedValue([]);
  settingsMocks.getMonthLocksWithSignal.mockResolvedValue([]);
  supabaseMocks.getSupabase.mockReturnValue({
    rpc: vi.fn().mockReturnValue({
      abortSignal: vi.fn().mockResolvedValue({ data: true, error: null }),
    }),
  } as never);
});

it("lets the owner save a changed milk-drop threshold while the milk section is open", async () => {
  const user = userEvent.setup();
  renderWithQuery(<SettingsPage />);

  const threshold = await screen.findByLabelText("Doodh kami alert");
  expect(screen.getByRole("button", { name: "Save karein" })).toBeVisible();
  await user.clear(threshold);
  await user.type(threshold, "35");
  await user.click(screen.getByRole("button", { name: "Save karein" }));

  expect(settingsMocks.updateSettings).toHaveBeenCalledOnce();
  expect(settingsMocks.updateSettings.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ milk_drop_threshold_percent: 35 }));
  expect(await screen.findByRole("status")).toHaveTextContent("Settings save ho gayi");
});

it("opens the section whose field keyword matches an offline search", async () => {
  localStorage.removeItem("farm-settings-section");
  window.history.replaceState({}, "", "/settings/");
  const user = userEvent.setup();
  renderWithQuery(<SettingsPage />);
  const search = await screen.findByRole("searchbox", { name: "Setting dhoondein" });
  await user.type(search, "Eid");
  const reminder = await screen.findByRole("button", { name: /Yaad-dihani/ });
  await user.click(reminder);
  expect(await screen.findByLabelText(/Eid ul Fitr ka pehla din/)).toBeInTheDocument();
});

it("labels the language selector as beta", async () => {
  window.history.replaceState({}, "", "/settings/?section=language");
  renderWithQuery(<SettingsPage />);

  expect(await screen.findByRole("heading", { name: "Zabaan" })).toBeVisible();
  expect(screen.getByText("Beta")).toBeVisible();
});

it("labels the Eid date settings as beta", async () => {
  window.history.replaceState({}, "", "/settings/?section=reminders");
  renderWithQuery(<SettingsPage />);

  expect(await screen.findByRole("heading", { name: /Eid ki tareekhein/ })).toBeVisible();
  expect(screen.getByText("Beta")).toBeVisible();
});

it("opens a section from its static-export query deep link", async () => {
  localStorage.removeItem("farm-settings-section");
  window.history.replaceState({}, "", "/settings/?section=reminders");
  renderWithQuery(<SettingsPage />);
  await screen.findByRole("searchbox", { name: "Setting dhoondein" });
  expect(await screen.findByLabelText(/Eid ul Adha ka pehla din/)).toBeInTheDocument();
});

it("asks before switching sections with an unsaved field", async () => {
  window.history.replaceState({}, "", "/settings/?section=farm");
  const confirm = vi.fn().mockReturnValue(false);
  vi.stubGlobal("confirm", confirm);
  const user = userEvent.setup();
  renderWithQuery(<SettingsPage />);
  const farmName = await screen.findByLabelText("Farm ka naam");
  await user.type(farmName, " QA");
  await user.click(screen.getByRole("button", { name: /Doodh ke auqaat/ }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Farm ka naam")).toBeInTheDocument();
  vi.unstubAllGlobals();
});
