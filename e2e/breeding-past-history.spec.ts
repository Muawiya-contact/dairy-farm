import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("past breeding history saves and displays a dated cycle", async ({ page }) => {
  await signIn(page);
  await page.goto("/breeding/history/");
  await page.getByRole("button", { name: "+ Add Past Record" }).click();
  await page.getByRole("button", { name: "Janwar chunein" }).first().click();
  await page.getByRole("button", { name: "+ Naya Cycle add karein (Cycle 1)" }).click();
  await page.getByLabel("Cycle 1 insemination 1 date").fill("2024-01-01");
  await page.getByLabel("Cycle 1 insemination 1 semen").fill("E2E-BULL-1");
  await page.getByLabel("Cycle 1 insemination 1 result").selectOption("pregnant");
  await page.getByRole("button", { name: "Calving hui" }).click();
  await page.getByLabel("Calving ki tareekh").fill("2024-10-01");
  await page.getByLabel("Female bachay").fill("1");
  await page.getByRole("button", { name: "Save Record" }).click();
  await expect(page.getByText("Total Insemination", { exact: true })).toBeVisible();
  await expect(page.getByText("E2E-BULL-1")).toBeVisible();
  await expect(page.getByText("Calving - 1 Oct 2024 · 1 Female (bachi)")).toBeVisible();
});
