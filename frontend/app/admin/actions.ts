"use server";
import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authConfig } from "../../lib/auth/config";
import { staffSecurity } from "../../lib/auth/staff";
export async function adminLanguage(form: FormData) {
  if ((await headers()).get("origin") !== authConfig().origin) return;
  const language = form.get("language");
  if (language !== "en" && language !== "ur") return;
  await staffSecurity();
  (await cookies()).set("safereturn-language", language, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 31536000 });
  const returnTo = form.get("returnTo");
  const base = authConfig().origin;
  let destination = "/admin";
  if (typeof returnTo === "string" && /^\/admin(?:[/?#]|$)/.test(returnTo)) {
    const url = new URL(returnTo, base);
    if (url.origin === base && (url.pathname === "/admin" || url.pathname.startsWith("/admin/")))
      destination = url.pathname + url.search + url.hash;
  }
  redirect(destination);
}
