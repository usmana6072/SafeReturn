import { AdminPage } from "../../components/admin-page";
import { SingleQrDashboard } from "../../components/admin-single-qr-dashboard";
import { dashboardGroups } from "../../lib/admin-single-qr-dashboard";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Staff console | SafeReturn",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default function Admin() {
  return <AdminPage path="/admin">{(security, ur) => <SingleQrDashboard ur={ur}
    scopes={dashboardGroups(security)}
    canReadDirectory={security.capabilities.includes("users.manage") &&
      security.roles.includes("security_admin") && security.roles.includes("operations")}/>}</AdminPage>;
}
