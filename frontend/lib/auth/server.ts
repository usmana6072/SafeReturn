import "server-only";
import { cache } from "react";
import { createAuthClient } from "./client";
import { cookies } from "next/headers";
import { authConfig } from "./config";
import { recoveryAllowed, recoveryCookie, recoveryScope, recoverySeconds } from "./recovery";
import { validateOrigin } from "../api/transport";

export async function authClient(recovery = false) {
  const config = authConfig();
  const jar = await cookies();
  return createAuthClient(config, {
      getAll: () => jar.getAll(),
      setAll: (items) => {
        // Proxy owns refresh on Server Component reads; actions/routes can write.
        try {
          items.forEach(({ name, value, options }) => jar.set(name, value, recovery && options.maxAge !== 0
            ? { ...options, maxAge: recoverySeconds } : options));
        }
        catch { /* Server Component cookie writes are handled by the proxy. */ }
      },
  }, fetch, recovery ? recoveryScope : undefined);
}

export type Account = { user_id: string; display_name: string | null;
  preferred_locale: "en" | "ur"; email_verified: boolean;
  masked_contact: { phone: string | null }; version: string };

export async function accountRequest(token: string, edit?: {
  display_name?: string; preferred_locale: string; version: string;
}): Promise<Account> {
  const origin = validateOrigin(process.env.SAFERETURN_API_ORIGIN ?? "");
  const response = await fetch(`${origin}/api/v1/me`, {
    method: edit ? "PATCH" : "GET", cache: "no-store", redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json",
      ...(edit ? { "Content-Type": "application/json", "If-Match": `"${edit.version}"` } : {}) },
    body: edit ? JSON.stringify({ display_name: edit.display_name,
      preferred_locale: edit.preferred_locale }) : undefined,
  });
  if (!response.ok) throw new Error(response.status === 412 ? "stale" : "unavailable");
  const data = await response.json();
  if (!data || typeof data.user_id !== "string" || typeof data.version !== "string"
    || !["en", "ur"].includes(data.preferred_locale)
    || typeof data.email_verified !== "boolean"
    || (data.display_name !== null && typeof data.display_name !== "string")) {
    throw new Error("unavailable");
  }
  return data;
}

export const verifiedSession = cache(async () => {
  const client = await authClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  // getSession is only token transport AFTER provider verification; API verifies again.
  const { data: { session } } = await client.auth.getSession();
  if (!session) return null;
  return { client, user: data.user, token: session.access_token };
});

export async function verifiedRecoverySession() {
  const ticket = (await cookies()).get(recoveryCookie)?.value;
  if (!ticket) return null;
  const client = await authClient(true);
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  const { data: { session } } = await client.auth.getSession();
  return session && recoveryAllowed(ticket, session.access_token) ? client : null;
}

export async function clearRecoveryCookies() {
  const jar = await cookies();
  for (const { name } of jar.getAll()) {
    if (name === recoveryCookie || name === recoveryScope.name || name.startsWith(recoveryScope.name + ".")) {
      jar.set(name, "", { path: recoveryScope.path, maxAge: 0, httpOnly: true, sameSite: "lax",
        secure: process.env.NODE_ENV === "production" });
    }
  }
}
