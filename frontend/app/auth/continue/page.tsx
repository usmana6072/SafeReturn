import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifiedSession } from "../../../lib/auth/server";
import { staffState, StaffAccessError } from "../../../lib/auth/staff";
import { staffLanding } from "../../../lib/auth/staff-contract";
import { readTicket, type ScanTicket, type ActivationTicket } from "../../../lib/scan-ticket";
import { safeReturnPath } from "../../../lib/safe-return";
import { getLanguage } from "../../../lib/i18n";
import { AuthShell } from "../shell";
import { AuthNotice } from "../notice";
export const dynamic = "force-dynamic";
export default async function Continue() {
  let target: string;
  try {
    const session = await verifiedSession();
    if (!session) throw new StaffAccessError(401);
    const jar = await cookies();
    const activation = readTicket<ScanTicket>(jar.get("sr-scan")?.value, "scan") || readTicket<ActivationTicket>(jar.get("sr-activation")?.value, "activation");
    // Genuine activation intent keeps priority over the staff landing.
    if (activation) target = "/activate";
    else {
      try {
        const state = await staffState(session.token);
        if (state) {
          target = staffLanding(state);
        } else {
          const returnToCookie = jar.get("sr-return-to")?.value;
          const safeReturn = safeReturnPath(returnToCookie);
          if (safeReturn) {
            try { jar.delete("sr-return-to"); } catch { /* cookies are read-only while a page renders; the value expires on its own and the login action no longer leaves a stale one */ }
            target = safeReturn;
          } else {
            target = staffLanding(null);
          }
        }
      } catch (error) {
        if (error instanceof StaffAccessError && error.status === 403) {
          const returnToCookie = jar.get("sr-return-to")?.value;
          const safeReturn = safeReturnPath(returnToCookie);
          if (safeReturn) {
            try { jar.delete("sr-return-to"); } catch { /* cookies are read-only while a page renders; the value expires on its own and the login action no longer leaves a stale one */ }
            target = safeReturn;
          } else {
            target = staffLanding(null);
          }
        }
        else throw error;
      }
    }
  } catch (error) {
    if (error instanceof StaffAccessError && error.status === 401) redirect("/login");
    const ur = await getLanguage() === "ur";
    return <AuthShell ur={ur}>
      <header className="auth-heading"><h1>{ur ? "سائن اِن جاری نہیں رہ سکا" : "Sign-in could not continue"}</h1></header>
      <AuthNotice tone="error">{ur ? "آپ کی رسائی چیک نہیں ہو سکی۔ دوبارہ کوشش کریں۔" : "Your access could not be checked. Please try again."}</AuthNotice>
      <Link className="ui-btn ui-btn--primary ui-btn--lg ui-btn--block" href="/auth/continue">{ur ? "دوبارہ کوشش کریں" : "Try again"}</Link>
    </AuthShell>;
  }
  redirect(target);
}
