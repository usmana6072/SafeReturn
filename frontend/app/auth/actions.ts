"use server";

import { createHash } from "node:crypto";
import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authClient, verifiedSession, accountRequest, verifiedRecoverySession, clearRecoveryCookies } from "../../lib/auth/server";
import { authConfig } from "../../lib/auth/config";
import { createAuthClient } from "../../lib/auth/client";
import { recoveryCookie, recoveryScope, recoverySeconds, recoveryTicket } from "../../lib/auth/recovery";
import { readTicket, ScanTicket, ActivationTicket } from "../../lib/scan-ticket";
import { safeReturnPath } from "../../lib/safe-return";

export type FormState = { status: "idle" | "error" | "confirmation" | "saved";
  reason?: "invalid" | "mismatch" | "denied" | "unavailable" | "limited" | "email_limited" | "stale" };
const attempts = new Map<string, { count: number; until: number }>();

async function sameOrigin() {
  const origin = (await headers()).get("origin");
  const configOrigin = authConfig().origin;
  let matches = origin === configOrigin;
  if (!matches && process.env.NODE_ENV === "development" && origin) {
    try {
      const oUrl = new URL(origin);
      const cUrl = new URL(configOrigin);
      const loopbacks = ["localhost", "127.0.0.1", "[::1]"];
      if (loopbacks.includes(oUrl.hostname) && loopbacks.includes(cUrl.hostname) && oUrl.port === cUrl.port) {
        matches = true;
      }
    } catch { /* Ignore URL parse errors */ }
  }
  if (!matches && process.env.NODE_ENV === "development") {
    console.info("Auth local request rejected: origin mismatch", { origin, configOrigin });
  }
  return matches;
}

function limited(email: string) {
  const now = Date.now();
  for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
  const key = createHash("sha256").update(email.toLowerCase()).digest("hex");
  const value = attempts.get(key) ?? { count: 0, until: now + 60000 };
  value.count += 1;
  if (attempts.size >= 1000 || value.count > 5) return true;
  attempts.set(key, value);
  return false;
}

export async function submitIdentity(mode: "login" | "signup", _previous: FormState,
  form: FormData): Promise<FormState> {
  let signedIn = false;
  const safeReturn = safeReturnPath(form.get("returnTo"));
  try {
    if (!(await sameOrigin())) return { status: "error", reason: "denied" };
    const email = String(form.get("email") ?? "").trim();
    const submittedPassword = form.get("password");
    const password = typeof submittedPassword === "string" ? submittedPassword : "";
    if (mode === "signup") {
      const matches = form.get("confirm_password") === password;
      form.delete("confirm_password");
      if (!matches) return { status: "error", reason: "mismatch" };
    }
    const name = String(form.get("display_name") ?? "").trim();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || password.length < (mode === "signup" ? 12 : 1) || password.length > 128
      || (mode === "signup" && (!name || name.length > 120 || /[\x00-\x1f\x7f]/.test(name)))) {
      return { status: "error", reason: "invalid" };
    }
    if (limited(email)) return { status: "error", reason: "limited" };
    const client = await authClient();
    const result = mode === "signup"
      ? await client.auth.signUp({ email, password,
        options: { data: { display_name: name },
          emailRedirectTo: `${authConfig().origin}/auth/callback` } })
      : await client.auth.signInWithPassword({ email, password });
    if (result.error) {
      if (process.env.NODE_ENV === "development") {
        console.info(`[Auth Sign-In Error] code=${result.error.code}, status=${result.error.status}, message=${result.error.message}`);
      }
      return { status: "error", reason: result.error.code === "over_email_send_rate_limit"
        ? "email_limited" : result.error.status === 429 ? "limited"
          : (result.error.status ?? 400) >= 500 ? "unavailable" : "denied" };
    }
    signedIn = !!result.data.session;
    if (!signedIn) return { status: "confirmation" };
  } catch { return { status: "error", reason: "unavailable" }; }
  if (signedIn) {
    const jar = await cookies();
    const scan = readTicket<ScanTicket>(jar.get("sr-scan")?.value, "scan");
    const activation = readTicket<ActivationTicket>(jar.get("sr-activation")?.value, "activation");
    // The destination is parked in a cookie only when it still has to survive a detour (activation, or the /auth/continue hop).
    // When we redirect straight to it the cookie is not needed, and leaving it behind used to break the next sign-in: /auth/continue
    // found the stale value and tried to delete it during a page render, which Next.js forbids (found by the authenticated journeys, CP.03.06).
    if (safeReturn && (scan || activation)) {
      jar.set("sr-return-to", safeReturn, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 3600,
      });
    } else jar.delete("sr-return-to");
    redirect(scan || activation ? "/activate" : safeReturn || "/auth/continue");
  }
  return { status: "error", reason: "unavailable" };
}

export async function logout() {
  try {
    if (!(await sameOrigin())) return;
    const client = await authClient();
    // Global scope invalidates provider refresh sessions; API session guard denies deleted sessions.
    const { error } = await client.auth.signOut({ scope: "global" });
    if (error) redirect("/account?logout=failed");
  } catch { redirect("/account?logout=failed"); }
  redirect("/login");
}

export async function saveAccount(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    if (!(await sameOrigin())) return { status: "error", reason: "denied" };
    const session = await verifiedSession();
    if (!session) return { status: "error", reason: "denied" };
    const name = String(form.get("display_name") ?? "").trim();
    const locale = String(form.get("preferred_locale") ?? "");
    const version = String(form.get("version") ?? "");
    if (!name || name.length > 120 || !["en", "ur"].includes(locale)
      || !/^(0|[0-9]{1,12}\.[0-9]{1,6})$/.test(version)) {
      return { status: "error", reason: "invalid" };
    }
    await accountRequest(session.token, { display_name: name, preferred_locale: locale, version });
    (await cookies()).set("safereturn-language", locale, {
      sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 31536000,
    });
    // Reload to obtain the new version, preventing accidental stale resubmission.
  } catch (error) {
    return { status: "error", reason: error instanceof Error && error.message === "stale"
      ? "stale" : "unavailable" };
  }
  redirect("/account?saved=1");
}

// The existing profile endpoint supports locale-only edits. Keep a language
// change from silently replacing a missing or concurrently edited display name.
export async function saveAccountLanguage(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    if (!(await sameOrigin())) return { status: "error", reason: "denied" };
    const session = await verifiedSession();
    if (!session) return { status: "error", reason: "denied" };
    const locale = String(form.get("preferred_locale") ?? "");
    const version = String(form.get("version") ?? "");
    if (!["en", "ur"].includes(locale) || !/^(0|[0-9]{1,12}\.[0-9]{1,6})$/.test(version)) return { status: "error", reason: "invalid" };
    await accountRequest(session.token, { preferred_locale: locale, version });
    (await cookies()).set("safereturn-language", locale, {
      sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 31536000,
    });
  } catch (error) {
    return { status: "error", reason: error instanceof Error && error.message === "stale" ? "stale" : "unavailable" };
  }
  redirect("/account?saved=1");
}

export async function requestEmail(mode: "resend" | "recovery", _previous: FormState,
  form: FormData): Promise<FormState> {
  try {
    if (!(await sameOrigin())) return { status: "error", reason: "denied" };
    const email = String(form.get("email") ?? "").trim();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: "error", reason: "invalid" };
    if (limited(email)) return { status: "error", reason: "limited" };
    const config = authConfig();
    // Token-hash recovery needs no verifier cookie from the requesting browser.
    const client = mode === "recovery"
      ? createAuthClient(config, { getAll: () => [], setAll: () => {} })
      : await authClient();
    const callback = `${config.origin}${mode === "recovery" ? "/auth/recovery" : "/auth/callback"}`;
    const result = mode === "recovery"
      ? await client.auth.resetPasswordForEmail(email, { redirectTo: callback })
      : await client.auth.resend({ type: "signup", email, options: { emailRedirectTo: callback } });
    if (result.error?.status === 429) return { status: "error", reason: "limited" };
    if (result.error && (result.error.status ?? 500) >= 500) return { status: "error", reason: "unavailable" };
    return { status: "confirmation" };
  } catch { return { status: "error", reason: "unavailable" }; }
}

export async function confirmRecovery(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    if (!(await sameOrigin())) return { status: "error", reason: "denied" };
    const token = form.get("token_hash");
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
      return { status: "error", reason: "invalid" };
    }
    // Check signing configuration before consuming a single-use token.
    recoveryTicket("");
    const client = await authClient(true);
    const { data, error } = await client.auth.verifyOtp({ type: "recovery", token_hash: token });
    if (error || !data.session) {
      return { status: "error", reason: error?.status === 429 ? "limited"
        : error?.code === "otp_expired" || error?.status === 400 || error?.status === 403 || error?.status === 422
          ? "invalid" : "unavailable" };
    }
    (await cookies()).set(recoveryCookie, recoveryTicket(data.session.access_token), {
      path: recoveryScope.path, maxAge: recoverySeconds, httpOnly: true, sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  } catch { return { status: "error", reason: "unavailable" }; }
  redirect(recoveryScope.path);
}

export async function resetPassword(_previous: FormState, form: FormData): Promise<FormState> {
  let client;
  try {
    if (!(await sameOrigin())) return { status: "error", reason: "denied" };
    client = await verifiedRecoverySession();
    if (!client) return { status: "error", reason: "denied" };
    const password = form.get("password");
    if (typeof password !== "string" || password.length < 12 || password.length > 128) {
      return { status: "error", reason: "invalid" };
    }
    if (password !== form.get("confirm_password")) return { status: "error", reason: "mismatch" };
    const result = await client.auth.updateUser({ password });
    if (result.error) return { status: "error", reason: result.error.code === "weak_password" ? "invalid" : "denied" };
  } catch { return { status: "error", reason: "unavailable" }; }

  let revoked = false;
  try {
    const { error } = await client.auth.signOut({ scope: "global" });
    revoked = !error;
  } catch { /* The password update has already succeeded. */ }
  await clearRecoveryCookies();
  redirect(revoked ? "/auth/sign-in?reset=done" : "/auth/sign-in?reset=done&sessions=unconfirmed");
}
