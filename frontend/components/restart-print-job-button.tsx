'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AdminConfirmDialog } from './admin-confirm-dialog';
import { AdminButton, AdminCard } from './admin-ui';
import { productionText } from './admin-production';
import { useProductionCommand, productionCommandError } from './admin-production-command';
import { uuid, type Detail } from '../lib/admin-print-jobs-contract';
import { WorkflowRequestError } from '../lib/fulfillment-workflow';
import styles from './admin-management.module.css';

export function RestartPrintJobButton({ detail, latest = false, orderNumber, ur = false, onQueued }: {
    detail: Detail; latest?: boolean; orderNumber?: string; ur?: boolean; onQueued?: () => void;
}) {
    const [reason, setReason] = useState('');
    const [confirm, setConfirm] = useState(false);
    const [error, setError] = useState('');
    const [newJob, setNewJob] = useState<{ id: string; revision: number }>();
    const command = useProductionCommand();
    const t = productionText(ur);
    if (!newJob && !command.uncertain && !confirm && (!latest || detail.status !== 'failed' || !detail.typed_order)) return null;

    async function submit() {
        const body = JSON.stringify({ job_id: detail.id, expected_revision: detail.job_revision, reason: reason.trim() });
        setError('');
        await command.run(body, async key => {
            const response = await fetch('/admin/print-jobs/restart-api', {
                method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25000),
                headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body,
            });
            if (!response.ok) throw new WorkflowRequestError(response.status);
            const result = await response.json();
            if (result.status !== 'queued' || result.revision !== detail.job_revision + 1) throw Error();
            setNewJob({ id: uuid(result.job_id), revision: result.revision });
            onQueued?.();
        }, (failure, uncertain) => setError(!uncertain && failure instanceof WorkflowRequestError && failure.status === 409
            ? t('This revision is no longer eligible. Refresh the job history.', 'یہ ورژن دوبارہ کوشش کے لیے اہل نہیں۔ تاریخ تازہ کریں۔')
            : productionCommandError(failure, uncertain, ur)));
        setConfirm(false);
    }

    const title = t('Retry PDF rendering', 'پی ڈی ایف کی تیاری دوبارہ آزمائیں');
    return <AdminCard className={styles.section}>
        <h2>{title}</h2>
        {newJob ? <p role="status">{t('Retry queued', 'دوبارہ کوشش قطار میں ہے')} · {t('Revision', 'ورژن')} <bdi>{newJob.revision}</bdi>{' '}
            <Link className={styles.link} prefetch={false} href={'/admin/print-jobs/' + newJob.id}>{t('Monitor new job', 'نیا کام دیکھیں')} <bdi>{newJob.id}</bdi></Link></p>
            : <form className={styles.stack} onSubmit={event => {
                event.preventDefault();
                if (reason.trim().length >= 4) setConfirm(true);
            }}>
                <label className={styles.field}>{t('Reason for retry', 'دوبارہ کوشش کی وجہ')}
                    <textarea required minLength={4} maxLength={500} rows={2} value={reason} disabled={command.uncertain || command.busy}
                        onChange={event => setReason(event.target.value)}/>
                </label>
                {error && <p className={styles.notice} role="alert">{error}</p>}
                <AdminButton type="submit" loading={command.busy}>{command.uncertain
                    ? t('Retry same request', 'وہی درخواست دوبارہ بھیجیں') : t('Review retry', 'دوبارہ کوشش کا جائزہ لیں')}</AdminButton>
            </form>}
        <AdminConfirmDialog isOpen={confirm} title={title} loading={command.busy}
            message={[orderNumber ?? detail.order_id, t('Failed revision', 'ناکام ورژن') + ' ' + detail.job_revision,
                detail.failure_category === 'PHYSICAL_QA_FAILED' ? t('Physical QA failed', 'عملی جانچ ناکام')
                    : t('Print failure recorded', 'پرنٹ کی ناکامی درج ہے'),
                reason, t('Queue rendering of a new revision.', 'نئے ورژن کی تیاری قطار میں ڈالیں۔')].join(' · ')}
            onCancel={() => setConfirm(false)} onConfirm={() => void submit()}/>
    </AdminCard>;
}
