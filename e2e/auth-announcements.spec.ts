import { expect, test } from "@playwright/test";
import { loginAdmin, watchPageErrors } from "./helpers";

test("admin announcements are hidden on login and register pages", async ({
  page,
}) => {
  const errors = watchPageErrors(page);
  const body = `اعلان صفحه اصلی ${Date.now()}`;

  await loginAdmin(page);
  await page.goto("/admin/messages");
  await page.locator("#message-body").fill(body);
  await page.getByRole("button", { name: "انتشار پیام" }).click();
  const row = page.locator("li").filter({ hasText: body });
  await expect(row).toBeVisible();

  const banner = page
    .getByRole("region", { name: "اعلان" })
    .filter({ hasText: body });

  await page.context().clearCookies();
  await page.goto("/login");
  await expect(banner).toHaveCount(0);

  await page.goto("/register");
  await expect(banner).toHaveCount(0);

  // The announcement still belongs to the public home page.
  await page.goto("/");
  await expect(banner).toBeVisible();

  // Clean up the announcement so later specs start from the seeded state.
  await page.context().clearCookies();
  await loginAdmin(page);
  await page.goto("/admin/messages");
  const cleanupRow = page.locator("li").filter({ hasText: body });
  await cleanupRow.getByRole("button", { name: "حذف" }).click();
  await expect(cleanupRow).toHaveCount(0);
  expect(errors).toEqual([]);
});
