import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("settings panels widen when the desktop sidebar is collapsed", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");

  await signIn(page);
  await page.goto("/settings/");

  const farmPanel = page.locator("section").filter({
    has: page.getByRole("button", { name: "Farm", exact: true }),
  }).first();
  await expect(farmPanel).toBeVisible();
  const widthBeforeCollapse = (await farmPanel.boundingBox())?.width ?? 0;

  await page.getByRole("button", { name: "Menu chhupayein" }).click();
  await expect(page.getByRole("button", { name: "Menu dikhayein" })).toBeVisible();
  await expect.poll(async () => (await farmPanel.boundingBox())?.width ?? 0)
    .toBeGreaterThan(widthBeforeCollapse + 100);
});
