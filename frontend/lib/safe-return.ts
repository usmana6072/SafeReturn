/**
 * Validates a post-authentication return destination (CP.01.03, CP.01.14 scenario I).
 *
 * Only same-origin relative paths are accepted. The previous check
 * (`startsWith("/") && !startsWith("//")`) let `/\evil.example` through, which browsers
 * normalise to the protocol-relative `//evil.example` (an open redirect). Backslashes,
 * control characters and anything that resolves to another origin are rejected here.
 */
const ORIGIN = "https://safereturn.invalid";

export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path || path.length > 512) return null;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(path)) return null;
  try {
    const url = new URL(path, ORIGIN);
    if (url.origin !== ORIGIN) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/**
 * Login URL that returns the customer to `path` afterwards. The path is validated like any other
 * return destination; anything unsafe degrades to a plain /login (never to an attacker-chosen page).
 */
export function loginRedirect(path: unknown): string {
  const safe = safeReturnPath(path);
  return safe ? `/login?returnTo=${encodeURIComponent(safe)}` : "/login";
}
