import Link from "next/link";
import { AdminPage } from "../../components/admin-page";
import { AdminCard, AdminDetailSection, AdminEmptyState, AdminPageContainer, AdminPageHeader } from "../../components/admin-ui";
import { OverviewDashboard } from "../../components/admin-overview";
import { adminNavigation } from "../../lib/admin-navigation";
import { adminMessages } from "../../lib/admin-messages";
import { dashboardTrendsAdmitted } from "../../lib/phase13-gate";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Staff console | SafeReturn",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default function Admin() {
  return <AdminPage path="/admin">{(security, ur) => {
    const t = adminMessages[ur ? "ur" : "en"];
    const modules = adminNavigation(security).filter(item => item.path !== "/admin");
    return <AdminPageContainer>
      <AdminPageHeader title={t.workspaceTitle}/>
      <OverviewDashboard ur={ur} trendsAdmitted={dashboardTrendsAdmitted()}/>
      {modules.length > 0 ? <AdminCard>
        <AdminDetailSection title={t.availableModules}>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map(item => <li key={item.path}>
              <Link href={item.path} prefetch={false} className="inline-block py-1 underline underline-offset-4">
                {item.label[ur ? 1 : 0]}
              </Link>
            </li>)}
          </ul>
        </AdminDetailSection>
      </AdminCard> : <AdminEmptyState title={t.noModules} description={t.noModuleAccess}/>}
    </AdminPageContainer>;
  }}</AdminPage>;
}
