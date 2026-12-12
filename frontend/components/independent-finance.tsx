'use client';

import { useEffect, useRef, useState } from 'react';
import { parseAllocation, type Allocation } from '../lib/allocation';
import { AdminButton, AdminCard, AdminStatusBadge } from './admin-ui';
import { AdminConfirmDialog } from './admin-confirm-dialog';
import styles from './admin-management.module.css';

export function IndependentFinance({ orderId, ur = false, refreshVersion = 0 }: {
    orderId?: string; ur?: boolean; refreshVersion?: number;
}) {
    const [result, setResult] = useState<{ orderId: string; version: number; value?: Allocation }>();
    const [reload, setReload] = useState(0);
    const [confirm, setConfirm] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState('');
    const command = useRef<{ order: string; key: string } | null>(null);
    const submitting = useRef(false);
    const t = (en: string, u: string) => ur ? u : en;
    const version = refreshVersion + reload;
    const current = result?.orderId === orderId && result?.version === version ? result : undefined;
    const value = current?.value;
    const pending = Boolean(orderId && !current);

    useEffect(() => {
        if (!orderId) return;
        const controller = new AbortController();
        const path = '/admin/orders/' + orderId + '/qr-allocation';
        fetch('/payments/api?path=' + encodeURIComponent(path), { cache: 'no-store', redirect: 'error',
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) })
            .then(async response => {
                if (!response.ok) throw Error();
                return parseAllocation(await response.json());
            }).then(value => {
                if (!controller.signal.aborted) setResult({ orderId, version, value });
            }).catch(() => {
                if (!controller.signal.aborted) setResult({ orderId, version });
            });
        return () => controller.abort();
    }, [orderId, version]);

    async function retry() {
        if (!orderId || value?.state !== 'reconciliation_pending' || submitting.current) return;
        if (command.current?.order !== orderId) command.current = { order: orderId, key: crypto.randomUUID() };
        submitting.current = true;
        setSaving(true);
        setMessage('');
        try {
            const response = await fetch('/payments/api', {
                method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000),
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    path: '/admin/orders/' + orderId + '/qr-allocation/retry',
                    key: command.current.key,
                    body: { confirmed: true },
                }),
            });
            if (!response.ok) throw Error();
            const body = await response.json();
            if (body.order_id !== orderId || body.payment_status !== 'verified') throw Error();
            const next = parseAllocation(body.allocation);
            command.current = null;
            setResult({ orderId, version, value: next });
            setReload(counter => counter + 1);
            setMessage(next.state === 'allocated'
                ? t('Allocation completed. The print job will appear after processing.', 'تخصیص مکمل ہو گئی۔ کارروائی کے بعد پرنٹ کا کام نظر آئے گا۔')
                : t('Allocation remains pending reconciliation.', 'تخصیص اب بھی حساب ملانے کی منتظر ہے۔'));
        } catch {
            setMessage(t('The retry could not be confirmed. Refresh the status or retry the same request.', 'دوبارہ کوشش کا نتیجہ معلوم نہیں ہوا۔ حالت تازہ کریں یا وہی درخواست دوبارہ بھیجیں۔'));
        } finally {
            submitting.current = false;
            setSaving(false);
            setConfirm(false);
        }
    }

    const heading = t('QR allocation', 'QR کی تخصیص');
    const retryLabel = t('Retry whole-order allocation', 'پورے آرڈر کی تخصیص دوبارہ آزمائیں');
    const states = {
        allocated: t('Allocated', 'مختص ہو گئے'),
        awaiting_verified_payment: t('Awaiting verified payment', 'تصدیق شدہ ادائیگی کا انتظار'),
        reconciliation_pending: t('Needs reconciliation', 'حساب ملانا ضروری ہے'),
    };
    const reasons = {
        stock_shortage: t('Stock shortage', 'اسٹاک کی کمی'), financial_review: t('Financial review', 'مالی جائزہ'),
        cancellation_review: t('Cancellation review', 'منسوخی کا جائزہ'), template_review: t('Template review', 'ٹیمپلیٹ کا جائزہ'),
    };
    return <AdminCard className={styles.section}>
        <section className={styles.stack} aria-label={heading}>
            <h2>{heading}</h2>
            {pending && <p role="status">{t('Loading allocation…', 'تخصیص لوڈ ہو رہی ہے…')}</p>}
            {current && !value && <p role="status">{t('Allocation status unavailable.', 'تخصیص کی حالت دستیاب نہیں۔')}</p>}
            {value && <><div className={styles.actions}><AdminStatusBadge label={states[value.state]}
                variant={value.state === 'allocated' ? 'success' : 'warning'} ur={ur}/>
                {value.reason_code && <span>{reasons[value.reason_code]}</span>}</div>
                <p>{t('QR identities allocated', 'مختص QR شناختیں')} <bdi>{value.allocated_count} / {value.requested_count}</bdi></p></>}
            <div className={styles.actions}>
                <AdminButton variant="outline" disabled={!orderId || pending || saving} onClick={() => setReload(counter => counter + 1)}>
                    {t('Refresh allocation', 'تخصیص کی حالت تازہ کریں')}
                </AdminButton>
                {value?.state === 'reconciliation_pending' && <AdminButton disabled={saving} onClick={() => setConfirm(true)}>{retryLabel}</AdminButton>}
            </div>
            {message && <p role="status" className={styles.notice}>{message}</p>}
        </section>
        <AdminConfirmDialog isOpen={confirm} title={retryLabel}
            message={t('Retry QR allocation for the verified order using its existing payment and inventory rules.', 'تصدیق شدہ آرڈر کی QR تخصیص موجودہ ادائیگی اور اسٹاک کے اصولوں کے تحت دوبارہ آزمائیں۔')}
            loading={saving} confirmLabel={retryLabel} onCancel={() => setConfirm(false)} onConfirm={() => void retry()}/>
    </AdminCard>;
}
