'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AdminButton, AdminCard, AdminEmptyState, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { ManagementMetrics, ManagementPager, ManagementStatus, ManagementTable } from './admin-management';
import { useAdminRole } from './admin-shell';
import { fetchShipmentItems } from '../lib/admin-shipment-items-client';
import { shipmentId as validId, type ShipmentItems } from '../lib/admin-shipment-items-contract';
import { readShipmentDirectory, shipmentCountStates, shipmentStates, type ProductionShipment } from '../lib/admin-production-shipments';
import { orderStatus } from '../lib/order-status';
import { workflowRequest, type OrderSummary } from '../lib/fulfillment-workflow';
import { applyProductionFilters, productionBound, ProductionFeedback, productionText, productionTimestamp, useProductionPage } from './admin-production';
import styles from './admin-management.module.css';
import production from './admin-production.module.css';

function ShipmentDirectoryView({ ur }: { ur: boolean }) {
    const params = useSearchParams();
    const search = params.toString();
    const router = useRouter();
    const [lookupError, setLookupError] = useState(false);
    const [showFilters, setShowFilters] = useState(false);
    const t = productionText(ur);
    const ready = params.get('view') === 'ready';
    const filters = new URLSearchParams({ view: ready ? 'ready' : 'shipments' });
    for (const field of ready ? ['order_number','sort'] : ['order_number','shipment_id','tracking_reference','carrier','status','sort']) {
        const value = params.get(field);
        if (value) filters.set(field, value);
    }
    if (params.get('from')) filters.set('created_from', productionBound(params.get('from')!));
    if (params.get('through')) filters.set('created_before', productionBound(params.get('through')!, true));
    const page = useProductionPage(filters.toString(), readShipmentDirectory);
    const [counts, setCounts] = useState<NonNullable<typeof page.data>['counts']>(null);
    useEffect(() => { if (page.data?.counts) setCounts(page.data.counts); }, [page.data]);
    const columns = ready ? [t('Order number', 'آرڈر نمبر'), t('Order created', 'آرڈر بننے کی تاریخ'), t('Readiness', 'اہلیت'), t('Action', 'کارروائی')]
        : [t('Order number', 'آرڈر نمبر'), t('Courier', 'کوریئر'), t('Tracking', 'ٹریکنگ'),
            t('Status', 'حالت'), t('Dispatched', 'روانہ'), t('Delivered', 'پہنچ گیا'), t('Action', 'کارروائی')];
    const labels = [t('Dispatched shipments', 'روانہ شدہ ترسیلات'), t('Delivered shipments', 'پہنچی ہوئی ترسیلات'), t('Shipment exceptions', 'ترسیلی مسائل')];
    const viewParams = ready ? new URLSearchParams({ view: 'ready' }) : undefined;
    return <>
        <AdminPageHeader title={t('Shipments', 'ترسیلات')}
            description={t('Manage single QR shipment records and orders eligible for dispatch.', 'سنگل QR ترسیلات اور روانگی کے اہل آرڈرز دیکھیں۔')}/>
        <ManagementMetrics items={shipmentCountStates.map((status, index) => ({ label: labels[index],
            value: counts ? new Intl.NumberFormat(ur ? 'ur-PK' : 'en-PK').format(counts[status]) + (counts[status] === 1000 ? '+' : '') : '—' }))}/>
        <AdminCard className={styles.section}>
            <div className={styles.tabs}>
                <AdminButton aria-pressed={!ready} variant={!ready ? 'primary' : 'outline'}
                    onClick={() => applyProductionFilters('/admin/shipments', new FormData())}>{t('Shipment directory', 'ترسیلات کی فہرست')}</AdminButton>
                <AdminButton aria-pressed={ready} variant={ready ? 'primary' : 'outline'}
                    onClick={() => applyProductionFilters('/admin/shipments', new FormData(), new URLSearchParams({ view: 'ready' }))}>
                    {t('Ready for dispatch', 'روانگی کے لیے تیار')}</AdminButton>
            </div>
            <form key={search} className={styles.toolbar} onSubmit={event => {
                event.preventDefault();
                applyProductionFilters('/admin/shipments', new FormData(event.currentTarget), viewParams);
            }}>
                <label className={styles.field}>{t('Exact order number', 'درست آرڈر نمبر')}
                    <input name="order_number" maxLength={40} dir="ltr" defaultValue={params.get('order_number') ?? ''}/>
                </label>
                <AdminButton className={styles.mobileFilters} variant="outline" aria-expanded={showFilters}
                    aria-controls="shipment-filters" onClick={() => setShowFilters(value => !value)}>{t('More filters', 'مزید فلٹر')}</AdminButton>
                <div id="shipment-filters" className={styles.advancedFields} data-open={showFilters}>
                {!ready && <>
                    <label className={styles.field}>{t('Carrier', 'کوریئر')}<input name="carrier" maxLength={80} defaultValue={params.get('carrier') ?? ''}/></label>
                    <label className={styles.field}>{t('Tracking reference', 'ٹریکنگ حوالہ')}
                        <input name="tracking_reference" dir="ltr" maxLength={150} defaultValue={params.get('tracking_reference') ?? ''}/>
                    </label>
                    <label className={styles.field}>{t('Shipment status', 'ترسیل کی حالت')}
                        <select name="status" aria-label={t('Shipment status', 'ترسیل کی حالت')} defaultValue={params.get('status') ?? ''}>
                            <option value="">{t('Any', 'کوئی بھی')}</option>
                            {shipmentStates.map(status => <option key={status} value={status}>{orderStatus(status, ur)}</option>)}
                        </select>
                    </label>
                </>}
                <label className={styles.field}>{t('Created from (PKT)', 'ابتدائی تاریخ (پاکستان)')}
                    <input name="from" type="date" dir="ltr" defaultValue={params.get('from') ?? ''}/>
                </label>
                <label className={styles.field}>{t('Created through (PKT)', 'آخری تاریخ (پاکستان)')}
                    <input name="through" type="date" dir="ltr" defaultValue={params.get('through') ?? ''}/>
                </label>
                <label className={styles.field}>{t('Sort', 'ترتیب')}
                    <select name="sort" defaultValue={params.get('sort') ?? 'newest'}><option value="newest">{t('Newest first', 'نئے پہلے')}</option>
                        <option value="oldest">{t('Oldest first', 'پرانے پہلے')}</option></select>
                </label>
                </div>
                <AdminButton type="submit">{t('Apply filters', 'فلٹر لگائیں')}</AdminButton>
                <AdminButton variant="outline" onClick={() => applyProductionFilters('/admin/shipments', new FormData(), viewParams)}>{t('Reset filters', 'فلٹر صاف کریں')}</AdminButton>
                <AdminButton variant="outline" onClick={page.refresh}>{t('Refresh', 'تازہ کریں')}</AdminButton>
            </form>
            <ProductionFeedback {...page} t={t}/>
            {page.data && (page.data.items.length ? <ManagementTable label={ready ? t('Dispatch-ready orders', 'روانگی کے لیے تیار آرڈرز')
                : t('Shipment directory', 'ترسیلات کی فہرست')} columns={columns}>
                {page.data.items.map(row => 'shipment_id' in row ? <tr role="row" key={row.shipment_id}>
                    <td role="cell" data-label={columns[0]}><bdi>{row.order_number}</bdi></td>
                    <td role="cell" data-label={columns[1]}><bdi>{row.carrier ?? '—'}</bdi></td>
                    <td role="cell" data-label={columns[2]}><bdi>{row.tracking_reference ?? '—'}</bdi></td>
                    <td role="cell" data-label={columns[3]}><ManagementStatus value={row.status} ur={ur}/></td>
                    <td role="cell" data-label={columns[4]}><bdi>{productionTimestamp(row.dispatched_at, ur)}</bdi></td>
                    <td role="cell" data-label={columns[5]}><bdi>{productionTimestamp(row.delivered_at, ur)}</bdi></td>
                    <td role="cell" data-label={columns[6]}><Link className={styles.link} prefetch={false} href={'/admin/shipments/' + row.shipment_id}>
                        {t('View shipment', 'ترسیل دیکھیں')}</Link></td>
                </tr> : <tr role="row" key={row.order_id}>
                    <td role="cell" data-label={columns[0]}><bdi>{row.order_number}</bdi></td>
                    <td role="cell" data-label={columns[1]}><bdi>{productionTimestamp(row.created_at, ur)}</bdi></td>
                    <td role="cell" data-label={columns[2]}><AdminStatusBadge variant="success" label={t('Eligible for dispatch', 'روانگی کا اہل')}/></td>
                    <td role="cell" data-label={columns[3]}><Link className={styles.link} prefetch={false} href={'/admin/orders/' + row.order_id + '/shipment'}>
                        {t('Open dispatch', 'روانگی کھولیں')}</Link></td>
                </tr>)}
            </ManagementTable> : <AdminEmptyState ur={ur} title={ready ? t('No eligible orders on this page', 'اس صفحے پر اہل آرڈر نہیں')
                : t('No matching shipments', 'کوئی مماثل ترسیل نہیں')}
                description={page.next ? t('Continue to the next page to check more records.', 'مزید ریکارڈ دیکھنے کے لیے اگلے صفحے پر جائیں۔')
                    : t('Try a different filter or order number.', 'دوسرا فلٹر یا آرڈر نمبر آزمائیں۔')}/>)}
            {page.data && <ManagementPager count={page.data.items.length} busy={page.busy} next={page.next} previous={page.previous} ur={ur}/>}
        </AdminCard>
        <AdminCard className={styles.section}>
            <h2>{t('Open shipment by ID', 'ترسیل کی شناخت سے کھولیں')}</h2>
            <form className={styles.toolbar} onSubmit={event => {
                event.preventDefault();
                try { router.push('/admin/shipments/' + validId(new FormData(event.currentTarget).get('id'))); }
                catch { setLookupError(true); }
            }}>
                <label className={styles.field}>{t('Known shipment UUID', 'معلوم ترسیل کی شناخت')}
                    <input name="id" dir="ltr" required maxLength={36} onChange={() => setLookupError(false)}/>
                </label>
                <AdminButton type="submit">{t('Open shipment', 'ترسیل کھولیں')}</AdminButton>
            </form>
            {lookupError && <p role="alert">{t('Enter a valid shipment UUID.', 'ترسیل کی درست شناخت درج کریں۔')}</p>}
        </AdminCard>
    </>;
}

function ShipmentDetail({ id, ur, capabilities }: { id: string; ur: boolean; capabilities: readonly string[] }) {
    const t = productionText(ur);
    const query = new URLSearchParams({ shipment_id: id, limit: '1' });
    const page = useProductionPage(query.toString(), readShipmentDirectory);
    const row = page.data?.items[0] as ProductionShipment | undefined;
    const [items, setItems] = useState<ShipmentItems>();
    const [itemsFailed, setItemsFailed] = useState(false);
    const [inspectionReload, setInspectionReload] = useState(0);
    const [order, setOrder] = useState<OrderSummary>();
    const canReadOrder = capabilities.includes('orders.read');
    const canPrint = capabilities.includes('printing.manage');
    const orderId = row?.order_id;
    useEffect(() => {
        const abort = new AbortController();
        fetchShipmentItems(id, AbortSignal.any([abort.signal, AbortSignal.timeout(14000)]))
            .then(value => { if (!abort.signal.aborted) setItems(value); })
            .catch(() => { if (!abort.signal.aborted) setItemsFailed(true); });
        return () => abort.abort();
    }, [id, inspectionReload]);
    useEffect(() => {
        if (!orderId || !canReadOrder) return;
        const abort = new AbortController();
        workflowRequest<OrderSummary>('order', orderId, { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(12000)]) })
            .then(value => { if (!abort.signal.aborted) setOrder(value); }).catch(() => {});
        return () => abort.abort();
    }, [orderId, canReadOrder]);
    const columns = [t('Logical item', 'منطقی شے'), t('Print job', 'پرنٹ کا کام'), t('Packing confirmation', 'پیکنگ کی تصدیق'), t('Packed at', 'پیکنگ کا وقت')];
    return <>
        <AdminPageHeader title={t('Shipment details', 'ترسیل کی تفصیل')} description={row?.order_number}
            actions={<Link className={styles.link} href="/admin/shipments" prefetch={false}>{t('Back to shipments', 'ترسیلات پر واپس')}</Link>}/>
        <ProductionFeedback {...page} t={t}/>
        <div className={styles.columns}>
            <AdminCard className={styles.section}>
                <h2>{t('Shipment record', 'ترسیل کا ریکارڈ')}</h2>
                <p className={production.identifier}><bdi>{id}</bdi></p>
                {row && <>
                    <div><ManagementStatus value={row.status} ur={ur}/></div>
                    <dl className={styles.facts}>{[
                        [t('Carrier', 'کوریئر'), row.carrier ?? '—'],
                        [t('Tracking reference', 'ٹریکنگ حوالہ'), row.tracking_reference ?? '—'],
                        [t('Created', 'بنایا گیا'), productionTimestamp(row.created_at, ur)],
                        [t('Packed', 'پیک ہوا'), productionTimestamp(row.packed_at, ur)],
                        [t('Dispatched', 'روانہ ہوا'), productionTimestamp(row.dispatched_at, ur)],
                        [t('Delivered', 'پہنچا'), productionTimestamp(row.delivered_at, ur)],
                    ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>
                    <div className={production.linkRow}>
                        <Link className={styles.link} prefetch={false} href={'/admin/orders/' + row.order_id + '/shipment'}>{t('Manage shipment', 'ترسیل کا انتظام')}</Link>
                        {canReadOrder && <Link className={styles.link} prefetch={false} href={'/admin/orders/' + row.order_id}>{t('Order details', 'آرڈر کی تفصیل')}</Link>}
                    </div>
                </>}
                {page.data && !row && <p>{t('No single QR shipment record was found for this reference.', 'اس حوالے کا سنگل QR ترسیلی ریکارڈ نہیں ملا۔')}</p>}
            </AdminCard>
            <AdminCard className={styles.section}>
                <h2>{t('Order copy summary', 'آرڈر کی کاپیوں کا خلاصہ')}</h2>
                {order?.single_qr_items?.length ? <dl className={styles.facts}>
                    {order.single_qr_items.map((item, index) => <div key={index}><dt><bdi>{item.product_name_snapshot}</bdi></dt>
                        <dd><bdi>{item.quantity}</bdi> {t('physical copies', 'طبعی کاپیاں')}</dd></div>)}
                </dl> : <p>{t('Order copy details are unavailable.', 'آرڈر کی کاپیوں کی تفصیل دستیاب نہیں۔')}</p>}
            </AdminCard>
        </div>
        <AdminCard className={styles.section}>
            <h2>{t('Packed logical items', 'پیک کی گئی منطقی اشیاء')}</h2>
            {itemsFailed ? <p role="alert">{t('Packed item metadata is unavailable.', 'پیک کی گئی اشیاء کی معلومات دستیاب نہیں۔')}</p>
                : !items ? <SafeReturnLoader variant="section" ur={ur} message={t('Loading packed items…', 'پیک کی گئی اشیاء لوڈ ہو رہی ہیں…')}/> : null}
            {items && (items.items.length ? <ManagementTable label={t('Shipment items', 'ترسیل کی اشیاء')} columns={columns}>
                {items.items.map(item => <tr role="row" key={item.logical_item_id}>
                    <td role="cell" data-label={columns[0]} className={production.identifier}><bdi>{item.logical_item_id}</bdi></td>
                    <td role="cell" data-label={columns[1]} className={production.identifier}>{canPrint
                        ? <Link className={styles.link} href={'/admin/print-jobs/' + item.print_job_id} prefetch={false}><bdi>{item.print_job_id}</bdi></Link>
                        : <bdi>{item.print_job_id}</bdi>}</td>
                    <td role="cell" data-label={columns[2]}><AdminStatusBadge variant={item.packed_qa_confirmed ? 'success' : 'neutral'}
                        label={item.packed_qa_confirmed ? t('Confirmed', 'تصدیق شدہ') : t('Unconfirmed', 'تصدیق باقی')}/></td>
                    <td role="cell" data-label={columns[3]}><bdi>{productionTimestamp(item.packed_at, ur)}</bdi></td>
                </tr>)}
            </ManagementTable> : <p>{items.commerce_model === 'legacy_pair'
                ? t('This shipment uses legacy membership. Logical item data is unavailable.', 'یہ ترسیل سابقہ نظام کی ہے۔ منطقی اشیاء کی معلومات دستیاب نہیں۔')
                : t('No packed logical items were returned.', 'پیک کی گئی کوئی منطقی شے واپس نہیں آئی۔')}</p>)}
            <div><AdminButton variant="outline" onClick={() => {
                setItems(undefined); setItemsFailed(false); setInspectionReload(value => value + 1);
            }}>{t('Refresh packed items', 'پیک کی گئی اشیاء تازہ کریں')}</AdminButton></div>
        </AdminCard>
    </>;
}

export function AdminShipments({ shipmentId, ur = false, capabilities = [] }: {
    shipmentId?: string; ur?: boolean; capabilities?: readonly string[];
}) {
    const { authenticatedRoles } = useAdminRole();
    if (!authenticatedRoles.includes('operations')) return <p role="alert">{ur ? 'ترسیل کی اجازت درکار ہے۔' : 'Operations permission is required.'}</p>;
    return <AdminPageContainer>{shipmentId ? <ShipmentDetail key={shipmentId} id={shipmentId} ur={ur} capabilities={capabilities}/>
        : <ShipmentDirectoryView ur={ur}/>}</AdminPageContainer>;
}
