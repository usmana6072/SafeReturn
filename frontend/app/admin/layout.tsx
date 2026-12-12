import type { ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { AdminShell } from "../../components/admin-shell";
import { AdminLanguageProvider } from "../../components/admin-language";
import styles from "../../components/admin-workspace.module.css";
import { staffSecurity } from "../../lib/auth/staff";
import { getLanguage } from "../../lib/i18n";

export const dynamic = "force-dynamic";
export const metadata = { title: "Staff | SafeReturn", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Layout({ children }: { children: ReactNode }) {
  const ur = await getLanguage() === "ur";
  // This bootstrap only supplies presentation. Pages and relays still verify the current session independently.
  let security;
  try {
    ({ security } = await staffSecurity());
  } catch (error) {
    unstable_rethrow(error);
  }

  if (security?.mfa_verified) return <AdminShell security={security} ur={ur}>{children}</AdminShell>;

  // Existing MFA and inert routes remain reachable without the AAL2 shell.
  return <main className={`${styles.theme} ${styles.standalone}`} lang={ur ? "ur" : "en"} dir={ur ? "rtl" : "ltr"}>
    <AdminLanguageProvider ur={ur}>{children}</AdminLanguageProvider>
  </main>;
}
