import { expect, test } from "@playwright/test";
import { signIn, testId } from "./helpers";

test("daily checklist validates templates and records completion history", async ({ page }, info) => {
  const title = testId(info, "Daily-checklist");
  await signIn(page);
  await page.goto("/workers/templates/");
  await page.getByRole("button", { name: "Naya template" }).click();

  await page.getByRole("button", { name: "Save karein" }).click();
  await expect(page.getByText("Kaam ka naam likhein.")).toBeVisible();
  await expect(page.getByText("Active worker chunein.")).toBeVisible();

  await page.getByLabel("Kaam ka naam").fill(title);
  const worker = page.locator("select").filter({ has: page.getByRole("option", { name: "Worker chunein" }) });
  await worker.selectOption({ index: 1 });
  await page.getByLabel("Waqt", { exact: true }).fill("00:01");
  await page.getByRole("button", { name: "Save karein" }).click();
  const template = page.getByRole("listitem").filter({ hasText: title });
  await expect(template).toBeVisible();

  await page.goto("/workers/checklist/");
  await page.getByRole("button", { name: `${title} mukammal karein` }).click();
  await expect(page.getByText(`"${title}" mukammal ho gaya.`)).toBeVisible();
  await page.getByRole("button", { name: "Wapas karein", exact: true }).first().click();
  await page.getByRole("button", { name: `${title} ke options` }).click();
  await page.getByRole("menuitem", { name: "Skip karein", exact: true }).click();
  await page.getByRole("button", { name: "Barish", exact: true }).click();
  await page.getByRole("button", { name: "Skip karein", exact: true }).click();

  await page.goto("/workers/history/");
  const history = page.getByRole("listitem").filter({ hasText: title });
  await expect(history).toBeVisible();
  await expect(history).toContainText("Barish");

  await page.goto("/workers/templates/");
  await template.getByRole("button", { name: "Band", exact: true }).click();
  await expect(page.getByRole("button", { name: /Band templates/ })).toBeVisible();
});
