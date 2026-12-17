import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { testId, signIn } from "./helpers";

test("phone Settings opens, saves, restores, and returns to the tile home", async ({ page }) => {
  test.skip(test.info().project.name !== "mobile");
  await signIn(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.evaluate(() => window.localStorage.setItem("farm-settings-section", "farm"));
  await page.goto("/settings/");
  await expect(page.getByTestId("mobile-settings-shortcut")).toHaveCount(0);
  await expect(page.getByTestId("mobile-farm-header")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Farm ki pehchaan/ })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Farm ka naam" })).toHaveCount(0);
  const ownerAvatar = page.getByTestId("settings-owner-avatar");
  await expect(ownerAvatar).toBeVisible();
  await expect(ownerAvatar).toHaveText(/^[A-Z]{1,2}$/);
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();

  await page.getByRole("button", { name: /Farm ki pehchaan/ }).click();
  const phonePreview = page.getByTestId("settings-phone-preview");
  await expect(phonePreview).toBeVisible();
  const phoneMetrics = await phonePreview.evaluate((device) => {
    const screen = device.querySelector<HTMLElement>("[data-testid='settings-phone-screen']");
    const sendIcon = device.querySelector<SVGElement>("[data-testid='settings-phone-send'] svg");
    if (!screen || !sendIcon) throw new Error("The WhatsApp phone preview is missing its screen or send icon.");
    const deviceBounds = device.getBoundingClientRect();
    const screenBounds = screen.getBoundingClientRect();
    return { width: deviceBounds.width, height: deviceBounds.height, screenWidth: screenBounds.width, sendIconClass: sendIcon.getAttribute("class") ?? "" };
  });
  expect(phoneMetrics.width).toBeLessThanOrEqual(300);
  expect(phoneMetrics.height / phoneMetrics.width).toBeGreaterThanOrEqual(1.9);
  expect(phoneMetrics.screenWidth).toBeLessThan(phoneMetrics.width);
  expect(phoneMetrics.sendIconClass).toContain("lucide-send");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const phoneSendClearance = await page.evaluate(() => {
    const send = document.querySelector<HTMLElement>("[data-testid='settings-phone-send']");
    const saveBar = document.querySelector<HTMLElement>("[data-testid='settings-save-bar']");
    if (!send || !saveBar) throw new Error("The phone send control or sticky save bar is missing.");
    const sendBounds = send.getBoundingClientRect();
    const saveBounds = saveBar.getBoundingClientRect();
    return { sendBottom: sendBounds.bottom, saveTop: saveBounds.top, sendHeight: sendBounds.height };
  });
  expect(phoneSendClearance.sendHeight).toBeGreaterThanOrEqual(44);
  expect(phoneSendClearance.sendBottom).toBeLessThanOrEqual(phoneSendClearance.saveTop);
  await page.getByRole("button", { name: "Settings tiles par wapas" }).click();

  const settingsSearch = page.getByRole("searchbox", { name: "Setting dhoondein" });
  await expect(settingsSearch).toBeVisible();
  await settingsSearch.focus();
  const exampleChip = page.getByRole("button", { name: "rate", exact: true });
  await expect(exampleChip).toBeVisible();
  expect(await exampleChip.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("button", { name: /Farm ki pehchaan/ })).toBeVisible();
  await page.getByRole("button", { name: /Doodh ke auqaat/ }).click();
  const threshold = page.getByRole("spinbutton", { name: "Doodh kami alert" });
  await expect(threshold).toBeVisible();
  const original = Number(await threshold.inputValue());
  const changed = original < 80 ? original + 1 : original - 1;
  const save = page.getByRole("button", { name: "Save karein" });
  await threshold.fill(String(changed));
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Settings save ho gayi" })).toBeVisible();

  await threshold.fill(String(original));
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Settings save ho gayi" })).toBeVisible();
  await page.getByRole("button", { name: "Settings tiles par wapas" }).click();
  await expect(page.getByRole("button", { name: /Farm ki pehchaan/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const settingsMenu = page.getByRole("complementary", { name: "Settings sections" });
  const logout = settingsMenu.getByRole("button", { name: "Bahar niklein" });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("app se bahar");
    await dialog.dismiss();
  });
  await logout.click();
  await expect(page.getByRole("searchbox", { name: "Setting dhoondein" })).toBeVisible();
});

test("opening Settings from the app menu collapses it and restores the previous state on exit", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  await expect(page.getByRole("button", { name: "Menu chhupayein" })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const collapsedToggle = page.getByRole("button", { name: "Menu dikhayein" });
  await expect(collapsedToggle).toHaveAttribute("aria-expanded", "false");

  await collapsedToggle.click();
  await expect(page.getByRole("button", { name: "Menu chhupayein" })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByRole("button", { name: "Menu chhupayein" })).toHaveAttribute("aria-expanded", "true");
});

test("desktop keeps the split menu and opens each available section", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/");

  const menu = page.getByRole("navigation", { name: "Settings menu" });
  await expect(menu).toBeVisible();
  const menuToggle = page.getByRole("button", { name: "Menu dikhayein" });
  expect(await menuToggle.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await expect(menuToggle).toHaveAttribute("aria-expanded", "false");
  const checks: Array<{ menu: RegExp; content: RegExp }> = [
    { menu: /Farm ki pehchaan/, content: /Farm ka naam/ },
    { menu: /Zabaan/, content: /App ki zabaan/ },
    { menu: /Yaad-dihani/, content: /Eid ul Adha ka pehla din/ },
    { menu: /Doodh ke auqaat/, content: /Doodh kami alert/ },
    { menu: /Nasl ke din/, content: /Ultrasound/ },
    { menu: /Accounts/, content: /Galla, bank aur logon ke khatay/ },
    { menu: /Maheena band/, content: /Wajah \(zaroori\)/ },
    { menu: /Data · Backup · Import/, content: /Apne farm ki mukammal copy rakhein/ },
  ];

  for (const { menu: label, content } of checks) {
    await menu.getByRole("button", { name: label }).click();
    if (/Yaad-dihani/.test(label.source)) {
      await expect(page.getByLabel("Eid ul Adha ka pehla din", { exact: true })).toBeVisible();
    } else {
      await expect(page.getByText(content).first()).toBeVisible();
    }
    if (/Zabaan/.test(label.source)) {
      const info = page.getByRole("button", { name: "Zabaan ki maloomat" });
      expect(await info.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    }
  }

  const settingsAside = page.getByRole("complementary", { name: "Settings sections" });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("app se bahar");
    await dialog.dismiss();
  });
  await settingsAside.getByRole("button", { name: "Bahar niklein" }).click();
  await expect(menu).toBeVisible();
});

test("desktop active section indicator slides to the selected menu item", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/?section=farm");
  const indicator = page.getByTestId("settings-nav-indicator");
  await expect(indicator).toBeVisible();

  for (const section of ["farm", "accounts", "data"]) {
    const menuItem = page.locator(`[data-settings-section="${section}"]`);
    if (section !== "farm") await menuItem.click();
    await expect.poll(() => page.evaluate((id) => {
      const button = document.querySelector<HTMLElement>(`[data-settings-section="${id}"]`);
      const marker = document.querySelector<HTMLElement>("[data-testid='settings-nav-indicator']");
      if (!button || !marker) return false;
      return Math.abs(button.getBoundingClientRect().top - marker.getBoundingClientRect().top) < 1;
    }, section)).toBe(true);
  }
});

test("laptop Settings keeps every section control inside its panel", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);

  const sections: Array<{ tile: RegExp; content: RegExp }> = [
    { tile: /Farm ki pehchaan/, content: /Farm ka naam/ },
    { tile: /Zabaan/, content: /App ki zabaan/ },
    { tile: /Yaad-dihani/, content: /Eid ki tareekhein/ },
    { tile: /Doodh ke auqaat/, content: /Doodh kami alert/ },
    { tile: /Nasl ke din/, content: /Ultrasound ke din/ },
    { tile: /Accounts/, content: /Galla, bank aur logon ke khatay/ },
    { tile: /Maheena band/, content: /Wajah \(zaroori\)/ },
    { tile: /Team · Super workers/, content: /Har Super worker aik maujooda mulazim record se linked hota hai/ },
    { tile: /Data · Backup · Import/, content: /Apne farm ki mukammal copy rakhein/ },
  ];

  for (const width of [1024, 1037, 1439]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.localStorage.removeItem("farm-settings-section"));
    await page.goto("/settings/");
    const settingsMenu = page.getByRole("navigation", { name: "Settings menu" });
    await expect(settingsMenu).toBeVisible();

    for (const { tile, content } of sections) {
      const sectionTile = settingsMenu.getByRole("button", { name: tile });
      await expect(sectionTile).toBeVisible();
      await sectionTile.click();
      const panel = page.locator('main section[aria-labelledby="active-settings-title"]');
      await expect(panel).toBeVisible();
      await expect(panel).toContainText(content);

      if (/Data · Backup/.test(tile.source)) {
        const disclosures = panel.locator("details > summary").filter({ hasText: "Mazeed reports aur table exports" });
        await expect(disclosures).toHaveCount(1);
        await expect(panel.locator("select")).toHaveCount(0);
        await expect(panel.getByText("Kaam par maujood mulazim chunein")).toHaveCount(0);
        for (const disclosure of await disclosures.all()) {
          await disclosure.click();
          const disclosureOverflow = await panel.evaluate((root) => {
            const visible = (element: Element) => {
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
            };
            return [...root.querySelectorAll("button,input,select,textarea,[role='switch'],summary")]
              .filter(visible)
              .flatMap((element) => {
                const parent = element.parentElement;
                if (!parent) return [];
                const childRect = element.getBoundingClientRect();
                const parentRect = parent.getBoundingClientRect();
                return childRect.left < parentRect.left - 1 || childRect.right > parentRect.right + 1
                  ? [element.getAttribute("aria-label") || element.textContent?.trim().slice(0, 48) || element.tagName]
                  : [];
              });
          });
          expect(disclosureOverflow, `${width}px: ${tile.source}`).toEqual([]);
          await disclosure.click();
        }
      }

      if (/Farm ki pehchaan/.test(tile.source)) {
        await expect(panel.getByRole("img", { name: "Farm ka logo" }).first()).toBeVisible();
        const farmMetrics = await panel.locator(".settings-farm-layout").evaluate((layout) => {
          const activeContent = layout.closest<HTMLElement>("[data-testid='settings-active-content']");
          const logoCard = layout.querySelector<HTMLElement>(".settings-farm-logo-card");
          const copy = layout.querySelector<HTMLElement>(".settings-farm-logo-copy");
          const buttons = [...layout.querySelectorAll<HTMLElement>(".settings-farm-logo-action")];
          if (!activeContent || !logoCard || !copy) throw new Error("Farm Settings layout is incomplete.");
          const contentStyle = getComputedStyle(activeContent);
          const cardRect = logoCard.getBoundingClientRect();
          return {
            panelWidth: activeContent.clientWidth - parseFloat(contentStyle.paddingLeft) - parseFloat(contentStyle.paddingRight),
            columns: getComputedStyle(layout).gridTemplateColumns.split(" ").length,
            copyWidth: copy.getBoundingClientRect().width,
            copyWordBreak: getComputedStyle(copy).wordBreak,
            actionsFit: buttons.every((button) => {
              const rect = button.getBoundingClientRect();
              return rect.left >= cardRect.left - 1 && rect.right <= cardRect.right + 1;
            }),
          };
        });
        expect(farmMetrics.columns, `${width}px Farm columns`).toBe(farmMetrics.panelWidth >= 840 ? 2 : 1);
        expect(farmMetrics.copyWidth, `${width}px logo title width`).toBeGreaterThanOrEqual(192);
        expect(farmMetrics.copyWordBreak).not.toBe("break-all");
        expect(farmMetrics.actionsFit, `${width}px logo actions`).toBe(true);
      }

      if (/Yaad-dihani/.test(tile.source)) {
        const hintAlignment = await panel.locator('label[for="eid-fitr-date"]').evaluate((label) => {
          const heading = label.parentElement;
          const hint = heading?.querySelector<HTMLButtonElement>('button[aria-label="Tareekh ka format"]');
          if (!heading || !hint) return null;
          const headingRect = heading.getBoundingClientRect();
          const labelRect = label.getBoundingClientRect();
          const hintRect = hint.getBoundingClientRect();
          return { headingRect, labelRect, hintRect };
        });
        expect(hintAlignment).not.toBeNull();
        if (hintAlignment) {
          expect(Math.abs((hintAlignment.labelRect.top + hintAlignment.labelRect.bottom) / 2 - (hintAlignment.hintRect.top + hintAlignment.hintRect.bottom) / 2)).toBeLessThanOrEqual(2);
          expect(hintAlignment.hintRect.right).toBeLessThanOrEqual(hintAlignment.headingRect.right + 1);
        }
      }

      if (/Accounts/.test(tile.source)) {
        const accountLayout = await panel.locator('[data-testid="settings-active-content"]').evaluate((content) => {
          const table = content.querySelector<HTMLElement>(".settings-account-table");
          const head = table?.querySelector<HTMLElement>(".settings-account-table__head");
          const summary = content.querySelector<HTMLElement>(".settings-account-summary");
          if (!table || !head || !summary) return null;
          const contentStyle = getComputedStyle(content);
          return {
            panelWidth: content.clientWidth - parseFloat(contentStyle.paddingLeft) - parseFloat(contentStyle.paddingRight),
            headDisplay: getComputedStyle(head).display,
            summaryColumns: getComputedStyle(summary).gridTemplateColumns.split(" ").length,
            tableFits: table.scrollWidth <= table.clientWidth + 1,
          };
        });
        if (accountLayout) {
          expect(accountLayout.headDisplay === "none", `${width}px compact account rows`).toBe(accountLayout.panelWidth <= 760);
          expect(accountLayout.summaryColumns, `${width}px account summary columns`).toBe(accountLayout.panelWidth >= 880 ? 4 : accountLayout.panelWidth >= 480 ? 2 : 1);
          expect(accountLayout.tableFits, `${width}px account table`).toBe(true);
        }
      }

      if (/Data · Backup/.test(tile.source)) {
        const dataLayout = await panel.locator('[data-testid="settings-active-content"]').evaluate((content) => {
          const columns = content.querySelector<HTMLElement>(".settings-data-columns");
          if (!columns) return null;
          const style = getComputedStyle(content);
          return {
            panelWidth: content.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
            columns: getComputedStyle(columns).gridTemplateColumns.split(" ").length,
          };
        });
        if (dataLayout) expect(dataLayout.columns, `${width}px data columns`).toBe(dataLayout.panelWidth >= 840 ? 2 : 1);
      }

      const layout = await panel.evaluate((root) => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        panel: root.clientWidth,
        panelContent: root.scrollWidth,
        overflowing: [...root.querySelectorAll("button,input,select,textarea,[role='switch'],summary")]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            const parent = element.parentElement?.getBoundingClientRect();
            const style = getComputedStyle(element);
            return !!parent && rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden"
              && (rect.left < parent.left - 1 || rect.right > parent.right + 1);
          }).map((element) => element.getAttribute("aria-label") || element.textContent?.trim().slice(0, 48) || element.tagName),
      }));
      expect(layout.document).toBeLessThanOrEqual(layout.viewport);
      expect(layout.panelContent).toBeLessThanOrEqual(layout.panel + 1);
      expect(layout.overflowing, `${width}px: ${tile.source}`).toEqual([]);
    }
  }
});

test("Settings mounts only the selected section and keeps tooltips inside the viewport", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);

  for (const width of [360, 390, 768, 1023, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings/?section=data");
    const panel = page.locator('main section[aria-labelledby="active-settings-title"]');
    await expect(panel).toBeVisible();
    await expect(panel.locator("select")).toHaveCount(0);
    await expect(panel.getByRole("searchbox", { name: "Account dhoondein" })).toHaveCount(0);
    await expect(panel.locator("#settings-import-file")).toHaveCount(1);
    await expect(panel.locator(".settings-farm-logo-card")).toHaveCount(0);
    // The archive import is intentionally available inside its collapsed disclosure too.
    // Assert the primary import control by its accessible name instead of counting both flows.
    await expect(panel.getByLabel("CSV ya Excel file")).toHaveCount(1);
    await expect(page.getByText("Kaam par maujood mulazim chunein")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    if (width === 360) {
      const trigger = page.getByRole("button", { name: "Backup ki maloomat" });
      await trigger.click();
      const tooltip = page.getByRole("tooltip");
      await expect(tooltip).toBeVisible();
      const bounds = await tooltip.evaluate((element) => ({ left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right, viewport: document.documentElement.clientWidth }));
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(bounds.viewport);
      await page.keyboard.press("Escape");
      await expect(tooltip).toHaveCount(0);
    }
  }

  await page.goto("/settings/?section=farm");
  const farmPanel = page.locator('main section[aria-labelledby="active-settings-title"]');
  await expect(farmPanel.locator('[data-testid="farm-logo-file"]')).toHaveCount(1);
  await expect(farmPanel.locator("#settings-import-file")).toHaveCount(0);
  await expect(farmPanel.getByRole("searchbox", { name: "Account dhoondein" })).toHaveCount(0);
});

test("Data dropzone previews a valid CSV and rejects unsupported files without saving records", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/?section=data");
  const csv = [
    "tag,name,species,breed,sex,category,arrival_date,birth_date,estimated_age_months_at_arrival,source,notes",
    `QA-PREVIEW-${Date.now()},Preview only,cow,,female,cow,2026-12-01,,,purchased,No database save expected`,
  ].join("\n");
  const dropzone = page.getByTestId("settings-import-dropzone");
  const importSection = dropzone.locator("xpath=ancestor::section[1]");
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/rest/v1/animals") && request.method() !== "GET") writes.push(request.method());
  });
  await dropzone.evaluate((element, content) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], "qa-preview.csv", { type: "text/csv" }));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, csv);
  await expect(page.getByRole("status").filter({ hasText: "1 entries dekhin · 0 maslay" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "farm ke data mein kuch save nahi hua" })).toBeVisible();
  await expect(page.getByText(/QA-PREVIEW-/)).toBeVisible();
  await expect(importSection.getByRole("alert")).toHaveCount(0);
  expect(writes).toEqual([]);

  await page.getByLabel("CSV ya Excel file").setInputFiles({ name: "not-a-spreadsheet.pdf", mimeType: "application/pdf", buffer: Buffer.from("fictional QA file") });
  await expect(page.getByRole("alert").filter({ hasText: "CSV ya Excel .xlsx file chunein" })).toBeVisible();
});

test("PDF export opens an in-app preview instead of depending on pop-ups", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/?section=data");
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  await page.getByText("Mazeed reports aur table exports").click();

  await page.getByRole("button", { name: "PDF preview" }).first().click();
  const preview = page.getByRole("dialog", { name: "PDF preview" });
  await expect(preview).toBeVisible();
  await expect(preview.locator("iframe")).toHaveAttribute("src", /^blob:/);
  await expect(page.getByRole("status").filter({ hasText: "PDF preview khul gaya hai" })).toBeVisible();
  await preview.getByRole("button", { name: "PDF preview band karein" }).click();
});

test("farm logo preview saves, survives reload, and returns to the built-in mark when removed", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/?section=farm");
  const logo = page.getByRole("img", { name: "Farm ka logo" });
  const image = readFileSync(resolve(process.cwd(), "public/brand/icon-192.png"));
  await page.getByTestId("farm-logo-file").setInputFiles({ name: "qa-farm-logo.png", mimeType: "image/png", buffer: image });
  await expect(logo).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await page.getByRole("button", { name: "Save karein" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings save ho gayi" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("img", { name: "Farm ka logo" })).toHaveAttribute("src", /^data:image\/jpeg;base64,/);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Farm logo hata dein" }).click();
  await expect(page.getByRole("img", { name: "Farm ka logo" })).toHaveAttribute("viewBox", "0 0 512 512");
  await page.getByRole("button", { name: "Save karein" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings save ho gayi" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("img", { name: "Farm ka logo" })).toHaveAttribute("viewBox", "0 0 512 512");
});

test("account drawer creates an account and confirms opening-balance edits", async ({ page }, info) => {
  await signIn(page);
  await page.goto("/settings/");
  await page.getByRole("button", { name: /Accounts/ }).first().click();
  const farmCash = page.locator("article").filter({ hasText: "Farm galla" }).first();
  await expect(farmCash.getByText("Hamesha chalu").first()).toBeVisible();
  await expect(farmCash.getByRole("switch")).toHaveCount(0);
  const totalValue = page.locator('[aria-label="Account summary"] article').filter({ hasText: "Shuru balance" }).locator("strong");
  await expect(totalValue).toContainText("Rs");
  const beforeTotal = Number((await totalValue.innerText()).replace(/[^\d.-]/g, ""));

  const name = testId(info, `QA account ${Date.now()} Long account name for table truncation checks`);
  await page.getByRole("button", { name: /Naya account/ }).click();
  const dialog = page.getByRole("dialog", { name: "Naya account" });
  await expect(dialog.locator("select")).toHaveCount(0);
  const kindSelect = dialog.getByRole("combobox", { name: "Account qism" });
  if (info.project.name === "mobile") {
    await kindSelect.click();
    await dialog.getByRole("option", { name: "Person", exact: true }).click();
  } else {
    await kindSelect.press("ArrowDown");
    await expect(kindSelect).toHaveAttribute("aria-expanded", "true");
    await kindSelect.press("ArrowDown");
    await kindSelect.press("Enter");
  }
  await expect(kindSelect).toContainText("Person");
  await dialog.getByRole("textbox", { name: "Account ka naam" }).fill(name);
  await dialog.getByRole("spinbutton", { name: /Shuru ka baqaya/ }).fill("125");
  await dialog.getByRole("button", { name: "Account shamil karein" }).click();

  const account = page.getByTestId("settings-account-grid").locator('[role="row"][data-testid^="account-row-"]').filter({ hasText: name }).first();
  await expect(account).toBeVisible();
  await expect.poll(async () => Number((await totalValue.innerText()).replace(/[^\d.-]/g, ""))).toBe(beforeTotal + 125);
  const accountGrid = page.getByTestId("settings-account-grid");
  await expect(accountGrid).toHaveAttribute("data-view", "list");
  const panelWidth = await page.getByTestId("settings-active-content").evaluate((content) => {
    const style = getComputedStyle(content);
    return content.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  if (panelWidth > 760) await expect(accountGrid.getByRole("columnheader", { name: "Account" })).toBeVisible();
  else await expect(accountGrid.getByRole("columnheader", { name: "Account" })).toBeHidden();
  await expect(account.locator("h3")).toHaveCSS("text-overflow", "ellipsis");
  await expect(account.locator("h3")).toHaveCSS("white-space", "nowrap");
  await page.getByRole("button", { name: "Grid view" }).click();
  await expect(accountGrid).toHaveAttribute("data-view", "grid");
  await page.reload();
  await expect(page.getByTestId("settings-account-grid")).toHaveAttribute("data-view", "grid");
  await page.getByRole("button", { name: "List view" }).click();
  await expect(accountGrid).toHaveAttribute("data-view", "list");
  const accountStatus = account.locator('[data-column="Status"]');
  await expect(accountStatus.getByText("Chalu", { exact: true })).toHaveCount(1);
  if (info.project.name === "mobile") {
    const bounds = await account.evaluate((card) => {
      const action = card.querySelector<HTMLElement>("summary[aria-label]");
      return { cardWidth: card.clientWidth, contentWidth: card.scrollWidth, cardRight: card.getBoundingClientRect().right, actionRight: action?.getBoundingClientRect().right ?? 0 };
    });
    expect(bounds.contentWidth).toBeLessThanOrEqual(bounds.cardWidth + 1);
    expect(bounds.actionRight).toBeLessThanOrEqual(bounds.cardRight - 12);
  }
  const statusSwitch = account.getByRole("switch", { name: `${name} account chalu` });
  await expect(statusSwitch).toHaveAttribute("aria-checked", "true");
  page.once("dialog", async (dialogEvent) => {
    expect(dialogEvent.message()).toContain("Band karne ke baad");
    await dialogEvent.accept();
  });
  await statusSwitch.click();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(account).toBeVisible();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "false");
  await statusSwitch.click();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "true");
  const actions = account.locator("summary[aria-label]");
  await expect(actions).toHaveCount(1);
  await actions.click();
  await account.getByRole("button", { name: "Edit account" }).click();
  await account.getByRole("spinbutton", { name: /Shuru ka baqaya/ }).fill("250");
  page.once("dialog", async (dialogEvent) => {
    expect(dialogEvent.message()).toContain("125");
    expect(dialogEvent.message()).toContain("250");
    await dialogEvent.accept();
  });
  await account.getByRole("button", { name: "Tabdeeli save karein" }).click();
  await expect(account).toContainText("250");
  await expect.poll(async () => Number((await totalValue.innerText()).replace(/[^\d.-]/g, ""))).toBe(beforeTotal + 250);
});

test("breeding timeline follows available panel width without overlapping controls", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);
  await page.goto("/settings/?section=breeding");
  const timeline = page.getByTestId("settings-breeding-timeline");

  const gantt = page.getByTestId("settings-breeding-gantt");
  const beforeGantt = await gantt.getAttribute("aria-label");
  if (beforeGantt === null) throw new Error("The breeding Gantt label is missing.");
  await page.getByRole("button", { name: "Ultrasound ke din: barhayein" }).click();
  await expect(gantt).not.toHaveAttribute("aria-label", beforeGantt);

  for (const width of [360, 390, 768, 1024, 1037, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(timeline).toBeVisible();
    const layout = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    const metrics = await timeline.evaluate((element) => {
      const columns = getComputedStyle(element).gridTemplateColumns.split(" ").length;
      const panelWidth = element.parentElement?.clientWidth ?? 0;
      const steps = [...element.querySelectorAll<HTMLElement>("[data-breeding-step]")].map((article) => {
        const articleRect = article.getBoundingClientRect();
        const input = article.querySelector<HTMLInputElement>("input[type=number]");
        if (!input) return { title: article.innerText, controlsFit: true, controlsDoNotOverlap: true, labelClearsControls: true };
        const stepper = article.querySelector<HTMLElement>("[data-breeding-step-control]")!;
        const stepperRect = stepper.getBoundingClientRect();
        const decrease = article.querySelector<HTMLButtonElement>("button[aria-label$='kam karein']")!.getBoundingClientRect();
        const inputRect = input.getBoundingClientRect();
        const increase = article.querySelector<HTMLButtonElement>("button[aria-label$='barhayein']")!.getBoundingClientRect();
        const title = article.querySelector<HTMLElement>("p:first-of-type")!.getBoundingClientRect();
        return {
          title: article.innerText,
          controlsFit: decrease.left >= articleRect.left - 1 && increase.right <= articleRect.right + 1 && increase.right <= stepperRect.right + 1,
          controlsDoNotOverlap: decrease.right <= inputRect.left + 1 && inputRect.right <= increase.left + 1,
          labelClearsControls: title.bottom <= decrease.top + 1,
        };
      });
      const iconsCentered = [...element.querySelectorAll<HTMLElement>("[data-breeding-step-control]")].every((control) => ["kam karein", "barhayein"].every((verb) => {
        const button = control.querySelector<HTMLButtonElement>(`button[aria-label$='${verb}']`);
        const icon = button?.querySelector<SVGElement>("svg");
        if (!button || !icon) return false;
        const buttonRect = button.getBoundingClientRect();
        const iconRect = icon.getBoundingClientRect();
        return Math.abs((buttonRect.left + buttonRect.right) / 2 - (iconRect.left + iconRect.right) / 2) <= 1
          && Math.abs((buttonRect.top + buttonRect.bottom) / 2 - (iconRect.top + iconRect.bottom) / 2) <= 1;
      }));
      return { columns, panelWidth, steps, iconsCentered };
    });

    expect(layout.document).toBeLessThanOrEqual(layout.viewport);
    expect(metrics.columns).toBe(metrics.panelWidth >= 768 ? 6 : 1);
    expect(metrics.iconsCentered).toBe(true);
    for (const step of metrics.steps) {
      expect(step.controlsFit, `${width}px: ${step.title}`).toBe(true);
      expect(step.controlsDoNotOverlap, `${width}px: ${step.title}`).toBe(true);
      expect(step.labelClearsControls, `${width}px: ${step.title}`).toBe(true);
    }

    if (width < 1024) {
      const saveBar = page.getByTestId("settings-save-bar");
      await expect(saveBar).toBeVisible();
      const saveButton = saveBar.getByRole("button", { name: "Save karein" });
      expect(await saveButton.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    }
  }
});

test("month lock list recovers after a failed request", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);
  let failures = 0;
  let allowRecovery = false;
  await page.route("**/rest/v1/month_locks**", async (route) => {
    failures += 1;
    if (!allowRecovery) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary test failure" }) });
      return;
    }
    await route.continue();
  });
  await page.goto("/settings/?section=month");
  const error = page.getByRole("alert").filter({ hasText: "Maheenay nahi khulay" });
  await expect(error).toBeVisible();
  expect(failures).toBeGreaterThanOrEqual(1);
  allowRecovery = true;
  await error.getByRole("button", { name: "Dobara koshish" }).click();
  await expect(page.getByRole("button", { name: /: Khula/ }).first()).toBeVisible();
});
