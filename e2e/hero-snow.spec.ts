import { expect, test } from "@playwright/test";

test("hero snow drift paints above the falling snowflakes", async ({ page }) => {
  await page.goto("/");
  const layers = await page.evaluate(() => {
    const flake = document.querySelector<HTMLElement>(".hero-snow-flake");
    const pile = document.querySelector<HTMLElement>(".hero-snow-pile");
    if (!flake || !pile) return null;
    return {
      flakeZ: Number.parseInt(getComputedStyle(flake).zIndex, 10) || 0,
      pileZ: Number.parseInt(getComputedStyle(pile).zIndex, 10) || 0,
    };
  });

  expect(layers).not.toBeNull();
  expect(layers!.pileZ).toBeGreaterThan(layers!.flakeZ);
});
