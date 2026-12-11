import { expect, test } from "@playwright/test";
import { testId, signIn } from "./helpers";

test("phone Settings opens, saves, restores, and returns to the tile home", async ({ page }) => {
  test.skip(test.info().project.name !== "mobile");
  await signIn(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/settings/");

  await expect(page.getByRole("searchbox", { name: "Setting dhoondein" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Farm ki pehchaan/ })).toBeVisible();
  await page.getByRole("button", { name: /Doodh ke auqaat/ }).click();
  const threshold = page.getByRole("spinbutton", { name: "Doodh kam honay ka alert" });
  await expect(threshold).toBeVisible();
  const original = Number(await threshold.inputValue());
  const changed = original < 80 ? original + 1 : original - 1;
  const save = page.getByRole("button", { name: "Save karein" });
  await threshold.fill(String(changed));
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Settings save ho gayi" })).toBeVisible();

  await threshold.fill(String(original));
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Settings save ho gayi" })).toBeVisible();
  await page.getByRole("button", { name: "Settings tiles par wapas" }).click();
  await expect(page.getByRole("button", { name: /Farm ki pehchaan/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const settingsMenu = page.getByRole("complementary", { name: "Settings sections" });
  const logout = settingsMenu.getByRole("button", { name: "Bahar niklein" });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("app se bahar");
    await dialog.dismiss();
  });
  await logout.click();
  await expect(page.getByRole("searchbox", { name: "Setting dhoondein" })).toBeVisible();
});

test("desktop keeps the split menu and opens each available section", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  await signIn(page);
  await page.goto("/settings/");

  const menu = page.getByRole("navigation", { name: "Settings menu" });
  await expect(menu).toBeVisible();
  const checks: Array<{ menu: RegExp; content: RegExp }> = [
    { menu: /Farm ki pehchaan/, content: /Farm ka naam/ },
    { menu: /Zabaan/, content: /App ki zabaan/ },
    { menu: /Yaad-dihani/, content: /Eid ul Adha ka pehla din/ },
    { menu: /Doodh ke auqaat/, content: /Doodh kam honay ka alert/ },
    { menu: /Nasl ke din/, content: /Ultrasound/ },
    { menu: /Accounts/, content: /Khata aur cash ke account/ },
    { menu: /Maheena band/, content: /Band karne ki wajah/ },
    { menu: /Data · Backup · Import/, content: /Mukammal backup/ },
  ];

  for (const { menu: label, content } of checks) {
    await menu.getByRole("button", { name: label }).click();
    await expect(page.getByText(content).first()).toBeVisible();
  }

  const settingsAside = page.getByRole("complementary", { name: "Settings sections" });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("app se bahar");
    await dialog.dismiss();
  });
  await settingsAside.getByRole("button", { name: "Bahar niklein" }).click();
  await expect(menu).toBeVisible();
});

test("account drawer creates an account and confirms opening-balance edits", async ({ page }, info) => {
  await signIn(page);
  await page.goto("/settings/");
  await page.getByRole("button", { name: /Accounts/ }).first().click();
  const farmCash = page.locator("article").filter({ hasText: "Farm galla" }).first();
  await expect(farmCash.getByRole("switch", { name: "Farm galla account chalu" })).toBeDisabled();

  const name = testId(info, `QA account ${Date.now()}`);
  await page.getByRole("button", { name: /Naya account/ }).click();
  const dialog = page.getByRole("dialog", { name: "Naya account" });
  await dialog.getByRole("textbox", { name: "Account ka naam" }).fill(name);
  await dialog.getByRole("spinbutton", { name: /Shuru ka baqaya/ }).fill("125");
  await dialog.getByRole("button", { name: "Account shamil karein" }).click();

  const account = page.locator("article").filter({ hasText: name }).first();
  await expect(account).toBeVisible();
  if (info.project.name === "mobile") {
    const bounds = await account.evaluate((card) => {
      const action = card.querySelector<HTMLButtonElement>("button[aria-expanded]");
      return { cardWidth: card.clientWidth, contentWidth: card.scrollWidth, cardRight: card.getBoundingClientRect().right, actionRight: action?.getBoundingClientRect().right ?? 0 };
    });
    expect(bounds.contentWidth).toBeLessThanOrEqual(bounds.cardWidth + 1);
    expect(bounds.actionRight).toBeLessThanOrEqual(bounds.cardRight - 12);
  }
  const statusSwitch = account.getByRole("switch", { name: `${name} account chalu` });
  await expect(statusSwitch).toHaveAttribute("aria-checked", "true");
  await statusSwitch.click();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(account).toBeVisible();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "false");
  await statusSwitch.click();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "true");
  await account.getByRole("button", { name: "Badlein" }).click();
  await account.getByRole("spinbutton", { name: /Shuru ka baqaya/ }).fill("250");
  page.once("dialog", async (dialogEvent) => {
    expect(dialogEvent.message()).toContain("125");
    expect(dialogEvent.message()).toContain("250");
    await dialogEvent.accept();
  });
  await account.getByRole("button", { name: "Tabdeeli save karein" }).click();
  await expect(account).toContainText("250");
});
