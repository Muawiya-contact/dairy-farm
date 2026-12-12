import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Download, type Locator, type Page, type TestInfo } from "@playwright/test";
import { todayPK } from "../src/lib/dates";

export { todayPK };

export function testId(info: TestInfo, prefix: string): string {
  return `${prefix}-${info.project.name}-${info.retry}`;
}

export async function signIn(page: Page): Promise<void> {
  const { email, password } = JSON.parse(readFileSync(resolve("e2e/.local-auth.json"), "utf8")) as { email: string; password: string };
  await page.goto("/");
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Login karein", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Assalam o Alaikum/ })).toBeVisible();
}

export async function go(page: Page, name: string): Promise<void> {
  if (name === "Janwar") {
    await page.goto("/janwar/?records=1");
    return;
  }
  const animalMenu = page.getByRole("button", { name: /^(Animal menu|جانوروں کا مینو)$/ });
  if (await animalMenu.isVisible().catch(() => false)) await animalMenu.click();
  const destination = page.getByRole("link", { name, exact: true }).first();
  if (!(await destination.isVisible().catch(() => false))) {
    const expandMenu = page.getByRole("button", { name: "Menu dikhayein" });
    if (await expandMenu.isVisible().catch(() => false)) await expandMenu.click();
  }
  await page.getByRole("link", { name, exact: true }).filter({ visible: true }).first().click();
}

export async function downloadFromPdfPreview(page: Page, action: Locator): Promise<Download> {
  await action.click();
  const preview = page.getByRole("dialog", { name: "PDF preview" });
  await expect(preview).toBeVisible();
  await expect(preview.locator("iframe")).toHaveAttribute("src", /^blob:/);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    preview.getByRole("button", { name: "PDF download karein" }).click(),
  ]);
  await preview.getByRole("button", { name: "PDF preview band karein" }).click();
  return download;
}

export function section(page: Page, heading: string | RegExp) {
  const headingLocator = typeof heading === "string"
    ? page.getByRole("heading", { name: heading, exact: true })
    : page.getByRole("heading", { name: heading });
  return page.locator("section").filter({ has: headingLocator }).first();
}

export function moneyValue(text: string): number {
  const match = text.replace(/\u00a0/g, " ").match(/(?:Baqi|Baaki|Aakhir)\s+Rs\s*(-?[\d,]+(?:\.\d{1,2})?)/i);
  if (!match) throw new Error(`No balance in: ${text}`);
  return Number(match[1].replaceAll(",", ""));
}

export async function chooseGallaSection(page: Page, name: string): Promise<void> {
  const sections = page.getByRole("navigation", { name: "Galla sections" });
  await sections.getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

export async function accountBalance(page: Page, name: string): Promise<number> {
  await chooseGallaSection(page, "Accounts");
  const card = section(page, "Account ka khulasa").getByRole("button").filter({ hasText: name });
  await expect(card).toBeVisible();
  return moneyValue((await card.textContent()) ?? "");
}
