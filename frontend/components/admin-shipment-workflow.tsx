'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AdminButton, AdminCard, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { AdminConfirmDialog } from './admin-confirm-dialog';
import { ManagementStatus } from './admin-management';
import { productionText, productionTimestamp } from './admin-production';
import { productionCommandError, useProductionCommand } from './admin-production-command';
import { shipmentId } from '../lib/admin-shipment-items-contract';
import { workflowRequest, type OrderShipment } from '../lib/fulfillment-workflow';
import styles from './admin-management.module.css';
import production from './admin-production.module.css';

type Command = { action: 'dispatch' | 'tracking' | 'delivery'; body: string; carrier: string; tracking: string };

type AdminShipment = OrderShipment & { print_group_id?: string | null };

export function OrderShipmentForm({ orderId, ur, capabilities = [] }: {
    orderId: string; ur: boolean; capabilities?: readonly string[];
}) {
    const [order, setOrder] = useState<AdminShipment>();
    const [version, setVersion] = useState(0);
    const [readError, setReadError] = useState<unknown>();
    const [notice, setNotice] = useState('');
    const [issue, setIssue] = useState('');
    const [draft, setDraft] = useState<Command>();
    const [confirm, setConfirm] = useState(false);
    const [loading, setLoading] = useState(true);
    const command = useProductionCommand();
    const t = productionText(ur);
    const shipment = order?.shipment;
    const mayDispatch = order?.eligible && order.print_status === 'qa_passed';

    useEffect(() => {
        const abort = new AbortController();
        workflowRequest<AdminShipment>('shipment', orderId, { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20000)]) })
            .then(value => { if (!abort.signal.aborted) setOrder(value); })
            .catch(error => {
                if (abort.signal.aborted) return;
                setReadError(error);
                setOrder(undefined);
            }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
        return () => abort.abort();
    }, [orderId, version]);
    function refresh() {
        setReadError(undefined);
        setLoading(true);
        setVersion(value => value + 1);
    }

    function review(event: FormEvent<HTMLFormElement>, action: Command['action']) {
        event.preventDefault();
        if (loading || command.busy || !order) return;
        if (command.uncertain && draft) { setConfirm(true); return; }
        if (action === 'dispatch' && (shipment || !mayDispatch) ||
            action === 'tracking' && shipment?.status !== 'dispatched' ||
            action === 'delivery' && (!shipment || !order.next_statuses.includes('delivered'))) return;
        const data = new FormData(event.currentTarget);
        const field = (name: string) => String(data.get(name) ?? '').trim();
        const carrier = shipment?.carrier ?? field('carrier');
        const tracking = field('tracking_reference') || (action === 'delivery' ? shipment?.tracking_reference ?? '' : '');
        const packing = data.get('packing_confirmed') === 'on';
        if (action === 'dispatch' && (!carrier || !packing) || action === 'tracking' && !tracking) {
            setIssue(t('Check the required carrier, tracking, or packing fields.', 'ضروری کوریئر، ٹریکنگ یا پیکنگ کی معلومات چیک کریں۔'));
            return;
        }
        const trackingOnly = action === 'tracking';
        const payload = action === 'dispatch' ? { carrier, tracking_reference: tracking || null } : {
            status: trackingOnly ? 'dispatched' : 'delivered',
            expected_status: shipment!.status,
            tracking_reference: tracking || null,
            packing_confirmed: packing,
            reason: trackingOnly ? 'Courier tracking number recorded' : field('reason') || 'Courier confirmed delivery',
            received_by: trackingOnly ? null : field('received_by') || null,
        };
        setIssue('');
        setDraft({ action, body: JSON.stringify(payload), carrier, tracking });
        setConfirm(true);
    }

    async function submit() {
        if (!draft || !order) return;
        setNotice('');
        setIssue('');
        await command.run(draft.body, async key => {
            const result = await workflowRequest<{ order_id: string; shipment_id: string; status: string }>('shipment', orderId, {
                method: draft.action === 'dispatch' ? 'POST' : 'PATCH', body: draft.body,
                headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
            });
            if (result.order_id !== orderId || (shipment && shipment.id !== result.shipment_id) ||
                result.status !== (draft.action === 'delivery' ? 'delivered' : 'dispatched')) throw Error();
            shipmentId(result.shipment_id);
            setNotice(draft.action === 'delivery' ? t('Delivery recorded. The customer notification was queued.', 'وصولی درج ہو گئی۔ گاہک کی اطلاع قطار میں ہے۔')
                : draft.action === 'tracking' ? t('Tracking reference saved.', 'ٹریکنگ حوالہ محفوظ ہو گیا۔')
                    : t('Shipment dispatched.', 'ترسیل روانہ کر دی گئی۔'));
            setDraft(undefined);
            refresh();
        }, (error, uncertain) => setIssue(productionCommandError(error, uncertain, ur)));
        setConfirm(false);
    }

    const title = draft?.action === 'dispatch' ? t('Confirm dispatch', 'روانگی کی تصدیق')
        : draft?.action === 'tracking' ? t('Confirm tracking update', 'ٹریکنگ کی تبدیلی کی تصدیق')
            : t('Confirm delivery', 'وصولی کی تصدیق');
    const disabled = loading || command.busy || command.uncertain;
    const editTracking = shipment?.status === 'dispatched';
    const deliver = shipment && order?.next_statuses.includes('delivered') &&
        (shipment.status === 'dispatched' || order.print_status === 'qa_passed');

    return <AdminPageContainer>
        <AdminPageHeader title={shipment ? t('Manage shipment', 'ترسیل کا انتظام') : t('Order dispatch', 'آرڈر کی روانگی')}
            description={order?.order_number} actions={<Link className={styles.link} href="/admin/shipments" prefetch={false}>{t('Back to shipments', 'ترسیلات پر واپس')}</Link>}/>
        <div className={production.linkRow}>
            <AdminButton variant="outline" onClick={refresh} disabled={disabled}>{t('Refresh shipment', 'ترسیل تازہ کریں')}</AdminButton>
            {capabilities.includes('orders.read') && <Link className={styles.link} prefetch={false} href={'/admin/orders/' + orderId}>{t('Order details', 'آرڈر کی تفصیل')}</Link>}
            {shipment && <Link className={styles.link} prefetch={false} href={'/admin/shipments/' + shipment.id}>{t('Shipment record and packed items', 'ترسیلی ریکارڈ اور پیک شدہ اشیاء')}</Link>}
        </div>
        {loading && <SafeReturnLoader variant="section" ur={ur} message={t('Loading shipment…', 'ترسیل لوڈ ہو رہی ہے…')}/>}
        {readError !== undefined && <p role="alert" className={styles.notice}>{productionCommandError(readError, false, ur)}</p>}
        {issue && <p role="alert" className={styles.notice}>{issue}</p>}
        {notice && <p role="status" className={styles.notice}>{notice}</p>}
        {command.uncertain && <div><AdminButton onClick={() => setConfirm(true)} loading={command.busy}>{t('Retry same request', 'وہی درخواست دوبارہ بھیجیں')}</AdminButton></div>}
        {order && <div className={styles.columns}>
            <AdminCard className={styles.section}>
                <h2>{shipment ? t('Shipment details', 'ترسیل کی تفصیل') : t('Order readiness', 'آرڈر کی اہلیت')}</h2>
                {shipment ? <>
                    <div><ManagementStatus value={shipment.status} ur={ur}/></div>
                    <dl className={styles.facts}>{[
                        [t('Courier', 'کوریئر'), shipment.carrier ?? '—'],
                        [t('Tracking reference', 'ٹریکنگ حوالہ'), shipment.tracking_reference ?? '—'],
                        [t('Packed', 'پیک ہوا'), productionTimestamp(shipment.packed_at, ur)],
                        [t('Dispatched', 'روانہ ہوا'), productionTimestamp(shipment.dispatched_at, ur)],
                        [t('Delivered', 'پہنچا'), productionTimestamp(shipment.delivered_at, ur)],
                    ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>
                </> : <>
                    <div><AdminStatusBadge variant={mayDispatch ? 'success' : 'warning'} label={mayDispatch
                        ? t('Eligible for dispatch', 'روانگی کا اہل') : t('Dispatch requirements pending', 'روانگی کی شرائط باقی ہیں')}/></div>
                    <div className={styles.actions}><ManagementStatus value={order.payment_status} ur={ur}/>
                        <ManagementStatus value={order.print_status ?? 'not_requested'} ur={ur}/></div>
                    {!mayDispatch && <p>{order.eligible ? t('Record physical QA on the current print revision before dispatch.', 'روانگی سے پہلے موجودہ پرنٹ ورژن کی عملی جانچ درج کریں۔')
                        : t('Check the current print and physical inspection record for this order.', 'اس آرڈر کے موجودہ پرنٹ اور عملی جانچ کا ریکارڈ دیکھیں۔')}</p>}
                </>}
                {capabilities.includes('printing.manage') && (order.print_group_id || order.print_job_id) && <Link className={styles.link} prefetch={false}
                    href={order.print_group_id ? '/admin/print-jobs?groupId=' + order.print_group_id : '/admin/print-jobs/' + order.print_job_id}>{t('Current print job and physical QA', 'موجودہ پرنٹ اور عملی جانچ')}</Link>}
            </AdminCard>
            <div className={styles.stack} key={version}>
                {!shipment && mayDispatch && <AdminCard className={styles.section}>
                    <h2>{t('Dispatch parcel', 'پارسل روانہ کریں')}</h2>
                    <form className={styles.stack} onSubmit={event => review(event, 'dispatch')}>
                        <fieldset className={production.fieldset} disabled={disabled}>
                            <legend>{t('Courier handoff', 'کوریئر کے حوالے کرنا')}</legend>
                            <label className={styles.field}>{t('Shipping Service / Courier Name', 'ترسیلی سروس یا کوریئر کا نام')}
                                <input name="carrier" required maxLength={80}/>
                            </label>
                            <label className={styles.field}>{t('Tracking Number (optional)', 'ٹریکنگ نمبر (اختیاری)')}
                                <input name="tracking_reference" dir="ltr" maxLength={150}/>
                            </label>
                            <label className={production.check}><input name="packing_confirmed" type="checkbox" required/>
                                {t('I confirmed the packed items and handed the parcel to the courier.', 'میں نے پیک اشیاء کی تصدیق کی اور پارسل کوریئر کے حوالے کیا۔')}</label>
                        </fieldset>
                        <AdminButton type="submit" disabled={disabled}>{t('Review dispatch', 'روانگی کا جائزہ لیں')}</AdminButton>
                    </form>
                </AdminCard>}
                {editTracking && <AdminCard className={styles.section}>
                    <h2>{t('Tracking update', 'ٹریکنگ کی تبدیلی')}</h2>
                    <form className={styles.toolbar} onSubmit={event => review(event, 'tracking')}>
                        <label className={styles.field}>{t('Tracking number', 'ٹریکنگ نمبر')}
                            <input name="tracking_reference" required dir="ltr" maxLength={150} defaultValue={shipment.tracking_reference ?? ''} disabled={disabled}/>
                        </label>
                        <AdminButton type="submit" variant="outline" disabled={disabled}>{t('Review tracking update', 'ٹریکنگ کی تبدیلی کا جائزہ')}</AdminButton>
                    </form>
                </AdminCard>}
                {deliver && <AdminCard className={styles.section}>
                    <h2>{t('Record delivery', 'وصولی درج کریں')}</h2>
                    <form className={styles.stack} onSubmit={event => review(event, 'delivery')}>
                        <fieldset className={production.fieldset} disabled={disabled}>
                            <legend>{t('Delivery details', 'وصولی کی تفصیل')}</legend>
                            <label className={styles.field}>{t('Received by (optional)', 'وصول کرنے والا (اختیاری)')}
                                <input name="received_by" maxLength={120} autoComplete="off"/>
                            </label>
                            <label className={styles.field}>{t('Delivery note (optional)', 'وصولی کا نوٹ (اختیاری)')}
                                <input name="reason" minLength={4} maxLength={500}/>
                            </label>
                            {shipment.status === 'preparing' && <label className={production.check}>
                                <input name="packing_confirmed" type="checkbox" required/>
                                {t('I verified the packing for this parcel.', 'میں نے اس پارسل کی پیکنگ چیک کی۔')}</label>}
                        </fieldset>
                        <AdminButton type="submit" disabled={disabled}>{t('Review delivery', 'وصولی کا جائزہ لیں')}</AdminButton>
                    </form>
                </AdminCard>}
            </div>
        </div>}
        <AdminConfirmDialog isOpen={confirm} title={title} loading={command.busy}
            message={[order?.order_number ?? orderId, draft?.carrier || t('Carrier unavailable', 'کوریئر دستیاب نہیں'),
                draft?.tracking || t('Tracking reference pending', 'ٹریکنگ حوالہ باقی ہے'),
                draft?.action === 'dispatch' ? t('Record the packed parcel as dispatched to the courier.', 'پیک شدہ پارسل کوریئر کو روانہ درج کریں۔')
                    : draft?.action === 'tracking' ? t('Update the tracked reference for the dispatched shipment.', 'روانہ شدہ ترسیل کا ٹریکنگ حوالہ بدلیں۔')
                        : t('Record delivery and queue the customer delivery notification.', 'وصولی درج کریں اور گاہک کی اطلاع قطار میں ڈالیں۔')].join(' · ')}
            onCancel={() => setConfirm(false)} onConfirm={() => void submit()}/>
    </AdminPageContainer>;
}
