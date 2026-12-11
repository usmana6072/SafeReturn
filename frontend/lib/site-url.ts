// Canonical public origin. Set NEXT_PUBLIC_SITE_URL (or SAFERETURN_WEB_ORIGIN) in production.
// The fallback is the host next.config.js already redirects every other host to, so sitemap,
// robots and canonical URLs agree with the real canonical domain.
export function siteBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.SAFERETURN_WEB_ORIGIN;
  if (envUrl && !envUrl.includes("localhost")) return envUrl.replace(/\/$/, "");
  return "https://www.safereturnqr.me";
}
