import Link from "next/link";
import { verifiedRecoverySession } from "../../../lib/auth/server";
import { getLanguage } from "../../../lib/i18n";
import { AuthShell } from "../shell";
import { EmailForm } from "../email-form";
import { AuthNotice } from "../notice";
export const metadata = { title: "New password | SafeReturn", robots: { index: false, follow: false } };
export default async function ResetPassword() {
  const ur = await getLanguage() === "ur";
  let allowed = false;
  try {
    allowed = !!(await verifiedRecoverySession());
  } catch { /* Fail closed. */ }
  return <AuthShell ur={ur}>
    <header className="auth-heading"><h1>{ur ? "نیا پاس ورڈ" : "Set a new password"}</h1></header>
    {allowed ? <EmailForm mode="reset" ur={ur} /> : <>
      <AuthNotice tone="error">{ur ? "یہ ری سیٹ لنک درست نہیں، ختم ہو گیا ہے یا پہلے استعمال ہو چکا ہے۔" : "This recovery link is invalid, expired, or already used."}</AuthNotice>
      <Link className="ui-btn ui-btn--primary ui-btn--lg ui-btn--block" href="/auth/forgot-password">{ur ? "نیا لنک حاصل کریں" : "Request a new link"}</Link></>}
  </AuthShell>;
}
