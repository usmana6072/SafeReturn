import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", route => route.fulfill({
    contentType: "application/javascript",
    body: "window.turnstile={render:(el,o)=>{setTimeout(()=>o.callback(o.action+':'+o.cData+':'+crypto.randomUUID()),20);return 'fixture';},remove:()=>{}};",
  }));
});

test("finder can submit without location after explicit contact consent", async ({ page }) => {
  await page.goto(`/q/${process.env.PUBLIC_QR_LOST}`);
  const form = page.locator("form[data-finder-message]");
  await form.getByLabel("Email", { exact: true }).fill("finder@example.test");
  await form.getByLabel("Message", { exact: true }).fill("I found your keys near the shop.");
  await form.getByRole("checkbox", { name: /I consent/ }).check();
  await form.getByRole("button", { name: "Send secure message", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your message is saved" })).toBeVisible({ timeout: 30000 });
});

test("finder message is sent with location after consent and geolocation succeeds", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", { value: {
      getCurrentPosition: (success: (position: unknown) => void) => success({
        coords: { latitude: 31.5204, longitude: 74.3587, accuracy: 18 },
        timestamp: Date.UTC(2026, 11, 13, 12),
      }),
    } });
  });
  await page.goto(`/q/${process.env.PUBLIC_QR_LOST}`);
  const form = page.locator("form[data-finder-message]");
  await form.getByLabel("Email", { exact: true }).fill("finder-location@example.test");
  await form.getByLabel("Message", { exact: true }).fill("I found your keys near the station.");
  await form.getByRole("button", { name: "Use my current location" }).click();
  await expect(form.getByRole("status")).toContainText("Location attached");
  await expect(form.locator('[name="latitude"]')).toHaveValue("31.5204");
  await expect(form.locator('[name="longitude"]')).toHaveValue("74.3587");
  await expect(form.locator('[name="captured_at"]')).toHaveValue("2026-12-13T12:00:00.000Z");
  await form.getByRole("checkbox", { name: /I consent/ }).check();
  await form.getByRole("button", { name: "Send secure message", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your message is saved" })).toBeVisible({ timeout: 30000 });
});

test("finder message can be sent while optional location lookup is still pending", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", { value: {
      getCurrentPosition: () => {},
    } });
  });
  await page.goto(`/q/${process.env.PUBLIC_QR_LOST}`);
  const form = page.locator("form[data-finder-message]");
  await form.getByLabel("Email", { exact: true }).fill("finder-pending-location@example.test");
  await form.getByLabel("Message", { exact: true }).fill("I found your keys near the station.");
  await form.getByRole("button", { name: "Use my current location" }).click();
  await expect(form.getByRole("button", { name: "Send secure message", exact: true })).toBeEnabled();
  await form.getByRole("checkbox", { name: /I consent/ }).check();
  await form.getByRole("button", { name: "Send secure message", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your message is saved" })).toBeVisible({ timeout: 30000 });
});

test("revoking location consent discards a delayed browser response", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", { value: {
      getCurrentPosition: (success: (position: unknown) => void) => {
        setTimeout(() => success({ coords: { latitude: 31.5, longitude: 74.3, accuracy: 10 } }), 200);
      },
    } });
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`/q/${process.env.PUBLIC_QR_LOST}`);
  const form = page.locator("form[data-finder-message]");
  await form.getByRole("button", { name: "Use my current location" }).click();
  await form.getByRole("button", { name: "Cancel location request" }).click();
  await expect(form.locator('[name="latitude"]')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(form.locator('[name="latitude"]')).toHaveCount(0);
  await expect(form.getByRole("status")).toContainText("Location removed");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: "test-results/finder-message-mobile.png", fullPage: true });
});

test("Urdu finder form stays readable on a narrow screen", async ({ page, context }) => {
  await context.addCookies([{ name: "safereturn-language", value: "ur", domain: "127.0.0.1", path: "/" }]);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`/q/${process.env.PUBLIC_QR_LOST}`);
  const form = page.locator("form[data-finder-message]");
  await expect(form.locator('[name="message"]')).toBeVisible();
  await expect(form.getByRole("button", { name: "میرا موجودہ مقام استعمال کریں" })).toBeVisible();
  await expect(form.getByRole("checkbox", { name: /میں اپنی رابطے کی معلومات/ })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: "test-results/finder-message-ur-mobile.png", fullPage: true });
});

for (const [code, message] of [[1, "Location permission was denied"], [2, "Your current location could not be determined"], [3, "Getting your location took too long"], [0, "This browser cannot share your location"]] as const) {
  test(`location feedback stays optional and distinguishes browser result ${code}`, async ({ page }) => {
    await page.addInitScript((errorCode) => {
      Object.defineProperty(navigator, "geolocation", { value: errorCode ? {
        getCurrentPosition: (_success: unknown, failure: (error: unknown) => void) => failure({ code: errorCode }),
      } : undefined });
    }, code);
    await page.goto(`/q/${process.env.PUBLIC_QR_LOST}`);
    const form = page.locator("form[data-finder-message]");
    await expect(form.getByRole("status")).toBeEmpty();
    await form.getByRole("button", { name: "Use my current location" }).click();
    await expect(form.getByRole("status")).toContainText(message);
    await expect(form.locator('[name="location_consent"]')).toHaveCount(0);
    await expect(form.getByRole("button", { name: "Send secure message", exact: true })).toBeEnabled();
  });
}

test("location can be updated and removed without the Permissions API", async ({ page }) => {
  await page.addInitScript(() => {
    let requests = 0;
    Object.defineProperty(navigator, "permissions", { value: undefined });
    Object.defineProperty(navigator, "geolocation", { value: {
      getCurrentPosition: (success: (position: unknown) => void) => success({
        coords: { latitude: ++requests, longitude: 0, accuracy: 10 }, timestamp: Date.now(),
      }),
    } });
  });
  await page.goto(`/q/${process.env.PUBLIC_QR_LOST}`);
  const form = page.locator("form[data-finder-message]");
  await expect(form.locator('[name="latitude"]')).toHaveCount(0);
  await form.getByRole("button", { name: "Use my current location" }).click();
  await expect(form.locator('[name="latitude"]')).toHaveValue("1");
  await form.getByRole("button", { name: "Update location" }).click();
  await expect(form.locator('[name="latitude"]')).toHaveValue("2");
  await form.getByRole("button", { name: "Remove location" }).click();
  await expect(form.locator('[name="latitude"], [name="longitude"], [name="accuracy_m"], [name="captured_at"], [name="location_consent"]')).toHaveCount(0);
});

test("browser geolocation is allowed on the scan document and disabled elsewhere", async ({ page, context, request }) => {
  const qr = `/q/${process.env.PUBLIC_QR_LOST}`;
  const scan = await page.goto(qr);
  expect(scan?.headers()["permissions-policy"]).toContain("geolocation=(self)");
  expect((await request.get("/auth/forgot-password")).headers()["permissions-policy"]).toContain("geolocation=()");
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 0, longitude: 74.3, accuracy: 21 });
  const form = page.locator("form[data-finder-message]");
  await form.getByRole("button", { name: "Use my current location" }).click();
  await expect(form.getByRole("status")).toContainText("Approximate accuracy 21 m");
  await expect(form.locator('[name="latitude"]')).toHaveValue("0");
});
