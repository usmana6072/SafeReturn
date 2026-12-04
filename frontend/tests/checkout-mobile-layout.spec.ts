import { expect, test } from "@playwright/test";

test("Urdu checkout menu and payment steps stay inside mobile viewport", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "safereturn-language", value: "ur", url: baseURL! }]);

  for (const width of [390, 720]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/checkout?orderId=10000000-0000-4000-8000-000000000001");

    const stepper = page.locator(".checkout-stepper");
    await expect(stepper).toBeVisible();
    expect(await stepper.evaluate(element => ({
      display: getComputedStyle(element).display,
      fits: element.scrollWidth <= element.clientWidth,
      labelsFit: [...element.querySelectorAll<HTMLElement>(".checkout-step > span:last-child")]
        .every(label => label.scrollWidth <= label.clientWidth),
    }))).toEqual({ display: "grid", fits: true, labelsFit: true });

    await page.locator(".storefront-mobile-menu summary").click();
    const menu = page.locator(".storefront-mobile-menu nav");
    await expect(menu).toBeVisible();
    const bounds = await menu.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
