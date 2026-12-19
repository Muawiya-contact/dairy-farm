import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("dashboard keeps the complete tag while syncing search to the URL", async ({ page }) => {
  await signIn(page);
  await page.goto("/breeding/");

  const search = page.getByRole("textbox", { name: "Tag, nasl ya status dhoondein" });
  await expect(search).toBeVisible();
  await search.pressSequentially("103", { delay: 350 });
  await expect(search).toHaveValue("103");
  await expect(page).toHaveURL(/\?q=103$/);
  await expect(page.locator("article.grid")).toHaveCount(1);
  await expect(page.locator("article.grid").first()).toContainText("103");

  await search.fill("");
  await expect(page).not.toHaveURL(/\?q=/);
});
