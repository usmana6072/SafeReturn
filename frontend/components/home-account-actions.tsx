import { verifiedSession } from "../lib/auth/server";

type Labels = { login: string; signup: string; portal: string };

/** Signed-out actions; also the streaming fallback while the session is checked. */
export function HomeGuestActions({ labels, menu = false }: { labels: Labels; menu?: boolean }) {
  return (
    <>
      <a className={menu ? "home-menu-login" : "home-auth-link"} href="/login">{labels.login}</a>
      <a className={menu ? "home-menu-signup" : "home-signup-link"} href="/signup">{labels.signup}</a>
    </>
  );
}

/**
 * Reads the existing verified session (read-only; auth logic unchanged) so a signed-in visitor
 * sees a link to their portal instead of Log in / Sign up, matching the storefront header.
 */
export async function HomeAccountActions({ labels, menu = false }: { labels: Labels; menu?: boolean }) {
  let signedIn = false;
  try {
    signedIn = Boolean(await verifiedSession());
  } catch {
    signedIn = false;
  }
  if (!signedIn) return <HomeGuestActions labels={labels} menu={menu} />;
  return (
    <a className={menu ? "home-menu-signup" : "home-signup-link"} href="/dashboard">
      {labels.portal}
    </a>
  );
}
