import { expect, test } from "@playwright/test";
import { accountBalance, go, section, signIn, testId } from "./helpers";

const heroMilk = async (page: import("@playwright/test").Page) => {
  const text = (await page.getByText("Today's Milk Production", { exact: true }).locator("..").textContent()) ?? "";
  const match = text.match(/Today's Milk Production\s*([\d,.]+)\s*L/);
  if (!match) throw new Error(`Today's milk is missing: ${text}`);
  return Number(match[1].replaceAll(",", ""));
};

const homeCashSale = async (page: import("@playwright/test").Page) => {
  const text = (await page.getByText("Today's Cash Sale", { exact: true }).locator("..").textContent()) ?? "";
  const match = text.match(/Rs\s*([\d,]+(?:\.\d+)?)/);
  if (!match) throw new Error(`Today's cash sale is missing: ${text}`);
  return Number(match[1].replaceAll(",", ""));
};

test("direct cash sale refreshes Home and Galla without a Khata customer", async ({ page }, info) => {
  await signIn(page);
  const beforeMilk = await heroMilk(page);
  const beforeHomeCash = await homeCashSale(page);
  const customer = testId(info, "Unaffected Khata");
  if (info.project.name !== "mobile") {
    await go(page, "Khata");
    await page.getByRole("button", { name: "Customer", exact: true }).click();
    const create = section(page, "Naya customer");
    await create.getByRole("textbox", { name: "Naam" }).fill(customer);
    await create.getByRole("spinbutton", { name: "Pichla baqaya" }).fill("500");
    await create.getByRole("button", { name: "Customer save karein" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Customer save ho gaya." })).toBeVisible();
  }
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

  const quantity = 2;
  const cashAmount = 475;
  let saleNumber = "";
  // The shared mobile pass checks responsive production entry. The desktop
  // pass owns the cash allocation so it does not inherit mobile seed stock.
  if (!morning) {
    await page.getByLabel("Quantity (Litres)", { exact: true }).fill(String(quantity));
    const rate = page.getByLabel("Rate per Litre (Rs.)", { exact: true });
    const amount = page.getByLabel("Total Amount (Rs.)", { exact: true });
    await rate.fill("160");
    await expect(amount).toHaveValue((quantity * 160).toFixed(2));
    await amount.fill(String(cashAmount));
    await page.getByRole("combobox", { name: "Receiving Account" }).selectOption({ label: "Farm galla (Galla)" });
    await page.getByRole("button", { name: /Save Cash Sale/ }).click();
    // The manually adjusted amount differs from the calculated total by over 30%.
    await expect(page.getByRole("alert").filter({ hasText: "Dobara Save dabayein" })).toBeVisible();
    await page.getByRole("button", { name: /Save Cash Sale/ }).click();
    const saved = page.getByRole("status").filter({ hasText: /CS-\d+ save ho gayi/ });
    await expect(saved).toBeVisible();
    saleNumber = (await saved.textContent())!.match(/CS-\d+/)![0];
    const shiftSales = page.getByRole("region", { name: "Is shift ki naqd sales" });
    await expect(shiftSales).toContainText(saleNumber);
    await expect(shiftSales).toContainText("475");
  }

  await go(page, "Home");
  await expect.poll(() => heroMilk(page)).toBe(beforeMilk + 200);
  if (!morning) {
    await expect.poll(() => homeCashSale(page)).toBe(beforeHomeCash + cashAmount);
    await go(page, "Galla");
    await expect.poll(() => accountBalance(page, "Farm galla")).toBe(beforeCash + cashAmount);
    await go(page, "Khata");
    await page.getByRole("searchbox", { name: "Customer dhoondein" }).fill(customer);
    await page.getByRole("link").filter({ hasText: customer }).first().click();
    await expect(page.getByRole("region", { name: "Customer ka khulasa" })).toContainText("Rs 500");
    await page.getByRole("tab", { name: /^Ledger/ }).click();
    await expect(page.getByRole("tabpanel")).not.toContainText("475");
    expect(await page.evaluate(() => (window as Window & { e2eNavigationMarker?: string }).e2eNavigationMarker)).toBe("kept");
    await go(page, "Reports");
    await page.getByRole("link", { name: "Cash Sale Report", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "Cash Sale Report" })).toBeVisible();
    const reportRow = page.getByRole("row").filter({ hasText: saleNumber });
    await expect(reportRow).toContainText("475");
  }
  if (morning) expect(await page.evaluate(() => (window as Window & { e2eNavigationMarker?: string }).e2eNavigationMarker)).toBe("kept");
});
