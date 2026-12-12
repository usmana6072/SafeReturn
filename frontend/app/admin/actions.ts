"use server";
import { headers, cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authConfig } from "../../lib/auth/config";
import { staffSecurity } from "../../lib/auth/staff";

function adminReturn(value: unknown) {
  if (typeof value !== "string" || value.length > 512 || /[\\\x00-\x1f\x7f]/u.test(value)) return "/admin";
  const origin = "https://safereturn.invalid";
  if (!value.startsWith("/") || value.startsWith("//")) return "/admin";
  const url = new URL(value, origin);
  if (url.origin !== origin || (url.pathname !== "/admin" && !url.pathname.startsWith("/admin/"))) return "/admin";
  return url.pathname + url.search + url.hash;
}

export async function adminLanguage(form: FormData) {
  if ((await headers()).get("origin") !== authConfig().origin) return;
  const language = form.get("language");
  if (language !== "en" && language !== "ur") return;
  await staffSecurity();
  (await cookies()).set("safereturn-language", language, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 31536000 });
  redirect(adminReturn(form.get("returnTo")));
}
