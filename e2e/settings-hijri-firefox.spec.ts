import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("Hijri estimate and next Gyarhwin appear without Intl Islamic calendar support", async ({ page }, info) => {
  test.skip(info.project.name !== "firefox-hijri");
  await page.addInitScript(() => {
    const NativeDateTimeFormat = Intl.DateTimeFormat;
    Intl.DateTimeFormat = new Proxy(NativeDateTimeFormat, {
      construct(target, args) {
        const options = args[1] as Intl.DateTimeFormatOptions | undefined;
        if (options?.calendar?.startsWith("islamic")) throw new RangeError("Islamic calendar is unavailable in this test");
        return Reflect.construct(target, args);
      },
    });
  });
  await signIn(page);
  await page.goto("/settings/?section=reminders");
  await expect(page.getByText("Aaj ka Hijri andaza")).toBeVisible();
  await expect(page.locator("strong").filter({ hasText: /^\d{1,2} [A-Z][a-z]+(?: [A-Z][a-z]+)? 14\d{2}$/ })).toBeVisible();
  await expect(page.getByText(/^Agli Gyarhwin: \d{1,2} [A-Z][a-z]+ 20\d{2}$/)).toBeVisible();
});
