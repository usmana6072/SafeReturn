import { AdminPage, AdminNotice } from '../../../../components/admin-page';
import { AdminPayments } from '../../../../components/admin-payments';
import { uuid } from '../../../../lib/admin-payments-contract';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Payment Review | SafeReturn', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

export default async function Page({ searchParams }: {
    searchParams: Promise<{ orderId?: string | string[]; attemptId?: string | string[] }>;
}) {
    const params = await searchParams;
    let orderId: string | undefined;
    let attemptId: string | undefined;
    let invalid = false;
    try {
        if (params.orderId !== undefined || params.attemptId !== undefined) {
            orderId = uuid(params.orderId).toLowerCase();
            if (params.attemptId !== undefined) attemptId = uuid(params.attemptId).toLowerCase();
        }
    } catch {
        invalid = true;
    }
    return <AdminPage path="/admin/payments" capability="payments.review">{(staff, ur) =>
        !staff.roles.includes('finance') ? <AdminNotice ur={ur} denied/> : invalid ? <AdminNotice ur={ur}/>
            : <AdminPayments capabilities={staff.capabilities} ur={ur} orderId={orderId} attemptId={attemptId}/>}
    </AdminPage>;
}
