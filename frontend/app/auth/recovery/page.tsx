import { getLanguage } from "../../../lib/i18n";
import { AuthShell } from "../shell";
import { RecoveryConfirmation } from "./confirmation";

export const metadata = {
  title: "Recover your password | SafeReturn",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function RecoveryPage() {
  const ur = await getLanguage() === "ur";
  return <AuthShell ur={ur}>
    <header className="auth-heading">
      <h1>{ur ? "پاس ورڈ ری سیٹ کریں" : "Reset your password"}</h1>
      <p>{ur ? "نیا پاس ورڈ مقرر کرنے کے لیے جاری رکھیں۔" : "Continue to set a new password for your account."}</p>
    </header>
    <RecoveryConfirmation ur={ur} />
  </AuthShell>;
}
