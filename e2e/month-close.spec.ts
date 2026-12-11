import { expect, test } from "@playwright/test";
import { addDays, formatMonth, monthStart } from "../src/lib/dates";
import { go, section, signIn, todayPK } from "./helpers";

test("a closed month rejects milk edits and can reopen only with the typed month", async ({ page }) => {
  await signIn(page);
  const lastDay = addDays(monthStart(todayPK()), -1);
  const month = lastDay.slice(0, 7);
  const name = formatMonth(`${month}-01`);
  await page.goto("/settings/?section=month");
  const close = section(page, "Maheena band karein");
  const monthTile = close.getByRole("button").filter({ hasText: name }).first();
  await expect(monthTile).toBeVisible();
  if (test.info().project.name === "mobile") {
    const monthLabel = monthTile.locator("span span").first();
    const labelFits = await monthLabel.evaluate((label) => label.scrollWidth <= label.clientWidth + 1 && getComputedStyle(label).textOverflow !== "ellipsis");
    expect(labelFits).toBe(true);
  }
  // The mobile and desktop projects share a disposable database. If an earlier
  // viewport was interrupted after closing this month, restore the precondition
  // before exercising the same complete close/reopen workflow.
  const initialReopen = close.getByRole("button", { name: "Maheena dobara kholein" });
  if (await initialReopen.isVisible()) {
    await close.getByRole("textbox", { name: "Dobara kholne ki wajah" }).fill("E2E precondition reset");
    await close.getByRole("textbox", { name: `Tasdeeq ke liye ${name} likhein` }).fill(name);
    await initialReopen.click();
    await expect(close.getByRole("status").filter({ hasText: "Maheena dobara khul gaya." })).toBeVisible();
  }
  await expect(close.getByText("Band karne se pehle hisaab dekhein")).toBeVisible();
  await close.getByRole("checkbox", { name: "Maine is maheene ka hisaab dekh liya hai." }).check();
  await close.getByRole("textbox", { name: "Band karne ki wajah (zaroori)" }).fill("E2E month close check");
  await close.getByRole("button", { name: "Wajah ke sath maheena band karein" }).click();
  await expect(close.getByRole("status").filter({ hasText: "Maheena band ho gaya." })).toBeVisible();

  await go(page, "Doodh");
  await page.getByLabel("Date", { exact: true }).fill(lastDay);
  // Changing the business date starts a new chiller/distribution query. Wait
  // for that date's data before asserting the server-side month-lock response.
  await expect(page.getByRole("heading", { name: "Milk Entry" })).toBeVisible();
  const correctionReason = page.getByLabel("Tabdeeli ki wajah", { exact: true });
  if (await correctionReason.isVisible()) await correctionReason.fill("E2E month lock check");
  await page.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" }).fill("200");
  await page.getByRole("button", { name: /Save Production/ }).click();
  if (await correctionReason.isVisible()) {
    await correctionReason.fill("E2E month lock check");
    await page.getByRole("button", { name: /Save Production/ }).click();
  }
  await expect(page.getByRole("alert").filter({ hasText: "Yeh maheena band hai." })).toBeVisible();

  await page.goto("/settings/?section=month");
  const reopen = section(page, "Maheena band karein");
  await expect(reopen.getByText(`${name}: Band`, { exact: false })).toBeVisible();
  await reopen.getByRole("textbox", { name: "Dobara kholne ki wajah" }).fill("E2E month test finished");
  const confirm = reopen.getByRole("textbox", { name: `Tasdeeq ke liye ${name} likhein` });
  await confirm.fill("Wrong month");
  await expect(reopen.getByRole("button", { name: "Maheena dobara kholein" })).toBeDisabled();
  await confirm.fill(name);
  await reopen.getByRole("button", { name: "Maheena dobara kholein" }).click();
  await expect(reopen.getByRole("status").filter({ hasText: "Maheena dobara khul gaya." })).toBeVisible();
});
