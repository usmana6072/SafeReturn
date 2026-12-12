import { loginRedirect } from "../../../../lib/safe-return";
import { CustomerShell } from "../../../../components/customer";
import { redirect } from "next/navigation";
import { verifiedSession } from "../../../../lib/auth/server";
import { getLanguage } from "../../../../lib/i18n";
import { PrivacyExports } from "../../../../components/privacy-exports";
export const dynamic = "force-dynamic";
export const metadata={title:"Download My Data | SafeReturn",robots:{index:false,follow:false}};
export default async function Page() {
  if (!await verifiedSession()) redirect(loginRedirect("/account/privacy/exports"));
  const ur = await getLanguage() === "ur";
  return <CustomerShell ur={ur}><PrivacyExports ur={ur}/></CustomerShell>;
}
