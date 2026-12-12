import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (file: string) => readFileSync(resolve(file), "utf8");

test("admin endpoints expose creation but never a PIN reset action", () => {
  for (const file of ["supabase/functions/assistant-admin/index.ts", "supabase/functions/assistant-demo-admin/index.ts"]) {
    const endpoint = source(file);
    expect(endpoint).toMatch(/action === "create"/);
    expect(endpoint).not.toMatch(/reset-pin|pin-reset|resetPin/i);
  }
});

test("the admin team screen has no per-member PIN or permission action", () => {
  const screen = source("src/components/TeamAssistantsSection.tsx");
  expect(screen).toContain("Sab Super workers ki ijazat");
  expect(screen).not.toMatch(/PIN reset|Permissions badlein|Mulazim banayein/);
});
