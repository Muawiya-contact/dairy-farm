import { expect, test } from "@playwright/test";
import { accountBalance, go, signIn } from "./helpers";

const heroMilk = async (page: import("@playwright/test").Page) => {
  const text = (await page.getByText("Aaj ka doodh", { exact: true }).locator("..").textContent()) ?? "";
  const match = text.match(/Aaj ka doodh\s*([\d,.]+)\s*litre/);
  if (!match) throw new Error(`Today's milk is missing: ${text}`);
  return Number(match[1].replaceAll(",", ""));
};

test("a Naqd shift refreshes Home, Khata and Galla through client navigation", async ({ page }, info) => {
  await signIn(page);
  const beforeMilk = await heroMilk(page);
  await page.evaluate(() => { (window as Window & { e2eNavigationMarker?: string }).e2eNavigationMarker = "kept"; });
  await go(page, "Galla");
  const beforeCash = await accountBalance(page, "Farm galla");
  await go(page, "Doodh");
  const morning = info.project.name === "mobile";
  await page.getByRole("tab", { name: morning ? "Subah" : "Shaam" }).click();
  if (morning) {
    const layout = await page.evaluate(() => ({
      width: window.innerWidth,
      screen: window.screen.width,
      scroll: document.documentElement.scrollWidth,
      offenders: [...document.querySelectorAll<HTMLElement>("body *")]
        .filter((element) => element.getBoundingClientRect().right > 361)
        .reverse().slice(0, 15)
        .map((element) => ({ tag: element.tagName, className: element.className, width: Math.round(element.getBoundingClientRect().width), right: Math.round(element.getBoundingClientRect().right) })),
    }));
    expect(layout.width, JSON.stringify(layout)).toBeLessThanOrEqual(360);
  }
  await page.getByRole("spinbutton", { name: "Kul doodh" }).fill("200");
  await expect(page.getByRole("spinbutton", { name: "Naqd litres" })).toHaveValue(morning ? "3" : "2");
  await page.getByRole("button", { name: "Free milk add karein" }).click();
  await page.getByRole("spinbutton", { name: "Free milk / diya hua 1 litres" }).fill("2");
  await page.getByRole("textbox", { name: "Free milk / diya hua 1 recipient" }).fill("Staff");
  await page.getByRole("button", { name: "Istemaal add karein" }).click();
  await page.getByRole("spinbutton", { name: "Farm / home use 1 litres" }).fill("1");
  await page.getByRole("button", { name: "Waste add karein" }).click();
  await page.getByRole("spinbutton", { name: "Wastage / spillage 1 litres" }).fill("1");
  await page.getByRole("textbox", { name: "Wastage / spillage 1 note" }).fill("Spill during transfer");
  await page.getByRole("button", { name: "Entry save karein" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Entry farm ke data mein save ho gayi." })).toBeVisible();
  await page.getByRole("button", { name: "Edit Karein" }).click();
  const cashSaleEdit = page.getByRole("dialog", { name: "Cash Sale durust karein" });
  await expect(cashSaleEdit.getByText(/Asal entry:/)).toBeVisible();
  await cashSaleEdit.getByRole("spinbutton", { name: "Rate (Rs / litre)" }).fill("160");
  await cashSaleEdit.getByRole("button", { name: "Tabdeeli save karein" }).click();
  await expect(cashSaleEdit).toBeVisible();
  await cashSaleEdit.getByRole("textbox", { name: "Tabdeeli ki Wajah" }).fill("Rate ki durusti");
  await cashSaleEdit.getByRole("button", { name: "Tabdeeli save karein" }).click();
  await expect(cashSaleEdit).toBeHidden();
  const shiftSummary = page.getByRole("region", { name: `${morning ? "Subah" : "Shaam"} shift summary` });
  await expect(shiftSummary).toContainText("200 L");
  await expect(shiftSummary).toContainText("2 L");
  await expect(shiftSummary).toContainText("1 L");

  await go(page, "Home");
  await expect.poll(() => heroMilk(page)).toBe(beforeMilk + 200);
  await go(page, "Khata");
  await page.getByRole("searchbox", { name: "Customer dhoondein" }).fill("Naqd");
  await page.getByRole("link").filter({ hasText: "Naqd" }).first().click();
  await page.getByRole("tab", { name: "Ledger" }).click();
  const ledger = page.getByRole("tabpanel");
  await expect(ledger).toContainText(morning ? "Subah doodh" : "Shaam doodh");
  await expect(ledger).toContainText("Wusooli");
  await expect(ledger).toContainText(morning ? "Rs 450" : "Rs 300");

  await go(page, "Galla");
  await expect.poll(() => accountBalance(page, "Farm galla")).toBe(beforeCash + (morning ? 450 : 300));
  expect(await page.evaluate(() => (window as Window & { e2eNavigationMarker?: string }).e2eNavigationMarker)).toBe("kept");
});
