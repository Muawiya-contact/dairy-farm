import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("language setting updates the app, survives reload, and can be switched back", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings/");
  await page.getByRole("button", { name: /Zabaan/ }).click();
  await expect(page.getByText("Aa", { exact: true })).toBeVisible();

  try {
    await page.getByRole("radio", { name: "English", exact: true }).check();
    await expect(page.getByText("Your language preference has been saved.", { exact: true })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("link", { name: "Milk", exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Workers", exact: true }).first()).toBeVisible();

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("radio", { name: "English", exact: true })).toBeChecked();
    await expect(page.getByRole("link", { name: "Milk", exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Workers", exact: true }).first()).toBeVisible();

    if (test.info().project.name === "mobile") {
      await page.setViewportSize({ width: 390, height: 780 });
      await expect(page.getByRole("link", { name: "Milk", exact: true }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: "Workers", exact: true }).first()).toBeVisible();
    }

    await page.getByRole("radio", { name: "Roman Urdu", exact: true }).check();
    await expect(page.getByText("Aap ki zabaan save ho gayi.", { exact: true })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "ur-Latn");
    await expect(page.getByRole("link", { name: "Doodh", exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Mazdoor", exact: true }).first()).toBeVisible();
  } finally {
    // Keep the shared local E2E user's preference at the app default for other specs.
    const romanUrdu = page.getByRole("radio", { name: "Roman Urdu", exact: true });
    if (await romanUrdu.count()) {
      await romanUrdu.check().catch(() => {});
      await expect(page.getByText("Aap ki zabaan save ho gayi.", { exact: true })).toBeVisible().catch(() => {});
    }
  }
});
