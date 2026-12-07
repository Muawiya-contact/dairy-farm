import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { fixtures, farmMocks, makeFarmData, renderWithQuery } from "./utils";
import FarmMilk from "@/components/FarmMilk";
import FarmCustomers from "@/components/FarmCustomers";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/FarmObservances", () => ({ FarmObservances: () => null }));

it("shows milk and khata customers by sort order, then name", async () => {
  const base = { ...fixtures.customer, kind: "regular", opening_date: "2025-01-01", active: true };
  const customers = [
    { ...base, id: "c3", name: "Zara", sort_order: 2 },
    { ...base, id: "c1", name: "Bilal", sort_order: 1 },
    { ...base, id: "c2", name: "Ali", sort_order: 1 },
  ];
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ customers, balances: [], reports: [] }), error: null });
  const milk = renderWithQuery(<FarmMilk />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Khata Sale" }));
  const customerOptions = screen.getByRole("listbox", { name: "Khata customers" });
  expect(within(customerOptions).getAllByRole("option").map((element) => element.querySelector("span")?.textContent))
    .toEqual(["Ali", "Bilal", "Zara"]);
  milk.unmount();
  renderWithQuery(<FarmCustomers />);
  expect(screen.getAllByRole("link", { name: /(?:Ali|Bilal|Zara)/ }).map((element) => element.getAttribute("href")))
    .toEqual(["/khata?id=c2", "/khata?id=c1", "/khata?id=c3"]);
});
