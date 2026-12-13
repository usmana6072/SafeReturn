import Link from 'next/link';
import { AdminPage, AdminNotice } from '../../../components/admin-page';
import { AdminPrintGroups } from '../../../components/admin-print-groups';
import { AdminPrintJobs } from '../../../components/admin-print-jobs';
import { uuid } from '../../../lib/admin-print-jobs-contract';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Print Jobs | SafeReturn', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

export default async function Page({ searchParams }: {
    searchParams: Promise<{ orderId?: string | string[]; groupId?: string | string[]; legacy?: string | string[] }>;
}) {
    let orderId: string | undefined, groupId: string | undefined, valid = true, legacy = false;
    try {
        const query = await searchParams;
        if (query.orderId !== undefined) orderId = uuid(query.orderId);
        if (query.groupId !== undefined) groupId = uuid(query.groupId);
        legacy = query.legacy === '1';
    } catch { valid = false; }

    return <AdminPage path="/admin/print-jobs" capability="printing.manage">{(staff, ur) => {
        if (!staff.roles.includes('operations') || !valid)
            return <AdminNotice ur={ur} denied={!staff.roles.includes('operations')}/>;
        if (legacy) return <>
            <Link href="/admin/print-jobs">{ur ? 'پرنٹ گروپس پر واپس جائیں' : 'Back to Print Groups'}</Link>
            <AdminPrintJobs ur={ur} initialOrderId={orderId}/>
        </>;
        return <AdminPrintGroups key={groupId ?? orderId ?? 'list'} ur={ur} groupId={groupId} orderId={orderId}/>;
    }}</AdminPage>;
}
