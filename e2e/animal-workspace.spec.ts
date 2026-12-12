import { expect, test } from "@playwright/test";
import { signIn, testId } from "./helpers";

test("animal workspace filters, creates, weighs and switches to RTL", async ({ page }, info) => {
  const tag = testId(info, "ANIMAL-WORKSPACE");
  await signIn(page);
  await page.goto("/janwar/");
  await expect(page.getByRole("heading", { name: "Animal List" })).toBeVisible();
  await page.getByRole("button", { name: "Add Animal", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add Animal" });
  await add.getByLabel("Gender").selectOption("female");
  await add.getByRole("button", { name: "Save animal" }).click();
  await expect(add.getByText("Enter a tag number.")).toBeVisible();
  await add.getByLabel("Tag number").fill(tag);
  await add.getByLabel("Current status").selectOption("dry");
  await add.getByLabel("Weight (kg), optional").fill("430");
  await add.getByRole("button", { name: "Save animal" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Animal saved." })).toBeVisible();
  await expect(page.getByRole("link").filter({ hasText: tag })).toContainText("430.00 kg");

  await page.getByRole("button", { name: "Filter", exact: true }).click();
  const filter = page.getByRole("dialog", { name: "Animal Filter Options" });
  await filter.getByLabel("Type").selectOption("buffalo");
  await filter.getByRole("button", { name: "Apply Filters" }).click();
  await expect(page.getByText("No animals match.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Animals by Type" })).toBeVisible();

  const mobileMenu = page.getByRole("button", { name: "Animal menu" });
  if (await mobileMenu.isVisible()) await mobileMenu.click();
  await page.getByRole("link", { name: "Add Weight" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/janwar\/add-weight\/?$/);
  await expect(page.getByRole("heading", { name: "Add Weight", exact: true })).toBeVisible();
  const tagSearch = page.getByLabel("Search by tag number");
  await tagSearch.fill(tag);
  await expect(tagSearch).toHaveValue(tag);
  const animalPicker = page.getByRole("combobox", { name: "Animal", exact: true });
  await expect(animalPicker.getByRole("option", { name: tag, exact: true })).toBeAttached();
  await animalPicker.selectOption({ label: tag });
  const animalId = await animalPicker.inputValue();
  await page.getByLabel("Weight (kg)").fill("437.50");
  await expect(page.getByText("+7.5 kg")).toBeVisible();
  await page.getByRole("button", { name: "Save weight" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Weight saved." })).toBeVisible();
  await page.goto(`/janwar/?id=${encodeURIComponent(animalId)}&tab=weights`);
  await expect(page.getByRole("heading", { name: "Weight records" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Weight trend chart" })).toBeVisible();
  const pageWidth = await page.evaluate(() => document.documentElement.clientWidth);
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    const tableScroller = page.getByRole("table").locator("xpath=..");
    expect(await tableScroller.evaluate((element) => element.scrollWidth)).toBeGreaterThan(await tableScroller.evaluate((element) => element.clientWidth));
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(pageWidth);
  await page.goto("/janwar/");
  await expect(page.getByRole("heading", { name: "Animal List" })).toBeVisible();
  await page.getByRole("button", { name: "اردو" }).click();
  await expect(page.locator("section[lang=ur]")).toHaveAttribute("dir", "rtl");
  const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    const resizeHandle = await page.getByRole("separator", { name: "Sidebar ki chaudai badlein" }).boundingBox();
    expect(resizeHandle).not.toBeNull();
    expect(resizeHandle!.x).toBeGreaterThanOrEqual(0);
    expect(resizeHandle!.x + resizeHandle!.width).toBeLessThanOrEqual(viewportWidth);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewportWidth);
});
