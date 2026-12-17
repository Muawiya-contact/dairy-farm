import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { CompanyRateBandFields } from "@/components/CompanyRateBandFields";

it("loads existing quality bands, warns before resaving, and keeps add/remove/edit form data in sync", async () => {
  const user = userEvent.setup();
  const { container } = render(<CompanyRateBandFields hasExisting initialBands={[
    { metric: "fat_percent", min_value: "3", max_value: "4", adjustment_per_litre: "5.25" },
  ]} />);
  const serialized = () => JSON.parse((container.querySelector('input[name="bands"]') as HTMLInputElement).value);

  expect(screen.getByRole("status").textContent).toContain("Is tareekh ka rate pehle se hai");
  expect(screen.getByLabelText("Band minimum 1")).toHaveValue(3);
  expect(screen.getByLabelText("Band maximum 1")).toHaveValue(4);
  expect(serialized()).toEqual([{ metric: "fat_percent", min_value: "3", max_value: "4", adjustment_per_litre: "5.25" }]);

  await user.click(screen.getByRole("button", { name: "Add quality band" }));
  await user.type(screen.getByLabelText("Band minimum 2"), "8");
  await user.type(screen.getByLabelText("Band maximum 2"), "9");
  await user.type(screen.getByLabelText("Rate adjustment 2"), "-2");
  expect(serialized()).toHaveLength(2);

  await user.click(screen.getByRole("button", { name: "Remove quality band 2" }));
  expect(serialized()).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Rate adjustment 1"), { target: { value: "6.50" } });
  expect(serialized()[0]).toMatchObject({ metric: "fat_percent", min_value: "3", max_value: "4", adjustment_per_litre: "6.50" });
});
