import { expect, test } from "@playwright/test";
import { go, section, signIn, testId, todayPK } from "./helpers";

test("shows a shift-specific production drop in the reminder bell and dismisses it without milk writes", async ({ page }, info) => {
  let alertAnimalId = "00000000-0000-4000-8000-000000000001";
  const writes: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    const milkWrite = path.endsWith("/animal_milk") || path.endsWith("/milk_shifts")
      || path.endsWith("/rpc/save_milk_entry_with_dispositions")
      || path.endsWith("/rpc/correct_milk_entry_with_dispositions");
    if (milkWrite && request.method() !== "GET") writes.push(`${request.method()} ${path}`);
  });
  await page.route("**/rest/v1/rpc/herd_alerts*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify([{
      alert_kind: "milk_drop_morning", severity: "today", due_date: todayPK(), animal_id: alertAnimalId,
      tag: "MILK-DROP-QA", message: "MILK-DROP-QA: subah ka doodh 7 din ke ausat se kam — ausat 10.00 L, aaj 8.00 L; 2.00 L (20.0%) kam",
      days_left: 0,
    }]),
  }));
  // This test isolates its milk alert from every other reminder source. The
  // shared E2E database can contain inventory alerts created by earlier specs.
  for (const rpc of ["animal_breeding_alerts", "animal_care_alerts", "inventory_alerts", "staff_checklist_summary"]) {
    await page.route(`**/rest/v1/rpc/${rpc}*`, (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "[]",
    }));
  }

  await signIn(page);
  const trigger = page.locator('button[aria-controls="herd-reminder-list"]');
  await expect(trigger).toHaveAccessibleName(/1 unread notifications/);
  await trigger.click();
  const notifications = page.getByRole("region", { name: "Farm notifications" });
  await expect(notifications)
    .toContainText("ausat 10.00 L, aaj 8.00 L; 2.00 L (20.0%) kam");
  await notifications.getByRole("listitem").filter({ hasText: "ausat 10.00 L, aaj 8.00 L; 2.00 L (20.0%) kam" }).getByRole("button", { name: "Parh liya", exact: true }).click();
  await expect(notifications.getByRole("listitem").filter({ hasText: "ausat 10.00 L, aaj 8.00 L; 2.00 L (20.0%) kam" })).toContainText("Parh liya");
  await expect(trigger).toBeVisible();
  expect(writes).toEqual([]);
  await trigger.click();
  await expect(notifications).toBeHidden();

  const tag = testId(info, "MILK-DROP-PROFILE");
  await go(page, "Janwar");
  await page.getByRole("button", { name: "Naya" }).click();
  const create = section(page, "Naya janwar");
  await create.getByRole("textbox", { name: "Tag number" }).fill(tag);
  await create.getByLabel("Farm mein aane ki tareekh").fill(todayPK());
  await create.getByLabel("Milk status").selectOption("milking");
  await create.getByRole("button", { name: "Janwar save karein" }).click();
  const animalLink = page.getByRole("link").filter({ hasText: tag });
  await expect(animalLink).toBeVisible();
  const href = await animalLink.getAttribute("href");
  alertAnimalId = new URL(href!, page.url()).searchParams.get("id")!;
  await animalLink.click();
  await expect(section(page, "Aik nazar mein")).toContainText("ausat 10.00 L, aaj 8.00 L; 2.00 L (20.0%) kam");
});
