import { expect, test } from "@playwright/test";
import { addDays } from "../src/lib/dates";
import { go, section, signIn, testId, todayPK } from "./helpers";

test("ultrasound reminder dismisses for today and an empty result offers a new AI form", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "One disposable database is shared by both viewport projects.");
  const tag = testId(info, "REMINDER");
  const today = todayPK();
  await signIn(page);
  await go(page, "Janwar");
  await page.getByRole("button", { name: "Naya" }).click();
  const create = section(page, "Naya janwar");
  await create.getByRole("textbox", { name: "Tag number" }).fill(tag);
  await create.getByRole("combobox", { name: "Aane ka zariya" }).selectOption({ label: "Tohfa" });
  await create.getByLabel("Farm mein aane ki tareekh").fill(addDays(today, -300));
  await create.getByRole("button", { name: "Janwar save karein" }).click();
  await page.getByRole("link").filter({ hasText: tag }).click();
  const breeding = section(page, "Nasl kashi aur bachay ki paidaish");
  const ai = breeding.getByRole("heading", { name: "Nayi tukhm rezi" }).locator("..");
  await ai.getByLabel("Tukhm rezi ki tareekh").fill(addDays(today, -33));
  await ai.getByRole("button", { name: "Tukhm rezi save karein" }).click();

  await go(page, "Home");
  await page.getByRole("button", { name: /notifications/ }).click();
  const notifications = page.getByRole("region", { name: "Farm notifications" });
  await expect(notifications).toContainText(`${tag}: ultrasound — 2 din baad`);
  const reminder = notifications.getByRole("listitem").filter({ hasText: tag }).first();
  const profileHref = await reminder.getByRole("link").getAttribute("href");
  await reminder.getByRole("button", { name: "Parh liya", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: /notifications/ }).click();
  const reloadedReminder = page.getByRole("region", { name: "Farm notifications" }).getByRole("listitem").filter({ hasText: tag }).first();
  await expect(reloadedReminder).toContainText("Parh liya");
  await reloadedReminder.getByRole("link").click();
  await expect(page).toHaveURL(new URL(profileHref!, page.url()).toString());

  const reloadedBreeding = section(page, "Nasl kashi aur bachay ki paidaish");
  await reloadedBreeding.getByRole("button", { name: "Record badlein" }).click();
  const update = reloadedBreeding.getByRole("button", { name: "Badla hua record save karein" }).locator("xpath=ancestor::form");
  await update.getByLabel("Ultrasound ki tareekh").fill(today);
  await update.getByRole("combobox", { name: "Ultrasound ka nateeja" }).selectOption({ label: "Khali" });
  await update.getByRole("combobox", { name: "Haalat" }).selectOption({ label: "Khali" });
  await update.getByRole("button", { name: "Badla hua record save karein" }).click();
  await expect(reloadedBreeding.getByRole("button", { name: "Nayi tukhm rezi darj karein" })).toBeVisible();
  await reloadedBreeding.getByRole("button", { name: "Nayi tukhm rezi darj karein" }).click();
  await expect(reloadedBreeding.getByRole("heading", { name: "Nayi tukhm rezi" }).locator("..").getByLabel("Tukhm rezi ki tareekh")).toHaveValue(today);
});
