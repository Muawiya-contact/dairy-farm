import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { DateFormatHint } from "@/components/DateFormatHint";

it("explains native date and month formats with a visible example", () => {
  render(<><DateFormatHint kind="month" /><DateFormatHint kind="date" optional /></>);

  expect(screen.getByLabelText("Maheena format")).toBeInTheDocument();
  expect(screen.getByLabelText("Tareekh ka format")).toBeInTheDocument();
  expect(screen.getByText("Calendar se maheena chunein; misal: November 2026.")).toBeInTheDocument();
  expect(screen.getByText("Calendar se tareekh chunein; app isay 2 Oct 2026 ke format mein dikhati hai. Yeh khali bhi reh sakti hai.")).toBeInTheDocument();
});
