import { expect, test } from "@playwright/test";
import { testId, signIn } from "./helpers";

test("phone Settings opens, saves, restores, and returns to the tile home", async ({ page }) => {
  test.skip(test.info().project.name !== "mobile");
  await signIn(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/settings/");
  await expect(page.getByTestId("mobile-settings-shortcut")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();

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

test("desktop keeps the split menu and opens each available section", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop");
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings/");

  const menu = page.getByRole("navigation", { name: "Settings menu" });
  await expect(menu).toBeVisible();
  const menuToggle = page.getByRole("button", { name: "Menu chhupayein" });
  expect(await menuToggle.evaluate((button) => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  const checks: Array<{ menu: RegExp; content: RegExp }> = [
    { menu: /Farm ki pehchaan/, content: /Farm ka naam/ },
    { menu: /Zabaan/, content: /App ki zabaan/ },
    { menu: /Yaad-dihani/, content: /Eid ul Adha ka pehla din/ },
    { menu: /Doodh ke auqaat/, content: /Doodh kami alert/ },
    { menu: /Nasl ke din/, content: /Ultrasound/ },
    { menu: /Accounts/, content: /Khata accounts/ },
    { menu: /Maheena band/, content: /Wajah \(zaroori\)/ },
    { menu: /Data · Backup · Import/, content: /Mukammal backup/ },
  ];

  for (const { menu: label, content } of checks) {
    await menu.getByRole("button", { name: label }).click();
    if (/Yaad-dihani/.test(label.source)) {
      await expect(page.getByLabel("Eid ul Adha ka pehla din", { exact: true })).toBeVisible();
    } else {
      await expect(page.getByText(content).first()).toBeVisible();
    }
    if (/Zabaan/.test(label.source)) {
      const info = page.locator('summary[aria-label="Zabaan ki maloomat"]');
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

test("tablet Settings keeps every section control inside its panel", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);

  const sections: Array<{ tile: RegExp; content: RegExp }> = [
    { tile: /Farm ki pehchaan/, content: /Farm ka naam/ },
    { tile: /Zabaan/, content: /App ki zabaan/ },
    { tile: /Yaad-dihani/, content: /Eid ul Adha ka pehla din/ },
    { tile: /Doodh ke auqaat/, content: /Doodh kami alert/ },
    { tile: /Nasl ke din/, content: /Ultrasound ke din/ },
    { tile: /Accounts/, content: /Khata accounts/ },
    { tile: /Maheena band/, content: /Wajah \(zaroori\)/ },
    { tile: /Data · Backup · Import/, content: /Mukammal backup/ },
  ];

  for (const width of [1024, 1037, 1439]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.localStorage.removeItem("farm-settings-section"));
    await page.goto("/settings/");

    for (const { tile, content } of sections) {
      const sectionTile = page.getByRole("button", { name: tile });
      await expect(sectionTile).toBeVisible();
      await sectionTile.click();
      const panel = page.locator('main section[aria-labelledby="active-settings-title"]');
      await expect(panel).toBeVisible();
      await expect(panel).toContainText(content);

      if (/Data · Backup/.test(tile.source)) {
        const disclosures = panel.locator("details.rounded-2xl > summary");
        await expect(disclosures).toHaveCount(4);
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
      await page.getByRole("button", { name: "Settings tiles par wapas" }).click();
    }
  }
});

test("account drawer creates an account and confirms opening-balance edits", async ({ page }, info) => {
  await signIn(page);
  await page.goto("/settings/");
  await page.getByRole("button", { name: /Accounts/ }).first().click();
  const farmCash = page.locator("article").filter({ hasText: "Farm galla" }).first();
  await expect(farmCash.getByText("Hamesha chalu").first()).toBeVisible();
  await expect(farmCash.getByRole("switch")).toHaveCount(0);

  const name = testId(info, `QA account ${Date.now()}`);
  await page.getByRole("button", { name: /Naya account/ }).click();
  const dialog = page.getByRole("dialog", { name: "Naya account" });
  await dialog.getByRole("textbox", { name: "Account ka naam" }).fill(name);
  await dialog.getByRole("spinbutton", { name: /Shuru ka baqaya/ }).fill("125");
  await dialog.getByRole("button", { name: "Account shamil karein" }).click();

  const account = page.locator("article").filter({ hasText: name }).first();
  await expect(account).toBeVisible();
  const accountGrid = page.getByTestId("settings-account-grid");
  const columnCount = await accountGrid.evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length);
  expect(columnCount).toBe(info.project.name === "desktop" ? 2 : 1);
  if (info.project.name === "mobile") {
    const bounds = await account.evaluate((card) => {
      const action = card.querySelector<HTMLButtonElement>("button[aria-expanded]");
      return { cardWidth: card.clientWidth, contentWidth: card.scrollWidth, cardRight: card.getBoundingClientRect().right, actionRight: action?.getBoundingClientRect().right ?? 0 };
    });
    expect(bounds.contentWidth).toBeLessThanOrEqual(bounds.cardWidth + 1);
    expect(bounds.actionRight).toBeLessThanOrEqual(bounds.cardRight - 12);
  }
  const statusSwitch = account.getByRole("switch", { name: `${name} account chalu` });
  await expect(statusSwitch).toHaveAttribute("aria-checked", "true");
  await statusSwitch.click();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(account).toBeVisible();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "false");
  await statusSwitch.click();
  await expect(statusSwitch).toHaveAttribute("aria-checked", "true");
  await account.getByRole("button", { name: "Edit" }).click();
  await account.getByRole("spinbutton", { name: /Shuru ka baqaya/ }).fill("250");
  page.once("dialog", async (dialogEvent) => {
    expect(dialogEvent.message()).toContain("125");
    expect(dialogEvent.message()).toContain("250");
    await dialogEvent.accept();
  });
  await account.getByRole("button", { name: "Tabdeeli save karein" }).click();
  await expect(account).toContainText("250");
});

test("breeding timeline follows available panel width without overlapping controls", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await signIn(page);
  await page.goto("/settings/?section=breeding");
  const timeline = page.getByTestId("settings-breeding-timeline");

  for (const width of [360, 390, 1024, 1037, 1280, 1440, 1920]) {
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
      return { columns, panelWidth, steps };
    });

    expect(layout.document).toBeLessThanOrEqual(layout.viewport);
    expect(metrics.columns).toBe(metrics.panelWidth >= 1180 ? 6 : 1);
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
