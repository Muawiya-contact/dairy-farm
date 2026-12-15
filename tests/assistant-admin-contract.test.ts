import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { workerAccessFromSuperWorker } from "@/lib/workers";

const source = (file: string) => readFileSync(resolve(file), "utf8");

test("admin endpoints expose creation but never a PIN reset action", () => {
  for (const file of [
    "supabase/functions/assistant-admin/index.ts",
    "supabase/functions/assistant-demo-admin/index.ts",
  ]) {
    const endpoint = source(file);
    expect(endpoint).toMatch(/action === "create"/);
    expect(endpoint).not.toMatch(/reset-pin|pin-reset|resetPin/i);
  }
});

test("production shared access is read through the verified admin endpoint", () => {
  const endpoint = source("supabase/functions/assistant-admin/index.ts");
  const teamScreen = source("src/components/TeamAssistantsSection.tsx");
  const migration = source(
    "supabase/migrations/20261213000001_worker_assistant_followups.sql",
  );
  expect(endpoint).toMatch(/action === "get-access"/);
  expect(endpoint).toContain("super_worker_access_for_service_admin");
  expect(teamScreen).toContain('manage({ action: "get-access" })');
  expect(migration).toContain("assistant_operational_settings_read");
});

test("the admin team screen has no per-member PIN or permission action", () => {
  const screen = source("src/components/TeamAssistantsSection.tsx");
  expect(screen).toContain("Sab Super workers ki ijazat");
  expect(screen).not.toMatch(/PIN reset|Permissions badlein|Mulazim banayein/);
});

test("a verified worker PIN can repair an internal Auth-password drift", () => {
  const login = source("supabase/functions/assistant-login/index.ts");
  expect(login).toContain("bcrypt.compareSync");
  expect(login).toContain("updateUserById");
  expect(login).toContain("member.auth_user_id");
  expect(login).toContain("session = await passwordSession(member.internal_email, password)");
});

test("CNIC documents appear only in the owner worker-details view", () => {
  const profile = source("src/lib/worker-profile.ts");
  const screen = source("src/components/WorkerProfile.tsx");
  expect(profile).toContain('rpc("can_manage_staff_private")');
  expect(screen).toContain("Private CNIC (owner only)");
  expect(screen).toContain("signedWorkerIdCardUrl");
  expect(screen).toContain("worker, list aur PDF mein nahi aate");
});

test("Workers page preserves the production Super-worker membership flag", () => {
  expect(workerAccessFromSuperWorker({
    staff_id: "staff-1",
    member_id: "member-1",
    is_super_worker: true,
  })).toEqual({ staff_id: "staff-1", id: "member-1", is_active: true });
});
