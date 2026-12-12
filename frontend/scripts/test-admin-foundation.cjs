// Requires a production build. Uses the real Next server and loopback-only synthetic services.
const { chromium, expect } = require("@playwright/test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const { setTimeout: delay } = require("node:timers/promises");

const web = "http://127.0.0.1:3492";
const fixtureOrigin = "http://127.0.0.1:8115";
const stamp = "2026-01-01T00:00:00Z";
const recordId = "00000000-0000-4000-8000-000000000098";
const factorId = "00000000-0000-4000-8000-000000000099";
const allCapabilities = ["orders.read", "inventory.manage", "users.manage", "catalog.manage", "payments.review",
  "payments.instructions.manage", "fulfillment.manage", "printing.manage", "notifications.manage", "support.manage",
  "privacy.exports", "finance.mirror", "storage.metadata", "storage.holds", "audit.search", "template_qa.review"];
const accounts = [
  { kind: "owner", roles: ["owner"], capabilities: allCapabilities, mfa: true },
  { kind: "enrolled", roles: ["owner"], capabilities: allCapabilities, mfa: false },
  { kind: "finance", roles: ["finance"], capabilities: ["orders.read", "payments.review", "finance.mirror"], mfa: true },
  { kind: "customer", roles: [], capabilities: [], mfa: false },
];
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const tokens = new Map();
let logouts = 0;
let verifications = 0;
const serviceCalls = [];

function session(account, verified) {
  const token = [
    encode({ alg: "HS256", typ: "JWT" }),
    encode({ sub: account.user.id, role: "authenticated", aal: verified ? "aal2" : "aal1",
      exp: Math.floor(Date.now() / 1000) + 3600 }),
    "synthetic",
  ].join(".");
  tokens.set(token, { account, verified });
  return { user: account.user, access_token: token, refresh_token: "fixture-" + account.kind, expires_in: 3600, token_type: "bearer" };
}

for (const [index, account] of accounts.entries()) {
  account.user = {
    id: "00000000-0000-4000-8000-00000000000" + (index + 1), email: account.kind + "@example.invalid",
    aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {},
    created_at: stamp, email_confirmed_at: stamp,
    factors: account.roles.length ? [{ id: factorId, status: "verified", factor_type: "totp", created_at: stamp, updated_at: stamp }] : [],
  };
}

const fixture = http.createServer(async (request, response) => {
  const path = new URL(request.url, fixtureOrigin).pathname;
  const reply = (value, status = 200) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(status === 204 ? undefined : JSON.stringify(value));
  };
  if (path === "/api/v1/health/live") {
    serviceCalls.push(path);
    return reply({ status: "ok" });
  }
  if (path.startsWith("/api/v1/public/")) return reply(path.endsWith("/featured") ? { items: [] } : []);
  if (path === "/auth/v1/token" || path.endsWith("/verify")) {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    if (path === "/auth/v1/token") {
      const account = accounts.find(candidate => candidate.user.email === body.email);
      return account ? reply(session(account, account.mfa)) : reply({ error: "invalid_grant" }, 400);
    }
    const current = tokens.get(request.headers.authorization?.slice(7));
    if (!current || body.code !== "123456" || body.challenge_id !== factorId) return reply({ message: "Invalid code" }, 422);
    verifications++;
    return reply(session(current.account, true));
  }
  const token = request.headers.authorization?.slice(7);
  const current = tokens.get(token);
  if (!current) return reply({}, 401);
  const { account, verified } = current;
  if (path === "/auth/v1/user") return reply(account.user);
  if (path === "/auth/v1/logout") {
    logouts++;
    tokens.delete(token);
    return reply(null, 204);
  }
  if (path.endsWith("/challenge")) return reply({ id: factorId, expires_at: Math.floor(Date.now() / 1000) + 60 });
  if (path === "/api/v1/me/staff-security") {
    return account.roles.length
      ? reply({ roles: account.roles, mfa_verified: verified, capabilities: verified ? account.capabilities : [] })
      : reply({}, 403);
  }
  if (path === "/api/v1/me") {
    return reply({ user_id: account.user.id, display_name: null, preferred_locale: "en",
      email_verified: true, masked_contact: { phone: null }, version: "1" });
  }
  if (path.startsWith("/api/v1/me/")) return reply({ items: [], next_cursor: null });
  serviceCalls.push(path);
  if (path === "/api/v1/admin/order-metadata") {
    return reply({ as_of: stamp, items: [], next_cursor: null });
  }
  return reply({}, 404);
});

async function run() {
  let child, browser;
  try {
    await new Promise((resolve, reject) => fixture.once("error", reject).listen(8115, "127.0.0.1", resolve));
    child = spawn(process.execPath, ["--require", "./tests/qr-fixture-fetch.cjs", "node_modules/next/dist/bin/next",
      "start", "--hostname", "127.0.0.1", "--port", "3492"], {
      windowsHide: true, stdio: "inherit",
      env: { ...process.env, SAFERETURN_API_ORIGIN: fixtureOrigin, SAFERETURN_WEB_ORIGIN: web,
        SAFERETURN_SUPABASE_URL: "https://fixture.test", SAFERETURN_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
        NEXT_TELEMETRY_DISABLED: "1" },
    });
    for (let attempt = 0; ; attempt++) {
      try {
        if ((await fetch(web + "/login")).ok) break;
      } catch { /* Server is still starting. */ }
      if (attempt === 80 || child.exitCode !== null) throw Error("Production server did not start");
      await delay(250);
    }

    browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await context.route("**/*", route => route.request().url().startsWith(web + "/") ? route.continue() : route.abort());
    const page = await context.newPage();
    const browserErrors = [];
    page.on("pageerror", error => browserErrors.push(error.message));
    const go = path => page.goto(web + path);
    const heading = () => page.locator("#staff-content h1").first();
    const desktopNav = () => page.locator("#admin-desktop-navigation nav");
    const crumb = () => page.locator("header nav li[aria-current=page]");
    const screenshot = name => page.screenshot({ path: "test-results/admin-foundation-" + name + ".png" });

    async function login(kind, expected) {
      await context.clearCookies();
      await go("/login");
      await page.locator('input[name="email"]').fill(kind + "@example.invalid");
      await page.locator('input[name="password"]').fill("fixture-password");
      await page.getByRole("button", { name: "Log in", exact: true }).click();
      await expect(page).toHaveURL(expected);
    }

    await go("/admin/orders");
    await expect(page).toHaveURL(/\/login$/);
    await login("customer", /\/account$/);
    await go("/admin/products");
    await expect(page.getByRole("main").getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(page.locator("#admin-desktop-navigation")).toHaveCount(0);

    await login("enrolled", /\/admin\/security\/mfa\?returnTo=%2Fadmin/);
    await expect(page.locator("#admin-desktop-navigation")).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("heading", { name: "Staff security", exact: true })).toBeVisible();
    await page.locator('input[name="code"]').fill("123456");
    await page.getByRole("button", { name: "Verify authenticator" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(heading()).toHaveText("Your staff workspace");
    assert.equal(verifications, 1);
    console.log("PASS guest, non-staff and real app MFA flow against loopback auth");

    await go("/admin/orders/" + recordId);
    await expect(crumb()).toHaveText("Order details");
    await expect(desktopNav().locator('a[href="/admin/orders"]')).toHaveAttribute("aria-current", "location");
    await expect(desktopNav().locator('a[href="/admin"]')).not.toHaveAttribute("aria-current");
    await go("/admin/products/" + recordId + "?edit=true");
    await expect(crumb()).toHaveText("Edit product");
    await page.getByRole("button", { name: "اردو", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/products\/[^?]+\?edit=true$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(crumb()).toHaveText("مصنوعات میں ترمیم");
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await go("/admin/print-jobs/" + recordId);
    await expect(crumb()).toHaveText("Job details");

    await go("/admin");
    await desktopNav().locator('a[href="/admin"]').evaluate(element => { element.dataset.testMounted = "yes"; });
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.locator("#admin-desktop-navigation")).toHaveCSS("width", "70px");
    await desktopNav().getByRole("link", { name: "Orders", exact: true }).focus();
    await expect(page.locator('[class*="tooltip"]').filter({ hasText: "Orders" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/orders$/);
    await expect(desktopNav().locator('a[href="/admin"]')).toHaveAttribute("data-test-mounted", "yes");
    await page.reload();
    await expect(page.locator("#admin-desktop-navigation")).toHaveCSS("width", "70px");
    await screenshot("en-compact");
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(page.locator("#admin-desktop-navigation")).toHaveCSS("width", "240px");
    console.log("PASS breadcrumbs, locale return, keyboard tooltip, persistent shell and sidebar preference");

    const routes = ["/admin/orders", "/admin/payments", "/admin/products", "/admin/print-jobs", "/admin/templates",
      "/admin/template-qa", "/admin/users", "/admin/shipments", "/admin/finance/sheet-sync", "/admin/storage",
      "/admin/system", "/admin/payment-instructions"];
    for (const language of ["en", "ur"]) {
      await context.addCookies([{ name: "safereturn-language", value: language, url: web }]);
      await go("/admin");
      const rtl = language === "ur";
      await expect(page.locator("html")).toHaveAttribute("dir", rtl ? "rtl" : "ltr");
      await screenshot(language + "-desktop");
      for (const width of [1920, 1440, 1366, 1280, 1024, 768, 430, 390, 360]) {
        await page.setViewportSize({ width, height: 900 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector("#staff-content").scrollWidth <= document.querySelector("#staff-content").clientWidth),
        language + " shell overflow at " + width);
        if (width >= 900) {
          const box = await page.locator("#admin-desktop-navigation").boundingBox();
          assert.equal(box.x, rtl ? width - box.width : 0);
        } else {
          const menu = page.getByRole("button", { name: rtl ? "مینو" : "Menu", exact: true });
          await menu.click();
          const drawer = page.getByRole("dialog");
          await expect(drawer).toBeVisible();
          const box = await drawer.boundingBox();
          assert.equal(box.x, rtl ? width - box.width : 0);
          await expect(drawer.getByRole("button", { name: rtl ? "مینو بند کریں" : "Close menu" })).toBeFocused();
          await page.keyboard.press("Tab");
          assert(await drawer.evaluate(element => element.contains(document.activeElement)));
          if (width === 390) {
            await screenshot(language + "-drawer");
            const links = drawer.getByRole("link");
            await links.last().focus();
            await page.keyboard.press("Tab");
            await expect(links.first()).toBeFocused();
            await page.keyboard.press("Shift+Tab");
            await expect(links.last()).toBeFocused();
          }
          if (width === 430) await page.mouse.click(rtl ? 4 : width - 4, 100);
          else await page.keyboard.press("Escape");
          await expect(drawer).not.toBeVisible();
          await expect(menu).toBeFocused();
        }
      }
      await screenshot(language + "-mobile");
      for (const path of routes) {
        await go(path);
        await expect(heading()).toBeVisible();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), language + " document overflow at " + path);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    assert(serviceCalls.includes("/api/v1/health/live"));
    console.log("PASS all nine widths, LTR/RTL drawer dismissal/focus and 12 module routes in both languages");

    await context.addCookies([{ name: "safereturn-language", value: "en", url: web }]);
    await go("/admin/inventory?view=live");
    await expect(heading()).toHaveText("Operation unavailable");
    const upstreamBefore = serviceCalls.length;
    const unavailable = await context.request.get(web + "/admin/inventory/api?view=live");
    assert.equal(unavailable.status(), 503);
    assert.deepEqual(await unavailable.json(), { error: { code: "NOT_IMPLEMENTED" } });
    const summary = await context.request.get(web + "/admin/dashboard/api?kind=summary");
    assert.equal(summary.status(), 503);
    assert.deepEqual(await summary.json(), { error: { code: "SUMMARY_QUARANTINED" } });
    const trends = await context.request.get(web + "/admin/dashboard/api?kind=trends");
    assert.equal(trends.status(), 503);
    assert.deepEqual(await trends.json(), { error: { code: "LIVE_INTEGRATION_NOT_ADMITTED" } });
    assert.equal(serviceCalls.length, upstreamBefore);
    await login("finance", /\/admin$/);
    await expect(desktopNav().locator('a[href="/admin/payments"]')).toBeVisible();
    await expect(desktopNav().locator('a[href="/admin/products"]')).toHaveCount(0);
    await go("/admin/products");
    await expect(heading()).toHaveText("Access denied");
    const direct = await context.request.get(web + "/admin/products", { headers: { RSC: "1" } });
    assert((await direct.text()).includes("Access denied"));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    assert.equal(logouts, 1);
    await go("/admin");
    await expect(page).toHaveURL(/\/login$/);
    assert.deepEqual(browserErrors, []);
    console.log("PASS direct route/RSC denial, quarantine, mobile logout and no uncaught browser errors");
  } finally {
    await browser?.close();
    child?.kill();
    fixture.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
