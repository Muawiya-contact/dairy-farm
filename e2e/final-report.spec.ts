import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { downloadFromPdfPreview, signIn } from "./helpers";

test("Master Monthly Report updates its selected period and fits the viewport", async ({ page }) => {
  await signIn(page);
  await page.goto("/reports/final/");
  await expect(page.getByRole("heading", { name: /Master Monthly Report/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Customer khata aur doodh sales/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Non-sale milk ka khulasa" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kharcha (akhrajaat)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Cash flow/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export PDF" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Excel" })).toBeVisible();
  const pdf = await downloadFromPdfPreview(page, page.getByRole("button", { name: "Export PDF" }));
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/i);
  expect(readFileSync(await pdf.path()).subarray(0, 5).toString()).toBe("%PDF-");

  const previousMonth = page.getByRole("combobox", { name: "Report ki muddat" });
  await previousMonth.selectOption("previous");
  await expect(previousMonth).toHaveValue("previous");
  await expect(page.getByLabel("Final Report shuru ki tareekh")).not.toHaveValue("");
  await expect(page.getByLabel("Final Report aakhri tareekh")).not.toHaveValue("");

  const viewportWidth = page.viewportSize()?.width ?? 1366;
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewportWidth);

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: /Master Monthly Report/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export PDF" })).not.toBeVisible();
});
