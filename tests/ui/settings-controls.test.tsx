import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { useState } from "react";
import { CoinsIcon } from "@/components/icons";
import { NumberStepper, SettingsSwitch } from "@/components/settings/controls";

it("keeps steppers inside their limits while allowing typed values", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  function StepperHarness() {
    const [value, setValue] = useState("5");
    return <NumberStepper id="alert" label="Alert threshold" value={value} min={5} max={80} suffix="%" onChange={(next) => { setValue(next); onChange(next); }} />;
  }
  render(<StepperHarness />);
  const input = screen.getByRole("spinbutton", { name: "Alert threshold" });
  expect(screen.getByRole("button", { name: "Alert threshold: kam karein" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Alert threshold: barhayein" }));
  expect(onChange).toHaveBeenCalledWith("6");
  await user.clear(input);
  await user.type(input, "80");
  expect(onChange).toHaveBeenLastCalledWith("80");
  expect(screen.getByRole("button", { name: "Alert threshold: barhayein" })).toBeDisabled();
});

it("supports switch state changes from the keyboard", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<SettingsSwitch label="Gyarhwin reminder" checked={false} onChange={onChange} />);
  const toggle = screen.getByRole("switch", { name: "Gyarhwin reminder" });
  toggle.focus();
  await user.keyboard(" ");
  expect(onChange).toHaveBeenCalledWith(true);
});

it("shows a field icon beside the stepper label when one is provided", () => {
  const { container } = render(<NumberStepper id="rate" label="Milk rate" icon={CoinsIcon} value="150" min={0.01} max={1000} onChange={() => {}} />);
  expect(container.querySelector("label svg")).toBeInTheDocument();
});
