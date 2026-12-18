import { render, type RenderOptions } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactElement } from "react";
import { vi } from "vitest";

const fixtures = vi.hoisted(() => ({
  today: "2026-10-16",
  cow: { id: "animal-1", tag: "101", name: "Gaye 101", species: "cow", sex: "female",
    category: "cow", milking_status: "milking", life_status: "active", source: "purchased",
    arrival_date: "2025-01-01", birth_date: "2023-01-01", updated_at: "2026-10-15T12:00:00Z" },
  account: { id: "account-1", name: "Farm galla", kind: "cash", active: true, is_farm_cash: true, opening_date: "2025-01-01" },
  customer: { id: "customer-1", name: "Naqd", kind: "cash", default_morning: 0, default_noon: 0, default_evening: 0 },
}));

const farmMocks = vi.hoisted(() => ({
  useFarmData: vi.fn(),
  canManageVeterinaryDetails: vi.fn(() => Promise.resolve(true)),
  saveMilkEntry: vi.fn(),
  correctMilkEntry: vi.fn(),
  loadMilkDayDistribution: vi.fn(() => Promise.resolve({ report_date: fixtures.today, opening_litres: 0, produced_litres: 0, available_litres: 0, khata_litres: 0, cash_litres: 0, free_litres: 0, farm_use_litres: 0, wasted_litres: 0, allocated_litres: 0, remaining_litres: 0, khata_amount: 0, cash_sale_amount: 0, cash_received: 0, shifts: [] })),
  updateCustomerProfile: vi.fn(),
  recordCustomerPayment: vi.fn(),
  finalizeCustomerKhata: vi.fn(),
  recordCustomerBalanceAdjustment: vi.fn(),
  reopenCustomerKhata: vi.fn(),
  getCustomerClosureHistory: vi.fn(),
  customerMonthReport: vi.fn(),
  closeAnimal: vi.fn(),
  updateAnimal: vi.fn(),
  recordHealthEvent: vi.fn(),
  correctMilkWithdrawal: vi.fn(),
  loadMilkWithdrawalOverview: vi.fn(() => Promise.resolve([] as { animal_id: string; tag: string; name: string | null; withdrawal_until: string }[])),
  loadHerdAlerts: vi.fn(() => Promise.resolve([])),
}));
const supabaseMocks = vi.hoisted(() => ({ getSupabase: vi.fn() }));
export { fixtures, farmMocks, supabaseMocks };

vi.mock("@/lib/farm-data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/farm-data")>()),
  ...farmMocks,
}));
vi.mock("@/lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase")>()),
  ...supabaseMocks,
}));

export function makeFarmData(overrides: Record<string, unknown> = {}) {
  return {
    today: fixtures.today,
    animals: [fixtures.cow],
    accounts: [fixtures.account],
    customers: [fixtures.customer],
    shifts: [], animalMilk: [], deliveries: [], dispositions: [], rates: [], settings: {}, animalStatus: [],
    milkShiftConfig: [{ effective_from: fixtures.today, noon_enabled: true }],
    health: [], healthAttachments: [], milkWithdrawals: [], inseminations: [], calvings: [], calvingOffspring: [], animalCareTasks: [], animalWeights: [], animalFeed: [], animalIncome: [], categories: [], alerts: [],
    ...overrides,
  };
}

export function renderWithQuery(ui: ReactElement, options?: Omit<RenderOptions, "wrapper">, veterinaryAccess = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryDefaults(["veterinary-details-access"], { staleTime: Infinity });
  client.setQueryData(["veterinary-details-access"], veterinaryAccess);
  const rendered = render(ui, { wrapper: ({ children }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>, ...options });
  return { ...rendered, client };
}
