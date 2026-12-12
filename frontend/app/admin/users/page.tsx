import { AdminPage, AdminNotice } from '../../../components/admin-page';
import { AdminUsers } from '../../../components/admin-users';
import { canReadUserDirectory } from '../../../lib/users-contract';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'User Directory | SafeReturn', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };
export default function Page() {
  return <AdminPage path="/admin/users" capability="users.manage">
    {(security, ur) => canReadUserDirectory(security.roles) ? <AdminUsers ur={ur}/> : <AdminNotice ur={ur} denied/>}
  </AdminPage>;
}
