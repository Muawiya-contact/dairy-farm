import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { CowIcon } from "@/components/icons";

it("uses the familiar cow-face artwork for animal navigation and herd headings", () => {
  const { container } = render(<CowIcon width={20} height={20} />);
  const icon = container.querySelector("svg");

  expect(icon).toHaveAttribute("viewBox", "0 0 24 24");
  expect(icon).not.toHaveClass("lucide-beef");
  expect(icon?.querySelectorAll("path")).toHaveLength(5);
});
