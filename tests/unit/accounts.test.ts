import { expect, it, vi } from "vitest";
import { getAccountOpeningBalanceTotal, getAccountsPage, updateAccount, validateAccount } from "../../src/lib/accounts";
import { getSupabase } from "../../src/lib/supabase";
import { addDays, todayPK } from "../../src/lib/dates";

vi.mock("../../src/lib/supabase", () => ({ getSupabase: vi.fn() }));

const account = { name: "Bank Alfalah", opening_balance: 100, opening_date: "2026-10-01", active: true };

it("keeps farm cash active and checks account inputs", () => {
  expect(validateAccount(account)).toBeNull();
  expect(validateAccount({ ...account, active: false }, true)).toContain("Farm galla");
  expect(validateAccount({ ...account, name: " " })).toContain("naam");
  expect(validateAccount({ ...account, opening_balance: Number.NaN })).toContain("balance");
  expect(validateAccount({ ...account, opening_balance: 1.234 })).toContain("2 decimal");
  expect(validateAccount({ ...account, opening_balance: 10_000_000_000 })).toContain("10 arab");
  expect(validateAccount({ ...account, opening_balance: -25.5 })).toBeNull();
  expect(validateAccount({ ...account, opening_date: addDays(todayPK(), 1) })).toContain("aaj se aage");
  expect(validateAccount(account, false, "bank", true)).toContain("Person qism");
  expect(validateAccount(account, false, "person", true)).toBeNull();
});

it("does not report success when an account disappears during update", async () => {
  const missing = { code: "PGRST116", message: "The result contains 0 rows" };
  const lookup = { select: () => ({ eq: () => ({ abortSignal: () => ({ single: async () => ({ data: { is_farm_cash: false, kind: "bank" }, error: null }) }) }) }) };
  const write = { update: () => ({ eq: () => ({ abortSignal: () => ({ select: () => ({ single: async () => ({ data: null, error: missing }) }) }) }) }) };
  vi.mocked(getSupabase).mockReturnValue({ from: vi.fn().mockReturnValueOnce(lookup).mockReturnValueOnce(write) } as unknown as ReturnType<typeof getSupabase>);

  await expect(updateAccount("removed-account", { ...account, is_owner: false })).rejects.toEqual(missing);
});

it("paginates the settings account list and applies its search on the server", async () => {
  const builder = {
    select: vi.fn(), order: vi.fn(), ilike: vi.fn(), range: vi.fn(),
  };
  builder.select.mockReturnValue(builder);
  builder.order.mockReturnValue(builder);
  builder.ilike.mockReturnValue(builder);
  builder.range.mockResolvedValue({ data: [{ id: "bank-21", name: "Bank Alfalah" }], error: null, count: 41 });
  vi.mocked(getSupabase).mockReturnValue({ from: vi.fn().mockReturnValue(builder) } as unknown as ReturnType<typeof getSupabase>);

  const result = await getAccountsPage(2, 20, "Bank");
  expect(builder.ilike).toHaveBeenCalledWith("name", "%Bank%");
  expect(builder.range).toHaveBeenCalledWith(40, 59);
  expect(result).toEqual({ accounts: [{ id: "bank-21", name: "Bank Alfalah" }], count: 41, page: 2, pageSize: 20 });
});

it("uses the RLS-filtered account pages when the role cannot execute the total RPC", async () => {
  const rpcError = { code: "42501", message: "permission denied for function account_opening_balance_total" };
  const rpc = vi.fn().mockReturnValue({ abortSignal: async () => ({ data: null, error: rpcError }) });
  let range: [number, number] = [0, 499];
  const builder = {
    select: vi.fn(), order: vi.fn(), range: vi.fn(), abortSignal: vi.fn(),
  };
  builder.select.mockReturnValue(builder);
  builder.order.mockReturnValue(builder);
  builder.range.mockImplementation((from: number, to: number) => { range = [from, to]; return builder; });
  builder.abortSignal.mockImplementation(async () => ({
    data: range[0] === 0
      ? Array.from({ length: 500 }, () => ({ opening_balance: 1 }))
      : [{ opening_balance: 3 }, { opening_balance: -1 }],
    error: null,
  }));
  vi.mocked(getSupabase).mockReturnValue({ rpc, from: vi.fn().mockReturnValue(builder) } as unknown as ReturnType<typeof getSupabase>);

  await expect(getAccountOpeningBalanceTotal()).resolves.toBe(502);
  expect(rpc).toHaveBeenCalledWith("account_opening_balance_total");
  expect(builder.range).toHaveBeenNthCalledWith(1, 0, 499);
  expect(builder.range).toHaveBeenNthCalledWith(2, 500, 999);
});
