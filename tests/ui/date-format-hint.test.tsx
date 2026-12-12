import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { DateFormatHint } from "@/components/DateFormatHint";

it("explains native date and month formats with a visible example", async () => {
  const user = userEvent.setup();
  render(<><DateFormatHint kind="month" /><DateFormatHint kind="date" optional /></>);

  await user.click(screen.getByRole("button", { name: "Maheena format" }));
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Calendar se maheena chunein; misal: November 2026.");

  await user.click(screen.getByRole("button", { name: "Tareekh ka format" }));
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Calendar se tareekh chunein; app isay 2 Oct 2026 ke format mein dikhati hai. Yeh khali bhi reh sakti hai.");
});
