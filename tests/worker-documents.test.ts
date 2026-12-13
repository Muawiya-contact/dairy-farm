import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  buildWorkerCardPdf,
  buildWorkerEmploymentPdf,
  buildWorkerStatementPdf,
  workerFarmTenure,
  workerStatementRows,
} from "@/lib/worker-documents";
import type { FarmSettings } from "@/lib/settings";
import type { Worker } from "@/lib/workers";
import type { WorkerTransaction } from "@/lib/worker-profile";

const farm = { farm_name: "Saim Dairy Farm", owner_name: "Saim", contact_phone: "03001234567" } as FarmSettings;
const worker = { id: "worker-1", name: "Ismail", role: "Worker" } as Worker;
const rows = Array.from({ length: 11 }, (_, index) => ({ entry_date: "2026-12-08", entry_type: "salary", description: `Salary ${index + 1}`, amount: 25_000, account_name: "Farm galla", ref_id: `payment-${index}`, created_at: "2026-12-08T00:00:00Z", fixed_salary: 25_000, account_id: "account-1", salary_month: "2026-12-01" })) as WorkerTransaction[];

beforeAll(() => vi.stubGlobal("fetch", async (url: string) => {
  const filename = url.split("/").pop();
  if (filename === "icon-192.png") return new Response(readFileSync(resolve("public/brand", filename)));
  if (!url.startsWith("/fonts/pdf/")) return new Response(null, { status: 404 });
  return new Response(readFileSync(resolve("public/fonts/pdf", filename!)));
}));
afterAll(() => vi.unstubAllGlobals());

it("builds a one-page worker statement capped at the latest ten rows", async () => {
  expect(workerStatementRows(rows).map((row) => row.description)).toEqual([
    "Salary 1", "Salary 2", "Salary 3", "Salary 4", "Salary 5",
    "Salary 6", "Salary 7", "Salary 8", "Salary 9", "Salary 10",
  ]);
  const bytes = await buildWorkerStatementPdf({ farm, worker, rows, filter: "all" });
  const text = new TextDecoder().decode(bytes);
  expect(text).toContain("Worker salary statement");
  expect(text).toContain("/Count 1");
});

it("creates a shareable employment profile and a two-page printable worker card", async () => {
  expect(workerFarmTenure("2024-10-13", "2026-12-13")).toBe("2 years 2 months");
  expect(workerFarmTenure("2026-12-13", "2026-12-13")).toBe("Less than 1 month");
  const profile = await buildWorkerEmploymentPdf({ farm, worker: { ...worker, joined_on: "2024-10-13", active: true, phone: "03001234567", email: "ismail@example.com", address: "Punjab" }, today: "2026-12-13" });
  const card = await buildWorkerCardPdf({ farm, worker: { ...worker, joined_on: "2024-10-13", active: true, phone: "03001234567", address: "Punjab" }, today: "2026-12-13" });
  expect(new TextDecoder().decode(profile.slice(0, 8))).toBe("%PDF-1.3");
  expect(new TextDecoder().decode(card.slice(0, 8))).toBe("%PDF-1.3");
  expect(new TextDecoder().decode(profile)).toContain("/Title (Ismail employment profile)");
  expect(new TextDecoder().decode(card)).toContain("/Title (Ismail worker card)");
  expect(new TextDecoder().decode(card)).toContain("/Count 2");
});
