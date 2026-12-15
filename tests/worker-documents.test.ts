import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  buildWorkerCardPdf,
  buildWorkerEmploymentPdf,
  buildWorkerLetterPdf,
  buildWorkerStatementPdf,
  workerFarmTenure,
  workerServiceDuration,
  workerServiceDurationRoman,
  workerProfileFilename,
  workerCardFilename,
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
  if (filename === "icon-192.png" || filename === "coding-moves-services.png") return new Response(readFileSync(resolve("public/brand", filename)));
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

it("creates the profile, service letter and true-size one-page current-worker card", async () => {
  expect(workerFarmTenure("2024-10-13", "2026-12-13")).toBe("2 years 2 months");
  expect(workerFarmTenure("2026-12-13", "2026-12-13")).toBe("Less than 1 month");
  expect(workerFarmTenure("2026-01-31", "2026-02-28")).toBe("Less than 1 month");
  expect(workerFarmTenure("2024-02-29", "2025-02-28")).toBe("11 months");
  expect(workerFarmTenure("not-a-date", "2026-12-13")).toBe("—");
  const current = { ...worker, staff_no: 7, joined_on: "2024-10-13", active: true, retired_on: null, phone: "03001234567", email: "ismail@example.com", address: "Punjab", duties: "Doodh collection", emergency_contact: "Bhai — 03027654321", photo_path: null };
  const profile = await buildWorkerEmploymentPdf({ farm, worker: current, today: "2026-12-13" });
  const card = await buildWorkerCardPdf({ farm, worker: current, today: "2026-12-13" });
  const letter = await buildWorkerLetterPdf({ farm, worker: current, today: "2026-12-13", note: "Reliable worker" });
  const retired = { ...current, active: false, retired_on: "2026-11-01" };
  const retiredProfile = await buildWorkerEmploymentPdf({ farm, worker: retired, today: "2026-12-13" });
  const retiredLetter = await buildWorkerLetterPdf({ farm, worker: retired, today: "2026-12-13" });
  expect(new TextDecoder().decode(profile.slice(0, 8))).toBe("%PDF-1.3");
  expect(new TextDecoder().decode(card.slice(0, 8))).toBe("%PDF-1.3");
  expect(new TextDecoder().decode(profile)).toContain("/Title (Ismail employment profile)");
  expect(new TextDecoder().decode(card)).toContain("/Title (Ismail worker card)");
  expect(new TextDecoder().decode(card)).toContain("/Count 1");
  const profileText = new TextDecoder().decode(profile);
  const cardText = new TextDecoder().decode(card);
  const letterText = new TextDecoder().decode(letter);
  expect(profileText).toContain("/Count 1");
  expect(letterText).toContain("/Title (Ismail service letter)");
  expect(letterText).toContain("/Count 1");
  expect(cardText).toContain("/Count 1");
  expect(workerProfileFilename(current)).toContain("W0007-employment-profile.pdf");
  expect(workerCardFilename(current)).toContain("W0007-worker-card.pdf");
  expect(workerServiceDuration([{ started_on: "2024-10-13", ended_on: null }], "2026-12-13")).toBe("2 years 2 months");
  expect(workerServiceDurationRoman([{ started_on: "2024-10-13", ended_on: null }], "2026-12-13")).toBe("2 saal 2 maheene");
  await expect(buildWorkerCardPdf({ farm, worker: { ...current, active: false }, today: "2026-12-13" })).rejects.toThrow("WORKER_CARD_RETIRED");
  await expect(buildWorkerEmploymentPdf({ farm, worker: { ...current, joined_on: "2027-01-01" }, today: "2026-12-13" })).rejects.toThrow("Joining ya retirement date durust karein");
  await expect(buildWorkerLetterPdf({ farm, worker: { ...current, active: false, retired_on: "2024-01-01" }, today: "2026-12-13" })).rejects.toThrow("Joining ya retirement date durust karein");
  if (process.env.WORKER_PDF_QA_DIR) {
    const dir = process.env.WORKER_PDF_QA_DIR;
    writeFileSync(`${dir}/profile-current.pdf`, profile);
    writeFileSync(`${dir}/profile-retired.pdf`, retiredProfile);
    writeFileSync(`${dir}/letter-current.pdf`, letter);
    writeFileSync(`${dir}/letter-retired.pdf`, retiredLetter);
    writeFileSync(`${dir}/card-current.pdf`, card);
  }
});
