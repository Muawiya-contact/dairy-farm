import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { downloadFromPdfPreview, go, section, signIn, testId } from "./helpers";

test("customer payment updates the balance and downloads a real PDF receipt", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const name = testId(info, "Khata test");
  await signIn(page);
  await go(page, "Khata");
  await page.getByRole("button", { name: "Customer", exact: true }).click();
  const create = section(page, "Naya customer");
  await create.getByRole("textbox", { name: "Naam" }).fill(name);
  await create.getByRole("spinbutton", { name: "Pichla baqaya" }).fill("500");
  await create.getByRole("button", { name: "Customer save karein" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Customer save ho gaya." })).toBeVisible();
  await page.getByRole("searchbox", { name: "Customer dhoondein" }).fill(name);
  await page.getByRole("link").filter({ hasText: name }).first().click();
  await expect(page.getByRole("region", { name: "Customer ka khulasa" })).toContainText("Rs 500");
  await expect(page.locator('[aria-label="Maheene ka hisaab"] .overflow-y-auto')).toBeVisible();
  const desktopLayout = await page.evaluate(() => {
    const detail = document.querySelector(".customer-detail-shell")?.getBoundingClientRect();
    const tabs = document.querySelector<HTMLElement>("[role=tablist]");
    return {
      viewportWidth: document.documentElement.clientWidth,
      viewportHeight: window.innerHeight,
      documentWidth: document.documentElement.scrollWidth,
      documentHeight: document.documentElement.scrollHeight,
      detailBottom: detail?.bottom ?? Infinity,
      tabWidth: tabs?.clientWidth ?? 0,
      tabScrollWidth: tabs?.scrollWidth ?? 0,
      summaryFits: (() => {
        const summary = document.querySelector<HTMLElement>('[aria-label="Maheene ka hisaab"] .overflow-y-auto');
        return !!summary && summary.scrollHeight <= summary.clientHeight + 1;
      })(),
    };
  });
  expect(desktopLayout.documentWidth).toBeLessThanOrEqual(desktopLayout.viewportWidth);
  expect(desktopLayout.documentHeight).toBeLessThanOrEqual(desktopLayout.viewportHeight);
  expect(desktopLayout.detailBottom).toBeLessThanOrEqual(desktopLayout.viewportHeight);
  expect(desktopLayout.tabScrollWidth).toBeLessThanOrEqual(desktopLayout.tabWidth);
  expect(desktopLayout.summaryFits).toBe(true);
  await page.getByRole("button", { name: "Wusooli", exact: true }).first().click();
  const payment = page.getByRole("dialog", { name: "Wusooli likhein" });
  const paymentAmount = payment.getByRole("textbox", { name: "Raqam" });
  await paymentAmount.fill("jidifef");
  await expect(payment.getByRole("alert")).toHaveText("Raqam mein sirf theek digits likhein.");
  await expect(paymentAmount).toHaveAttribute("aria-invalid", "true");
  await payment.getByRole("button", { name: "Wusooli save karein" }).click();
  await expect(page.getByRole("region", { name: "Customer ka khulasa" })).toContainText("Rs 500");
  expect(await paymentAmount.inputValue()).toBe("jidifef");
  await paymentAmount.fill("100");
  await expect(payment.getByRole("alert")).toHaveCount(0);
  await payment.getByRole("combobox", { name: "Kis account mein" }).selectOption({ label: "Farm galla" });
  await payment.getByRole("button", { name: "Wusooli save karein" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Wusooli save ho gayi." })).toBeVisible();
  await expect(page.getByRole("region", { name: "Customer ka khulasa" })).toContainText("Rs 400");

  await page.getByRole("tab", { name: "Wusooli" }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Rs 100");
  const receipt = page.getByRole("button", { name: "Receipt PDF dekhein" }).first();
  const download = await downloadFromPdfPreview(page, receipt);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
  const bytes = readFileSync(await download.path());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");

  const khulasaTab = page.getByRole("tab", { name: "Khulasa" });
  await page.getByRole("tab", { name: "Ledger" }).click();
  await expect(page).toHaveURL(/tab=ledger/);
  await expect(page.getByRole("tabpanel")).toContainText("Wusooli (−)");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("region", { name: "Customer ke jaldi actions" })).toBeVisible();
  const mobileWidth = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
  expect(mobileWidth.content).toBeLessThanOrEqual(mobileWidth.viewport);
  const mobileBalanceBottom = await page.getByRole("region", { name: "Customer ka khulasa" }).evaluate((element) => element.getBoundingClientRect().bottom);
  const mobileActionsBottom = await page.getByRole("region", { name: "Customer ke jaldi actions" }).evaluate((element) => element.getBoundingClientRect().bottom);
  expect(mobileBalanceBottom).toBeLessThanOrEqual(844);
  expect(mobileActionsBottom).toBeLessThanOrEqual(844);
  await page.setViewportSize({ width: 1440, height: 900 });
  await khulasaTab.click();
  await page.getByRole("button", { name: "Mazeed options" }).click();
  await page.getByRole("menuitem", { name: "Khata band karein" }).click();
  const closeDialog = page.getByRole("dialog", { name: /Khata band karein/ });
  await closeDialog.getByRole("combobox", { name: "Aakhri account" }).selectOption({ label: "Farm galla" });
  await closeDialog.getByLabel("Wajah").fill("E2E final settlement");
  await closeDialog.getByRole("button", { name: "Agay barhein" }).click();
  await expect(closeDialog.getByRole("button", { name: /Aakhri hisaab save/ })).toBeDisabled();
  await closeDialog.getByRole("checkbox", { name: "Main samajhta hoon" }).check();
  await closeDialog.getByRole("button", { name: /Aakhri hisaab save/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Aakhri hisaab record ho gaya" })).toBeVisible();
});
