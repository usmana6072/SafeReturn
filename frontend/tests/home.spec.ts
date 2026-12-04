import { test, expect } from "@playwright/test";
import en from "../messages/en.json";
import ur from "../messages/ur.json";

test("homepage renders honest catalog state and expandable FAQ", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en.title);
  await expect(page.getByText(en.catalogEmpty)).toBeVisible();
  await page.getByText(en.faqs[0][0], { exact: true }).click();
  await expect(page.getByText(en.faqs[0][1], { exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("carry use-case section is placed after products and its image stays responsive", async ({ page }) => {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const section = page.locator(".home-carry-section");
    const image = section.locator("img");
    await expect(section.getByRole("heading", { name: "Made for the things you carry" })).toBeVisible();
    await expect(image).toHaveAttribute("alt", "SafeReturn QR stickers shown on everyday belongings, bags, helmets, and cars.");
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    expect(await page.locator("#stickers").evaluate(el => el.nextElementSibling?.classList.contains("home-carry-section"))).toBe(true);
    expect(await section.evaluate(el => el.nextElementSibling?.id)).toBe("how-it-works");
    const dimensions = await image.evaluate((el: HTMLImageElement) => ({
      width: el.naturalWidth,
      height: el.naturalHeight,
      renderedWidth: el.getBoundingClientRect().width,
      sectionRight: el.closest(".home-carry-section")!.getBoundingClientRect().right,
    }));
    expect(Math.abs(dimensions.width / dimensions.height - 1264 / 843)).toBeLessThan(0.01);
    expect(dimensions.renderedWidth).toBeLessThanOrEqual(1200);
    expect(dimensions.sectionRight).toBeLessThanOrEqual(width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("homepage desktop Shop navigation opens the public shop", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/");
  const homeShop = page.locator(".desktop-nav").getByRole("link", { name: "Shop" });
  await expect(homeShop).toHaveAttribute("href", "/shop");
  const origin = await homeShop.boundingBox();
  expect(origin).not.toBeNull();
  const expansion = page.waitForSelector(".navigation-transition-layer");
  await homeShop.click();
  const layer = await expansion;
  const measured = await layer.evaluate(el => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top), width: parseFloat(el.style.width), height: parseFloat(el.style.height) }));
  expect(measured.left).toBeCloseTo(origin!.x, 2);
  expect(measured.top).toBeCloseTo(origin!.y, 2);
  expect(measured.width).toBeCloseTo(origin!.width, 2);
  expect(measured.height).toBeCloseTo(origin!.height, 2);
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.locator(".navigation-transition-layer")).toHaveCount(0);
  await expect(page.locator(".storefront-header .desktop-nav").getByRole("link", { name: "Shop" })).toHaveAttribute("href", "/shop");
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/shop$/);
});

test("homepage Login and signup links navigate both ways and keep browser history", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/");
  await page.locator(".desktop-nav").getByRole("link", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.locator(".auth-switch").getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await page.locator(".auth-switch").getByRole("link", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/signup$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/login$/);
});

test("reduced motion keeps homepage navigation working without an overlay", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/");
  await page.locator(".desktop-nav").getByRole("link", { name: "Shop" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.locator(".navigation-transition-layer")).toHaveCount(0);
});

test("language switch changes server-rendered direction and persists", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "اردو", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ur");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(ur.title);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ur");
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("translations retain identical keys and list lengths", () => {
  expect(Object.keys(ur).sort()).toEqual(Object.keys(en).sort());
  for (const key of ["chips", "steps", "faqs"] as const) expect(ur[key]).toHaveLength(en[key].length);
});

for (const width of [320, 360, 375, 390, 412, 430, 768, 1024, 1440]) {
  test(`layout fits ${width}px in English and Urdu`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    for (const language of ["en", "ur"]) {
      if (language === "ur") await page.getByRole("button", { name: "اردو", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (width < 800) {
        await page.locator(".mobile-menu summary").click();
        await expect(page.locator(".mobile-menu nav")).toBeVisible();
        await page.locator(".mobile-menu summary").click();
      }
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/home-${language}-${width}.png`, fullPage: true });
      }
    }
  });
}

test("keyboard skip link reaches main content", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: en.skip })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
});

test("mobile navigation and FAQ work without JavaScript", async ({ browser,baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(baseURL!);
  await page.locator(".mobile-menu summary").click();
  await expect(page.locator(".mobile-menu nav")).toBeVisible();
  await page.getByText(en.faqs[0][0], { exact: true }).click();
  await expect(page.getByText(en.faqs[0][1], { exact: true })).toBeVisible();
  await context.close();
});
