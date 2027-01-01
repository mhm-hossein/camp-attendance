import { expect, test } from "@playwright/test";
import { loginAdmin, loginMember, seed, watchPageErrors } from "./helpers";

test("dismissing an announcement is ephemeral across reloads and user sessions", async ({
  page,
}) => {
  const errors = watchPageErrors(page);
  const body = `اعلان موقت ${Date.now()}`;

  await loginAdmin(page);
  await page.goto("/admin/messages");
  await page.locator("#message-body").fill(body);
  await page.getByRole("button", { name: "انتشار پیام" }).click();
  const row = page.locator("li").filter({ hasText: body });
  await expect(row).toBeVisible();

  // View the announcement from the public home page in the same browser storage.
  await page.context().clearCookies();
  await page.goto("/");
  const banner = page
    .getByRole("region", { name: "اعلان" })
    .filter({ hasText: body });
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "بستن اعلان" }).click();
  await expect(banner).toHaveCount(0);

  // Reloading must show the announcement again.
  await page.reload();
  await expect(banner).toBeVisible();

  // Another user session in the same browser must still see it, even though
  // the previous session dismissed it.
  await loginMember(page, seed.members.a);
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "بستن اعلان" }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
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
