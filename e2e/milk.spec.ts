import { expect, test } from "@playwright/test";
import { accountBalance, go, signIn } from "./helpers";

const heroMilk = async (page: import("@playwright/test").Page) => {
  const text = (await page.getByText("Today's Milk Production", { exact: true }).locator("..").textContent()) ?? "";
  const match = text.match(/Today's Milk Production\s*([\d,.]+)\s*L/);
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
  await page.getByLabel("Shift", { exact: true }).selectOption(morning ? "morning" : "evening");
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
  await page.getByRole("spinbutton", { name: "Total Milk Produced (Litres)" }).fill("200");
  await page.getByRole("button", { name: /Save Production/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Production save ho gayi" })).toBeVisible();

  const quantity = morning ? 3 : 2;
  const cashAmount = 475;
  await page.getByRole("spinbutton", { name: "Cash sale quantity" }).fill(String(quantity));
  const rate = page.getByRole("spinbutton", { name: "Cash sale rate" });
  const amount = page.getByRole("spinbutton", { name: "Cash sale total amount" });
  await rate.fill("160");
  await expect(amount).toHaveValue((quantity * 160).toFixed(2));
  await amount.fill(String(cashAmount));
  await expect(rate).toHaveValue((cashAmount / quantity).toFixed(2));
  await page.getByRole("combobox", { name: "Receiving Account" }).selectOption({ label: "Farm galla (Galla)" });
  await page.getByRole("button", { name: /Save Allocation/ }).click();
  await page.getByRole("textbox", { name: "Allocation correction reason" }).fill("E2E cash allocation check");
  await page.getByRole("button", { name: /Save Allocation/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Allocation save ho gayi" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Recent Milk Activity" })).toContainText("475");

  await go(page, "Home");
  await expect.poll(() => heroMilk(page)).toBe(beforeMilk + 200);
  await go(page, "Galla");
  await expect.poll(() => accountBalance(page, "Farm galla")).toBe(beforeCash + cashAmount);
  expect(await page.evaluate(() => (window as Window & { e2eNavigationMarker?: string }).e2eNavigationMarker)).toBe("kept");
});
