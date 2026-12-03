import { AdminPage } from "../../../components/admin-page";
import { AdminPageContainer } from "../../../components/admin-ui";
import { PaymentInstructionsAdmin } from "../../../components/payment-instructions-admin";
export const dynamic = "force-dynamic";
export const metadata = { title: "Payment Instructions | SafeReturn Staff", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export default function Page() {
  return <AdminPage path="/admin/payment-instructions" capability="payments.instructions.manage">{(_security, ur) => <AdminPageContainer><PaymentInstructionsAdmin ur={ur}/></AdminPageContainer>}</AdminPage>;
}
