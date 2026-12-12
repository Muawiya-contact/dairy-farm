import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkerDemoPortrait } from "@/components/WorkerDemoPortrait";
import { WorkerPortrait } from "@/components/WorkerCard";
import type { Worker } from "@/lib/workers";

describe("WorkerDemoPortrait", () => {
  it("renders an accessible illustrative fallback without a real uploaded photo", () => {
    render(<WorkerDemoPortrait name="Ramzan" />);
    expect(screen.getByRole("img", { name: "Ramzan ka demo portrait" })).toBeInTheDocument();
  });
});

describe("WorkerPortrait", () => {
  it("uses the same illustrative fallback in profile and card contexts", () => {
    render(<WorkerPortrait worker={{ id: "worker-1", name: "Ramzan", photo_path: null } as Worker} />);
    expect(screen.getByRole("img", { name: "Ramzan ka demo portrait" })).toBeInTheDocument();
  });
});
