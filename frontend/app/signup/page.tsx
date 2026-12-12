import { getLanguage } from "../../lib/i18n";
import { safeReturnPath } from "../../lib/safe-return";
import { AuthShell } from "../auth/shell";
import { IdentityForm } from "../auth/form";
import { CheckoutReturnNote } from "../auth/checkout-note";

export const metadata = { title: "Create account | SafeReturn", robots: { index: false, follow: false } };
export default async function Signup({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ur = await getLanguage() === "ur";
  const params = await searchParams;
  const returnTo = safeReturnPath(params.returnTo) ?? undefined;
  return <AuthShell ur={ur}>
    <header className="auth-heading">
      <h1>{ur ? "اپنا اکاؤنٹ بنائیں" : "Create your account"}</h1>
      <p>{ur ? "اپنے ذاتی QR اکاؤنٹ سے آغاز کریں۔" : "Get started with your personal QR account."}</p>
    </header>
    <CheckoutReturnNote returnTo={returnTo} ur={ur} />
    <IdentityForm mode="signup" ur={ur} returnTo={returnTo} /></AuthShell>;
}
