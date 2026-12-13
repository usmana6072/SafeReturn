import { createServer, type Server } from "node:http";
import { test, expect } from "@playwright/test";

// Run with the local qr-fixture-fetch preload. No live users or provider calls.
test.describe.configure({ mode: "serial" });
test.skip(process.env.SAFERETURN_SYNTHETIC_RECOVERY !== "1", "Requires the isolated Auth fixture");
test.use({ ignoreHTTPSErrors: true });

const token = "fixture-recovery-hash-123456789012345678901234567890";
const user = { id: "b5b27e2d-87f5-408b-b084-1d8f914f9519", email: "recovery@example.invalid",
  aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-12-13T00:00:00Z" };
const access = "fixture-access-token";
let server: Server;
let redirectTo = "";
let verifyCalls = 0;
let updates = 0;
let revoked = false;
let password = "original-synthetic-password";
const session = () => ({ access_token: access, refresh_token: "fixture-refresh", token_type: "bearer",
  expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });

test.beforeAll(async () => {
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1:8115");
    const reply = (status: number, value: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01" });
      response.end(JSON.stringify(value));
    };
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
    if (url.pathname === "/auth/v1/recover") {
      redirectTo = url.searchParams.get("redirect_to") ?? "";
      return reply(200, {});
    }
    if (url.pathname === "/auth/v1/verify") {
      verifyCalls++;
      if (body.type === "recovery" && body.token_hash === token && verifyCalls === 1) return reply(200, session());
      return reply(403, { code: "otp_expired", msg: "Fixture token invalid or used" });
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      return body.password === password
        ? reply(200, session())
        : reply(400, { code: "invalid_credentials", msg: "Wrong fixture password" });
    }
    if (request.headers.authorization === "Bearer " + access) {
      if (url.pathname === "/auth/v1/user" && request.method === "GET") return reply(200, user);
      if (url.pathname === "/auth/v1/user" && request.method === "PUT") {
        updates++;
        password = body.password;
        return reply(200, user);
      }
      if (url.pathname === "/auth/v1/logout" && url.searchParams.get("scope") === "global") {
        revoked = true;
        return reply(204, {});
      }
    }
    reply(401, { code: "session_not_found", msg: "No fixture session" });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(8115, "127.0.0.1", resolve));
});

test.afterAll(async () => {
  if (server?.listening) await new Promise<void>(resolve => server.close(() => resolve()));
});

test("recovery works in a fresh browser context and never grants a regular app session", async ({ page, browser, request, baseURL }) => {
  await page.goto("/auth/forgot-password");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("a password reset link will be emailed");
  expect(redirectTo).toBe(baseURL + "/auth/recovery");
  expect((await page.context().cookies()).some(cookie => cookie.name.includes("code-verifier"))).toBe(false);

  const preview = await request.get(redirectTo);
  expect(preview.headers()["cache-control"]).toContain("no-store");
  expect(preview.headers()["referrer-policy"]).toBe("no-referrer");
  expect(verifyCalls).toBe(0);
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true });
  try {
    const recovery = await context.newPage();
    await recovery.goto(redirectTo + "#token_hash=" + token);
    const proceed = recovery.getByRole("button", { name: "Continue to reset password" });
    await expect(proceed).toBeEnabled();
    expect(new URL(recovery.url()).hash).toBe("");
    expect(verifyCalls).toBe(0);
    const verification = recovery.waitForResponse(response =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/auth/recovery");
    await proceed.click();
    await expect(recovery).toHaveURL(/\/auth\/reset-password$/);
    expect(verifyCalls).toBe(1);
    const cookieHeaders = (await (await verification).headersArray())
      .filter(header => header.name.toLowerCase() === "set-cookie")
      .map(header => header.value)
      .join("\n");
    for (const name of ["sr-recovery-session", "sr-recovery-ticket"]) {
      expect(cookieHeaders).toMatch(new RegExp(`${name}=[^;]+;[^\n]*SameSite=lax`, "i"));
    }
    const cookies = await context.cookies();
    expect(cookies.filter(cookie => cookie.name.startsWith("sr-recovery"))).toHaveLength(2);
    for (const cookie of cookies.filter(cookie => cookie.name.startsWith("sr-recovery"))) {
      expect(cookie.httpOnly && cookie.secure).toBe(true);
      expect(cookie.path).toBe("/auth/reset-password");
    }
    expect(cookies.some(cookie => cookie.name.startsWith("sb-"))).toBe(false);
    const portal = await context.newPage();
    await portal.goto("/inbox");
    await expect(portal).toHaveURL(/\/login(?:\?|$)/);

    const newPassword = recovery.getByLabel("New password", { exact: true });
    const confirmation = recovery.getByLabel("Confirm new password", { exact: true });
    await recovery.getByRole("button", { name: "Show confirmation password" }).click();
    await expect(confirmation).toHaveAttribute("type", "text");
    await expect(newPassword).toHaveAttribute("type", "password");
    await newPassword.fill("different-synthetic-password");
    await confirmation.fill("mismatched-synthetic-password");
    const save = recovery.getByRole("button", { name: "Save new password" });
    await expect(save).toBeDisabled();
    expect(updates).toBe(0);
    await confirmation.fill("different-synthetic-password");
    const update = recovery.waitForRequest(request =>
      request.method() === "POST" && new URL(request.url()).pathname === "/auth/reset-password");
    await save.click();
    const updateHeaders = await (await update).allHeaders();
    expect(updateHeaders.origin).toBe(baseURL);
    for (const name of ["sr-recovery-session", "sr-recovery-ticket"]) {
      expect((updateHeaders.cookie ?? "").split("; ").some(cookie => cookie.startsWith(name + "="))).toBe(true);
    }
    await expect(recovery.getByRole("status")).toContainText("Password updated");
    expect(updates).toBe(1);
    expect(revoked).toBe(true);
    expect((await context.cookies()).filter(cookie => cookie.name.startsWith("sr-recovery"))).toHaveLength(0);

    await recovery.goto(redirectTo + "#token_hash=" + token);
    await proceed.click();
    await expect(recovery.getByText("This recovery link is invalid, expired, or already used.")).toBeVisible();
    expect(verifyCalls).toBe(2);
    expect(updates).toBe(1);

    await recovery.goto("/login");
    await recovery.getByLabel("Email address").fill(user.email);
    await recovery.locator('input[name="password"]').fill("original-synthetic-password");
    await recovery.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(recovery.getByRole("status")).toContainText("Unable to sign in");
    await recovery.getByLabel("Email address").fill(user.email);
    await recovery.locator('input[name="password"]').fill("different-synthetic-password");
    await recovery.getByRole("button", { name: "Log in", exact: true }).click();
    await expect.poll(async () => (await context.cookies()).some(cookie => cookie.name.startsWith("sb-"))).toBe(true);
    await recovery.goto("/auth/reset-password");
    await expect(recovery.getByLabel("New password", { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("an expired token and direct reset navigation yield no recovery authorization", async ({ page }) => {
  await page.goto("/auth/recovery#token_hash=expired-fixture-token-00000000000000000");
  await page.getByRole("button", { name: "Continue to reset password" }).click();
  await expect(page.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/auth/forgot-password");
  await page.goto("/auth/reset-password");
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
  expect(updates).toBe(1);
});
