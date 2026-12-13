import { getLanguage } from "../../lib/i18n";
import { safeReturnPath } from "../../lib/safe-return";
import { AuthShell } from "../auth/shell";
import { IdentityForm } from "../auth/form";
import { AuthNotice } from "../auth/notice";
import { CheckoutReturnNote } from "../auth/checkout-note";

export const metadata = { title: "Log in | SafeReturn", robots: { index: false, follow: false } };
export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ur = await getLanguage() === "ur";
  const params = await searchParams;
  // Only a validated same-origin path is echoed into the form and the signup link.
  const returnTo = safeReturnPath(params.returnTo) ?? undefined;
  return <AuthShell ur={ur}>
    <header className="auth-heading">
      <h1>{ur ? "SafeReturn میں لاگ اِن" : "Log in to SafeReturn"}</h1>
      <p>{ur ? "خوش آمدید۔ اپنے QR پروفائلز ایک جگہ سنبھالیں۔" : "Welcome back. Manage your QR profiles in one place."}</p>
    </header>
    <CheckoutReturnNote returnTo={returnTo} ur={ur} />
    {params.confirmation === "failed" && <AuthNotice tone="error">{ur ? "تصدیقی لنک مکمل نہیں ہو سکا۔ دوبارہ لاگ اِن کریں۔" : "That confirmation link could not be completed. Try logging in after confirming your email."}</AuthNotice>}
    {params.reset === "done" && <AuthNotice tone="success">{ur ? "پاس ورڈ بدل گیا۔ دوبارہ لاگ اِن کریں۔" : "Password updated. Log in again."}</AuthNotice>}
    {params.reset === "done" && params.sessions === "unconfirmed" && <AuthNotice tone="error">{ur
      ? "پرانے سیشن ختم ہونے کی تصدیق نہیں ہو سکی۔ لاگ اِن کے بعد تمام سیشنز سے سائن آؤٹ کریں۔"
      : "We could not confirm that previous sessions were signed out. After signing in, use Sign out to end your sessions."}</AuthNotice>}
    <IdentityForm mode="login" ur={ur} returnTo={returnTo} /></AuthShell>;
}
