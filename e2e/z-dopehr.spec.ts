import { expect, test } from "@playwright/test";
import { go, section, signIn, testId } from "./helpers";

async function openMilkSettings(page: import("@playwright/test").Page) {
  if (await page.getByRole("spinbutton", { name: "Doodh kam honay ka alert" }).count() === 0) {
    await page.getByRole("button", { name: /Doodh ke auqaat/ }).first().click();
  }
}

test("Dopehr toggle, customer default, milk can and bill stay in sync", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "This final flow runs after the shared milk specs in the desktop project.");
  const customer = testId(info, "Dopehr buyer");
  await signIn(page);
  await page.goto("/settings/");
  await openMilkSettings(page);
  const toggle = page.getByRole("switch", { name: "Dopehr shift" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await go(page, "Doodh");
  await expect(page.getByLabel("Shift", { exact: true }).locator('option[value="noon"]')).toHaveCount(0);

  await page.goto("/settings/");
  await openMilkSettings(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await go(page, "Khata");
  await page.getByRole("button", { name: "Customer", exact: true }).click();
  const create = section(page, "Naya customer");
  await create.getByRole("textbox", { name: "Naam" }).fill(customer);
  await create.getByRole("spinbutton", { name: "Dopehr litres" }).fill("2");
  await create.getByRole("button", { name: "Customer save karein" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Customer save ho gaya." })).toBeVisible();

  await go(page, "Doodh");
  const shiftSelect = page.getByLabel("Shift", { exact: true });
  await expect(shiftSelect.locator('option[value="noon"]')).toHaveCount(1);
  for (const shift of ["morning", "noon", "evening"] as const) {
    await shiftSelect.selectOption(shift);
    await page.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" }).fill("200");
    // A saved shift is an audited correction, which requires its reason.
    const reason = page.getByLabel("Tabdeeli ki wajah");
    if (await reason.isVisible()) await reason.fill("E2E dopehr tasdeeq");
    await page.getByRole("button", { name: /Save Production/ }).click();
    if (await reason.isVisible()) {
      await reason.fill("E2E dopehr tasdeeq");
      await page.getByRole("button", { name: /Save Production/ }).click();
    }
    await expect(page.getByRole("status").filter({ hasText: "Production save ho gayi" })).toBeVisible();
    if (shift === "noon") {
      await expect(shiftSelect).toHaveValue("noon");
      await page.getByRole("button", { name: "Khata Sale" }).click();
      await page.getByRole("searchbox", { name: "Khata customer search" }).fill(customer);
      await page.getByRole("option", { name: customer }).click();
      await page.getByRole("spinbutton", { name: "Khata quantity" }).fill("2");
      await page.getByRole("button", { name: /Save Allocation/ }).click();
      await expect(page.getByRole("status").filter({ hasText: "Allocation save ho gayi" })).toBeVisible();
    }
  }
  await go(page, "Home");
  await expect(page.getByText("Today's Milk Production", { exact: true })).toBeVisible();
  await go(page, "Khata");
  await page.getByRole("searchbox", { name: "Customer dhoondein" }).fill(customer);
  await page.getByRole("link").filter({ hasText: customer }).first().click();
  await page.getByRole("tab", { name: "Doodh" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Dopehr doodh");
});
