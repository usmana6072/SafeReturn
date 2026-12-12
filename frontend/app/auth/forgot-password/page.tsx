import Link from "next/link";
import { getLanguage } from "../../../lib/i18n";
import { AuthShell } from "../shell";
import { EmailForm } from "../email-form";
export const metadata = { title: "Reset password | SafeReturn", robots: { index: false, follow: false } };
export default async function ForgotPassword() {
  const ur = await getLanguage() === "ur";
  return <AuthShell ur={ur}>
    <header className="auth-heading"><h1>{ur ? "پاس ورڈ ری سیٹ کریں" : "Reset your password"}</h1>
      <p>{ur ? "اپنی ای میل درج کریں، ہم ری سیٹ لنک بھیجیں گے۔" : "Enter your email and we’ll send you a reset link."}</p></header>
    <EmailForm mode="recovery" ur={ur} />
    <p className="auth-switch"><Link className="auth-inline-link" href="/auth/sign-in">{ur ? "لاگ اِن پر واپس" : "Back to login"}</Link></p></AuthShell>;
}
