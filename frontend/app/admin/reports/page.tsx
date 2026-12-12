import { AdminNotice, AdminPage } from "../../../components/admin-page";
import { AdminReports } from "../../../components/admin-reports";
import { reportGroups } from "../../../lib/admin-single-qr-reports";
import { adminNavigation } from "../../../lib/admin-navigation";

export const metadata = { title: "Reports & Analytics | SafeReturn" };

export default function Page() {
  return <AdminPage path="/admin/reports">{(security, ur) => {
    const groups = reportGroups(security);
    if (!groups.length) return <AdminNotice ur={ur} denied/>;
    return <AdminReports ur={ur} groups={groups} destinations={adminNavigation(security).map(item => item.path)}/>;
  }}</AdminPage>;
}
