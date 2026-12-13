'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AdminButton, AdminCard, AdminEmptyState, AdminPageContainer, AdminPageHeader } from './admin-ui';
import { ManagementMetrics, ManagementPager, ManagementStatus, ManagementTable, managementDate, type OrderActionsAccess } from './admin-management';
import { useAdminRole } from './admin-shell';
import { OrderDetails } from './admin-order-workflow';
import { countKeys, fetchMetadata, fulfillmentStates, historicalAmount, MetadataError, orderStates, paymentStates, type MetadataPage } from '../lib/admin-order-metadata';
import { orderStatus } from '../lib/order-status';
import styles from './admin-management.module.css';

const defaults = { order_number: '', order_status: '', payment_status: '', fulfillment_status: '', from: '', through: '', sort: 'newest', limit: '20' };
type Filters = typeof defaults;

function urlFilters(params: URLSearchParams): Filters {
    const result = { ...defaults };
    for (const key of Object.keys(result) as (keyof Filters)[]) result[key] = params.get(key) ?? defaults[key];
    return result;
}

function dateBound(value: string, exclusive: boolean) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const stamp = Date.parse(value + 'T00:00:00+05:00');
    return Number.isFinite(stamp) ? new Date(stamp + (exclusive ? 86400000 : 0)).toISOString() : value;
}

function OrdersDirectory({ ur, access }: { ur: boolean; access: OrderActionsAccess }) {
    const search = useSearchParams().toString();
    const [pagination, setPagination] = useState<{ search: string; cursors: string[] }>({ search, cursors: [] });
    const [reload, setReload] = useState(0);
    const [showFilters, setShowFilters] = useState(false);
    const [result, setResult] = useState<{ key: string; viewKey: string; page?: MetadataPage; error?: unknown }>();
    const [counts, setCounts] = useState<MetadataPage['counts']>();
    const cursors = pagination.search === search ? pagination.cursors : [];
    const cursor = cursors.at(-1);
    const viewKey = JSON.stringify([search, cursor]);
    const key = JSON.stringify([viewKey, reload]);
    const current = result?.key === key ? result : undefined;
    const active = urlFilters(new URLSearchParams(search));
    const t = (en: string, u: string) => ur ? u : en;

    useEffect(() => {
        const filters = urlFilters(new URLSearchParams(search));
        const query = new URLSearchParams({ model: 'single_qr' });
        for (const field of ['order_number', 'order_status', 'payment_status', 'fulfillment_status', 'sort', 'limit'] as const)
            if (filters[field]) query.set(field, filters[field]);
        if (filters.from) query.set('created_from', dateBound(filters.from, false));
        if (filters.through) query.set('created_before', dateBound(filters.through, true));
        if (cursor) query.set('cursor', cursor);
        else query.set('counts', '1');
        const ctrl = new AbortController();
        fetchMetadata(query, ctrl.signal).then(page => {
            if (ctrl.signal.aborted) return;
            setResult({ key, viewKey, page });
            if (page.counts) setCounts(page.counts);
        }).catch(error => {
            if (!ctrl.signal.aborted) setResult({ key, viewKey, error });
        });
        return () => ctrl.abort();
    }, [search, cursor, key, viewKey]);

    function apply(filters: Partial<Filters>) {
        const params = new URLSearchParams(search);
        for (const field of Object.keys(defaults) as (keyof Filters)[]) {
            const value = filters[field] ?? defaults[field];
            if (value && value !== defaults[field]) params.set(field, value);
            else params.delete(field);
        }
        const query = params.toString();
        setPagination({ search: query, cursors: [] });
        if (query !== search) window.history.pushState(null, '', query ? '?' + query : '/admin/orders');
    }

    const labels = [t('Single QR orders', 'سنگل QR آرڈرز'), t('Awaiting transfer', 'منتقلی کا انتظار'),
        t('Payment verified', 'تصدیق شدہ ادائیگی'), t('Delivered', 'پہنچ گئے')];
    const columns = [t('Order number', 'آرڈر نمبر'), t('Created', 'بنانے کی تاریخ'), t('Order', 'آرڈر'),
        t('Payment', 'ادائیگی'), t('Fulfillment', 'تکمیل'), t('Total', 'کل رقم'), t('Actions', 'کارروائیاں')];
    const activeCount = (Object.keys(defaults) as (keyof Filters)[]).filter(field => active[field] !== defaults[field]).length;
    const tabs = [
        { label: t('All orders', 'تمام آرڈرز'), filter: {} },
        { label: labels[1], filter: { order_status: 'placed', payment_status: 'awaiting_transfer' } },
        { label: labels[2], filter: { payment_status: 'verified' } },
        { label: labels[3], filter: { fulfillment_status: 'delivered' } },
    ];
    const page = result?.viewKey === viewKey ? result.page : undefined;
    return <AdminPageContainer>
        <AdminPageHeader title={t('Orders', 'آرڈرز')} description={t('Browse single QR orders and open their payment and fulfillment records.', 'سنگل QR آرڈرز اور ان کی ادائیگی اور تکمیل کے ریکارڈ دیکھیں۔')}/>
        <ManagementMetrics items={countKeys.map((field, index) => ({
            label: labels[index],
            value: counts?.[field] === undefined ? '—'
                : counts[field] === 1000 ? '1,000+' : new Intl.NumberFormat(ur ? 'ur-PK' : 'en-PK').format(counts[field]),
        }))}/>
        <AdminCard className={styles.section}>
            <div className={styles.tabs} aria-label={t('Order views', 'آرڈر کی اقسام')}>
                {tabs.map(({ label, filter }) => {
                    const selected = (['order_status', 'payment_status', 'fulfillment_status'] as const)
                        .every(field => active[field] === (filter[field] ?? ''));
                    return <AdminButton key={label} variant={selected ? 'primary' : 'outline'} aria-pressed={selected}
                        onClick={() => apply({ ...active, order_status: '', payment_status: '', fulfillment_status: '', ...filter })}>{label}</AdminButton>;
                })}
            </div>
            <form key={search} className={styles.toolbar} onSubmit={event => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                apply(Object.fromEntries(data) as Filters);
            }}>
                <label className={styles.field}>{t('Exact order number', 'درست آرڈر نمبر')}
                    <input name="order_number" defaultValue={active.order_number} dir="ltr" maxLength={40}/>
                </label>
                <AdminButton className={styles.mobileFilters} variant="outline" aria-expanded={showFilters} aria-controls="order-filters"
                    onClick={() => setShowFilters(value => !value)}>{t('More filters', 'مزید فلٹر')}</AdminButton>
                <div className={styles.advancedFields} id="order-filters" data-open={showFilters}>
                {([
                    ['order_status', t('Order status', 'آرڈر کی حالت'), orderStates],
                    ['payment_status', t('Payment status', 'ادائیگی کی حالت'), paymentStates],
                    ['fulfillment_status', t('Fulfillment status', 'تکمیل کی حالت'), fulfillmentStates],
                ] as const).map(([name, label, states]) => <label className={styles.field} key={name}>{label}
                    <select name={name} aria-label={label} defaultValue={active[name]}>
                        <option value="">{t('Any', 'کوئی بھی')}</option>
                        {states.map(state => <option key={state} value={state}>{orderStatus(state, ur)}</option>)}
                    </select>
                </label>)}
                <label className={styles.field}>{t('Created from (PKT)', 'ابتدائی تاریخ (پاکستان)')}
                    <input type="date" name="from" defaultValue={active.from} dir="ltr"/>
                </label>
                <label className={styles.field}>{t('Created through (PKT)', 'آخری تاریخ (پاکستان)')}
                    <input type="date" name="through" defaultValue={active.through} dir="ltr"/>
                </label>
                <label className={styles.field}>{t('Sort', 'ترتیب')}
                    <select name="sort" defaultValue={active.sort}><option value="newest">{t('Newest first', 'نئے پہلے')}</option>
                        <option value="oldest">{t('Oldest first', 'پرانے پہلے')}</option></select>
                </label>
                <label className={styles.field}>{t('Page size', 'صفحے پر ریکارڈ')}
                    <select name="limit" defaultValue={active.limit}>{['20','50','100'].map(limit => <option key={limit}>{limit}</option>)}</select>
                </label>
                </div>
                <AdminButton type="submit">{t('Apply filters', 'فلٹر لگائیں')}</AdminButton>
                {activeCount > 0 && <AdminButton variant="outline" onClick={() => apply({})}>{t('Reset filters', 'فلٹر صاف کریں')} ({activeCount})</AdminButton>}
                <AdminButton variant="outline" loading={!current && Boolean(page)} onClick={() => { setPagination({ search, cursors: [] }); setReload(reload + 1); }}>
                    {t('Refresh orders', 'آرڈرز تازہ کریں')}
                </AdminButton>
            </form>
            {!current && !page && <SafeReturnLoader variant="section" ur={ur} message={t('Loading orders…', 'آرڈرز لوڈ ہو رہے ہیں…')}/>}
            {current?.error !== undefined && <div className={styles.notice} role="alert">
                <p>{current.error instanceof MetadataError && current.error.status === 422
                    ? t('Check the filters or restart from the first page.', 'فلٹر چیک کریں یا پہلے صفحے سے شروع کریں۔')
                    : t('The single QR order directory is unavailable.', 'سنگل QR آرڈر ڈائریکٹری دستیاب نہیں۔')}</p>
                <AdminButton variant="outline" onClick={() => { setPagination({ search, cursors: [] }); setReload(reload + 1); }}>
                    {t('Reload first page', 'پہلا صفحہ دوبارہ لوڈ کریں')}
                </AdminButton>
            </div>}
            {page && (page.items.length ? <ManagementTable label={t('Orders table', 'آرڈرز کی جدول')} columns={columns}>
                {page.items.map(order => {
                    const details = '/admin/orders/' + order.order_id;
                    const back = new URLSearchParams(search);
                    back.delete('lang');
                    const detailHref = back.size ? details + '?' + new URLSearchParams({ return: back.toString() }) : details;
                    return <tr role="row" key={order.order_id}>
                        <td role="cell" data-label={columns[0]}><Link className={styles.link} href={detailHref} prefetch={false}><bdi>{order.order_number}</bdi></Link></td>
                        <td role="cell" data-label={columns[1]}><bdi>{managementDate(order.created_at, ur)}</bdi></td>
                        <td role="cell" data-label={columns[2]}><ManagementStatus value={order.order_status} ur={ur}/></td>
                        <td role="cell" data-label={columns[3]}><ManagementStatus value={order.payment_status} ur={ur}/></td>
                        <td role="cell" data-label={columns[4]}><ManagementStatus value={order.fulfillment_status ?? ''} ur={ur}/></td>
                        <td role="cell" data-label={columns[5]} className={styles.money}><bdi>{historicalAmount(order)}</bdi></td>
                        <td role="cell" data-label={columns[6]}><details className={styles.menu}>
                            <summary>{t('Open', 'کھولیں')} <span className="sr-only"><bdi>{order.order_number}</bdi></span></summary>
                            <div><Link href={detailHref} prefetch={false}>{t('Order details', 'آرڈر کی تفصیل')}</Link>
                                {access.payment && order.placed_at && <Link href={'/admin/payments?orderId=' + order.order_id} prefetch={false}>{t('Payment records', 'ادائیگی کا ریکارڈ')}</Link>}
                                {access.print && order.payment_status === 'verified' &&
                                    <Link href={'/admin/print-jobs?orderId=' + order.order_id} prefetch={false}>{t('Print jobs', 'پرنٹ کے کام')}</Link>}
                                {access.shipment && order.payment_status === 'verified' &&
                                    <Link href={details + '/shipment'} prefetch={false}>{t('Shipment workflow', 'ترسیل کا عمل')}</Link>}
                            </div>
                        </details></td>
                    </tr>;
                })}
            </ManagementTable> : <AdminEmptyState ur={ur} title={t('No matching orders', 'کوئی مماثل آرڈر نہیں')} description={t('Try a different order number or filter.', 'دوسرا آرڈر نمبر یا فلٹر آزمائیں۔')}/>)}
            {page && <ManagementPager count={page.items.length} busy={false} ur={ur}
                previous={cursors.length ? () => setPagination({ search, cursors: cursors.slice(0, -1) }) : undefined}
                next={page.next_cursor ? () => setPagination({ search, cursors: [...cursors, page.next_cursor!] }) : undefined}/>}
        </AdminCard>
    </AdminPageContainer>;
}

export function AdminOrders({ orderId, ur = false, capabilities }: { orderId?: string; ur?: boolean; capabilities?: readonly string[]; liveConsoleAvailable?: boolean }) {
    const { authenticatedRoles } = useAdminRole();
    if (!authenticatedRoles.some(role => role === 'operations' || role === 'finance'))
        return <p role="alert">{ur ? 'آرڈرز دیکھنے کی اجازت نہیں۔' : 'Your role cannot view orders.'}</p>;
    const operations = authenticatedRoles.includes('operations');
    const has = (capability: string) => capabilities?.includes(capability) ?? false;
    const access = { payment: authenticatedRoles.includes('finance') && has('payments.review'),
        print: operations && has('printing.manage'), shipment: operations && has('fulfillment.manage') };
    return orderId ? <OrderDetails key={orderId} orderId={orderId} ur={ur} access={access}/> : <OrdersDirectory ur={ur} access={access}/>;
}
