import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { downloadFromPdfPreview, go, section, signIn, testId } from "./helpers";

test("Khata milk sale receives extra cash, spends the advance, and downloads the issued receipt", async ({ page }, info) => {
  const name = testId(info, "Khata milk E2E");
  await signIn(page);
  await go(page, "Khata");
  await page.getByRole("button", { name: "Customer", exact: true }).click();
  const create = section(page, "Naya customer");
  await create.getByRole("textbox", { name: "Naam" }).fill(name);
  await create.getByRole("button", { name: "Customer save karein" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Customer save ho gaya." })).toBeVisible();
  await go(page, "Doodh");

  const allocation = section(page, "Milk Allocation / Usage");
  await allocation.getByRole("button", { name: /Khata Sale/ }).click();
  await allocation.getByRole("searchbox", { name: "Khata customer search" }).fill(name);
  await allocation.getByRole("option", { name: new RegExp(name) }).click();
  await allocation.getByRole("spinbutton", { name: "Customer Rate" }).fill("100");
  await allocation.getByRole("spinbutton", { name: "Khata quantity" }).fill("1");
  await allocation.getByRole("spinbutton", { name: "Amount received" }).fill("125");
  await allocation.getByRole("combobox", { name: "Khata receiving account" }).selectOption({ label: "Farm galla (Cash)" });
  const save = allocation.getByRole("button", { name: /Save Allocation/ });
  await save.click();
  const receipt = page.getByRole("article", { name: "Khata sale receipt" });
  await expect(receipt).toContainText("Bill ada, advance baqi");
  await expect(receipt).toContainText("Rs 25");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    receipt.getByRole("button", { name: "PDF download karein" }).click(),
  ]);
  expect(readFileSync(await download.path()).subarray(0, 5).toString()).toBe("%PDF-");

  await allocation.getByRole("spinbutton", { name: "Khata quantity" }).fill("1");
  await expect(allocation.getByRole("spinbutton", { name: "Advance adjustment" })).toHaveValue("25");
  await allocation.getByRole("spinbutton", { name: "Amount received" }).fill("75");
  await save.click();
  await expect(receipt).toContainText("Bill poora ada");
  await expect(receipt).toContainText("Advance istemal hua");
  await allocation.getByRole("spinbutton", { name: "Khata quantity" }).fill("1");
  await allocation.getByRole("spinbutton", { name: "Amount received" }).fill("40");
  await save.click();
  await expect(receipt).toContainText("Kuch raqam mili");
  await expect(receipt).toContainText("Rs 60");
  await expect(page.getByText("Is din ki Khata wusooli")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));

  await go(page, "Khata");
  await page.getByRole("searchbox", { name: "Customer dhoondein" }).fill(name);
  await page.getByRole("link").filter({ hasText: name }).first().click();
  await page.getByRole("tab", { name: /^Ledger/ }).click();
  const ledger = page.getByRole("tabpanel");
  await expect(ledger).toContainText("Rs 125");
  await expect(ledger).toContainText("Rs 75");
  await expect(ledger).toContainText("Rs 300");
  await expect(ledger).toContainText("Rs 60");
  for (const received of ["125.00", "75.00", "40.00"]) {
    await expect(ledger.getByText(new RegExp(`1\\.00 L @ Rs 100\\.00/L.*Wusooli Rs ${received}`))).toBeVisible();
  }
  await page.getByRole("tab", { name: /^Wusooli/ }).click();
  const issuedReceipt = await downloadFromPdfPreview(page, page.getByRole("button", { name: "Receipt PDF dekhein" }).first());
  expect(readFileSync(await issuedReceipt.path()).subarray(0, 5).toString()).toBe("%PDF-");
});
