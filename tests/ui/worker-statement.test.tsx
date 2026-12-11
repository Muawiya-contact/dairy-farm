import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkerStatement } from "@/components/WorkerProfile";
import type { LoadedFarmSettings } from "@/lib/settings";
import type { Worker } from "@/lib/workers";
import type { WorkerTransaction } from "@/lib/worker-profile";

const farm = { farm_name: "Saim Dairy Farm", owner_name: "Saim", contact_phone: "03001234567" } as LoadedFarmSettings;
const worker = { id: "worker-1", name: "Ismail", role: "Worker" } as Worker;
const rows = [{ entry_date: "2026-12-08", entry_type: "salary", description: "December salary", amount: 25_000, account_name: "Farm galla", ref_id: "payment-1" }] as WorkerTransaction[];

describe("WorkerStatement", () => {
  it("prints farm identity and only the selected worker's filtered transactions", () => {
    render(<WorkerStatement farm={farm} worker={worker} rows={rows} filter="month" />);
    expect(screen.getByText("Saim Dairy Farm")).toBeInTheDocument();
    expect(screen.getByText(/Saim · 03001234567/)).toBeInTheDocument();
    expect(screen.getByLabelText("Worker salary receipt")).toHaveTextContent("Worker: Ismail · Worker");
    expect(screen.getByText("This month")).toBeInTheDocument();
    expect(screen.getByText("December salary")).toBeInTheDocument();
  });
});
