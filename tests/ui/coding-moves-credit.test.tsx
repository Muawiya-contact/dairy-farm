import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { CodingMovesCredit } from "@/components/CodingMovesCredit";

it("keeps the Settings credit to one Coding Moves Services link", () => {
  render(<CodingMovesCredit />);

  expect(screen.getByRole("link", { name: "Developed by Coding Moves Services" })).toHaveAttribute("href", "https://codingmoves.com/services");
  expect(screen.queryByText("contact@codingmoves.com")).not.toBeInTheDocument();
});
