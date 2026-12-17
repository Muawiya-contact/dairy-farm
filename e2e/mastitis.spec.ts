import { expect, test } from "@playwright/test";
import { addDays } from "../src/lib/dates";
import { go, section, signIn, testId, todayPK } from "./helpers";

test("owner records four quarters, sees a same-quarter repeat, corrects it, then preserves its void history", async ({ page }, info) => {
  const tag = testId(info, "MASTITIS");
  const today = todayPK();
  await signIn(page);
  await go(page, "Janwar");
  await page.getByRole("button", { name: "Naya" }).click();
  const create = section(page, "Naya janwar");
  await create.getByRole("textbox", { name: "Tag number" }).fill(tag);
  await create.getByRole("combobox", { name: "Aane ka zariya" }).selectOption({ label: "Tohfa" });
  await create.getByLabel("Farm mein aane ki tareekh").fill(addDays(today, -90));
  await create.getByRole("button", { name: "Janwar save karein" }).click();
  const animalLink = page.getByRole("link").filter({ hasText: tag });
  await expect(animalLink).toBeVisible();
  await animalLink.click();

  const health = section(page, "Sehat aur vet history");
  await health.getByRole("tab", { name: "Mastitis" }).click();
  const register = page.getByRole("region", { name: "Mastitis register" });
  await expect(register.getByText("Abhi koi mastitis case nahi")).toBeVisible();

  const saveCase = async (date: string, readings: Array<[string, string]>) => {
    await register.getByRole("button", { name: "Naya case" }).click();
    const dialog = page.getByRole("dialog", { name: "Naya mastitis case" });
    await dialog.getByLabel("Mastitis case date").fill(date);
    await dialog.getByRole("radio", { name: /Khaas quarter/ }).check();
    for (const [quarter, cmt] of readings) {
      const controls = dialog.getByRole("group", { name: `${quarter} CMT` });
      if (!(await controls.isVisible().catch(() => false))) {
        await dialog.getByRole("button", { name: new RegExp(`${quarter} ·`) }).click();
      }
      await dialog.getByRole("group", { name: `${quarter} CMT` }).getByRole("button", { name: cmt, exact: true }).click();
    }
    await dialog.getByRole("button", { name: "Case save karein" }).click();
    await expect(register.getByRole("status").filter({ hasText: "Mastitis case save ho gaya" })).toBeVisible();
  };

  await saveCase(addDays(today, -17), [["AB", "3"], ["AD", "2"], ["PB", "1"], ["PD", "T"]]);
  const first = register.locator("ol > li").first();
  await expect(first).toContainText("AB · CMT 3");
  await expect(first).toContainText("AD · CMT 2");
  await expect(first).toContainText("PB · CMT 1");
  await expect(first).toContainText("PD · CMT T");

  const saveScope = async (date: string, scope: "Poora thun" | "Maloom nahi", summary: string) => {
    await register.getByRole("button", { name: "Naya case" }).click();
    const dialog = page.getByRole("dialog", { name: "Naya mastitis case" });
    await dialog.getByLabel("Mastitis case date").fill(date);
    await dialog.getByRole("radio", { name: scope }).check();
    await dialog.getByRole("button", { name: "Case save karein" }).click();
    const scopeCase = register.locator("ol > li").filter({ hasText: summary }).first();
    await expect(scopeCase).toContainText(summary);
    await expect(scopeCase).not.toContainText("CMT");
  };

  // Keep the scope-only records outside a repeat pair with each other and the
  // quarter case. Otherwise voiding the latest case can legitimately reveal
  // an older repeat and leak a reminder into later E2E specs.
  await saveScope(addDays(today, -81), "Poora thun", "Poora thun");
  await saveScope(addDays(today, -50), "Maloom nahi", "Quarter maloom nahi");
  await expect(register.getByRole("status").filter({ hasText: "mastitis dobara hua" })).toHaveCount(0);

  await saveCase(today, [["AB", "1"]]);
  await expect(register.getByRole("status").filter({ hasText: "AB dono baar" })).toBeVisible();
  const topWarning = page.getByRole("status").filter({ hasText: new RegExp(`${tag} · Mastitis dobara`) });
  await expect(topWarning).toBeVisible();
  await topWarning.getByRole("button", { name: "Mastitis alert band karein" }).click();
  await expect(topWarning).toHaveCount(0);

  const latest = register.locator("ol > li").first();
  await latest.getByRole("button", { name: "Durust karein" }).click();
  const edit = page.getByRole("dialog", { name: "Mastitis case durust karein" });
  await edit.getByRole("group", { name: "AB CMT" }).getByRole("button", { name: "2", exact: true }).click();
  await edit.getByLabel("Tabdeeli ki wajah").fill("CMT dobara check kiya");
  await edit.getByRole("button", { name: "Tabdeeli save karein" }).click();
  await expect(register.locator("ol > li").first()).toContainText("AB CMT 1 → 2");

  await register.locator("ol > li").first().getByRole("button", { name: "Void karein" }).click();
  const voidDialog = page.getByRole("dialog", { name: "Case void karein" });
  await voidDialog.getByLabel("Void ki wajah").fill("Duplicate E2E case");
  await voidDialog.getByRole("button", { name: "Case void karein" }).click();
  await expect(register.locator("ol > li")).toHaveCount(3);
  await expect(register.locator("ol > li").first()).toContainText("AB · CMT 3");
  await expect(register.locator("ol > li").nth(1)).toContainText("Quarter maloom nahi");
  await expect(register.locator("ol > li").nth(2)).toContainText("Poora thun");
  await expect(register.getByRole("status").filter({ hasText: "Mastitis case void ho gaya" })).toBeVisible();
  await expect(register.getByRole("status").filter({ hasText: "AB dono baar" })).toHaveCount(0);
  await expect(register.getByRole("status").filter({ hasText: "mastitis dobara hua" })).toHaveCount(0);
  await expect(topWarning).toHaveCount(0);

  await register.getByRole("button", { name: "Void chhupayein" }).click();
  await expect(register.getByText("Duplicate E2E case")).toBeVisible();
  await expect(register.getByText("Void: Case void kiya gaya.")).toBeVisible();
});
