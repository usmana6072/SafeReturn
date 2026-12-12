import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { type ReactNode } from "react";
import { getLanguage } from "../lib/i18n";
import { staffMfaSession, StaffAccessError } from "../lib/auth/staff";
import { type Capability, type StaffSecurityState } from "../lib/auth/staff-contract";
import { adminMessages } from "../lib/admin-messages";
import { AdminRoleProvider } from "./admin-shell";
import { AdminEmptyState } from "./admin-ui";

export function AdminNotice({ ur, denied = false }: { ur: boolean; denied?: boolean }) {
  const t = adminMessages[ur ? "ur" : "en"];
  return <AdminEmptyState ur={ur} heading="h1" kind={denied ? "denied" : "unavailable"} action={<>
    <Link href="/admin" prefetch={false} className="underline">{t.overview}</Link>
    <Link href="/account" className="underline">{t.account}</Link>
  </>}/>;
}

export async function AdminPage({ path, capability, children }: {
  path: string;
  capability?: Capability;
  children: ReactNode | ((security: StaffSecurityState, ur: boolean, userId: string) => ReactNode);
}) {
  const ur = await getLanguage() === "ur";
  let session;
  try {
    session = await staffMfaSession(path, capability);
  } catch (error) {
    unstable_rethrow(error);
    return <AdminNotice ur={ur} denied={error instanceof StaffAccessError && error.status === 403}/>;
  }
  return <AdminRoleProvider security={session.security}>
    {typeof children === "function" ? children(session.security, ur, session.user.id) : children}
  </AdminRoleProvider>;
}
