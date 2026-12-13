'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AdminButton, AdminCard, AdminEmptyState, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { ManagementMetrics, ManagementPager, ManagementStatus, ManagementTable } from './admin-management';
import { AdminPhysicalQA } from './admin-physical-qa';
import { RestartPrintJobButton } from './restart-print-job-button';
import { useAdminRole } from './admin-shell';
import { printRead, PrintMetadataError } from '../lib/admin-print-jobs-client';
import { states, fulfillmentStates, orderStates, paymentStates, type Artifact, type Counts, type Detail, type JobPage } from '../lib/admin-print-jobs-contract';
import { orderStatus } from '../lib/order-status';
import { applyProductionFilters, productionBound, ProductionFeedback, productionText, productionTimestamp, useProductionPage } from './admin-production';
import styles from './admin-management.module.css';
import production from './admin-production.module.css';

const labels = {
    queued: ['Waiting for worker', 'کارکن کا انتظار'], rendering: ['Rendering PDF', 'پی ڈی ایف تیار ہو رہی ہے'],
    ready: ['PDF ready', 'پی ڈی ایف تیار'], downloaded: ['PDF downloaded', 'پی ڈی ایف ڈاؤن لوڈ ہو گئی'],
    qa_passed: ['Physical QA passed', 'عملی جانچ کامیاب'], failed: ['Failed', 'ناکام'],
    superseded: ['Superseded', 'نئے ورژن سے تبدیل'], deleted: ['Deleted', 'حذف شدہ'],
} as const;
const active = (state?: string) => state === 'queued' || state === 'rendering';
const available = (state: string) => ['ready', 'downloaded', 'qa_passed'].includes(state);

function printLabel(status: string, ur: boolean) {
    return labels[status as keyof typeof labels]?.[ur ? 1 : 0] ?? orderStatus(status, ur);
}
function PrintBadge({ value, ur }: { value: string; ur: boolean }) {
    return <AdminStatusBadge label={printLabel(value, ur)} ur={ur} variant={value === 'failed' ? 'danger'
        : value === 'qa_passed' || value === 'ready' || value === 'downloaded' ? 'success'
        : active(value) ? 'info' : 'neutral'}/>;
}
function printList(q: URLSearchParams, signal: AbortSignal) {
    return printRead('jobs', { query: q, signal }) as Promise<JobPage>;
}

function PrintDirectory({ ur, initialOrderId }: { ur: boolean; initialOrderId?: string }) {
    const params = useSearchParams();
    const search = params.toString();
    const t = productionText(ur);
    const [showFilters, setShowFilters] = useState(false);
    const filters = new URLSearchParams({ commerce_model: 'single_qr' });
    if (initialOrderId) filters.set('order_id', initialOrderId);
    for (const key of ['job_id','order_number','job_status','order_status','payment_status','fulfillment_status']) {
        const value = params.get(key);
        if (value) filters.set(key, value);
    }
    if (params.get('from')) filters.set('created_from', productionBound(params.get('from')!));
    if (params.get('through')) filters.set('created_before', productionBound(params.get('through')!, true));
    const countKey = filters.toString();
    filters.set('sort', params.get('sort') ?? 'newest');
    const page = useProductionPage(filters.toString(), printList);
    const [countResult, setCountResult] = useState<{ key: string; value?: Counts }>();
    const [countRefresh, setCountRefresh] = useState(0);
    useEffect(() => {
        const abort = new AbortController();
        (printRead('counts', { query: new URLSearchParams(countKey), signal: abort.signal }) as Promise<Counts>)
            .then(value => { if (!abort.signal.aborted) setCountResult({ key: countKey, value }); })
            .catch(() => { if (!abort.signal.aborted) setCountResult({ key: countKey }); });
        return () => abort.abort();
    }, [countKey, countRefresh]);
    const counts = countResult?.key === countKey ? countResult.value : undefined;
    const metrics = [
        [t('Matching jobs', 'مماثل کام'), counts?.matching_jobs],
        [t('Waiting for worker', 'کارکن کا انتظار'), counts?.by_job_status.queued],
        [t('Rendering PDF', 'پی ڈی ایف کی تیاری'), counts?.by_job_status.rendering],
        [t('Failed', 'ناکام'), counts?.by_job_status.failed],
    ] as const;
    const columns = [t('Order', 'آرڈر'), t('Revision', 'ورژن'), t('Job status', 'کام کی حالت'), t('Created', 'بنانے کی تاریخ'),
        t('Attempts', 'کوششیں'), t('Fulfillment', 'تکمیل'), t('Action', 'کارروائی')];
    const scoped = initialOrderId ? new URLSearchParams({ orderId: initialOrderId }) : undefined;
    return <>
        <AdminPageHeader title={t('Print Jobs', 'پرنٹ کے کام')}
            description={t('Track single QR print production, artwork files, and physical inspection.', 'سنگل QR پرنٹ کی تیاری، فائلیں اور عملی جانچ دیکھیں۔')}
            actions={initialOrderId && <Link className={styles.link} href="/admin/print-jobs" prefetch={false}>{t('All print jobs', 'تمام پرنٹ کے کام')}</Link>}/>
        <ManagementMetrics items={metrics.map(([label, count]) => ({ label, value: count
            ? new Intl.NumberFormat(ur ? 'ur-PK' : 'en-PK').format(count.value) + (count.is_exact ? '' : '+') : '—' }))}/>
        {countResult?.key === countKey && !counts && <p role="status">{t('Print statistics are unavailable.', 'پرنٹ کے اعداد دستیاب نہیں۔')}</p>}
        <AdminCard className={styles.section}>
            <h2>{initialOrderId ? t('Order revisions', 'آرڈر کے پرنٹ ورژن') : t('Production directory', 'پرنٹ ریکارڈ')}</h2>
            <form key={search} className={styles.toolbar} onSubmit={event => {
                event.preventDefault();
                applyProductionFilters('/admin/print-jobs', new FormData(event.currentTarget), scoped);
            }}>
                <label className={styles.field}>{t('Exact order number', 'درست آرڈر نمبر')}
                    <input name="order_number" maxLength={40} dir="ltr" defaultValue={params.get('order_number') ?? ''}/>
                </label>
                <AdminButton className={styles.mobileFilters} variant="outline" aria-expanded={showFilters}
                    aria-controls="print-filters" onClick={() => setShowFilters(value => !value)}>{t('More filters', 'مزید فلٹر')}</AdminButton>
                <div id="print-filters" className={styles.advancedFields} data-open={showFilters}>
                <label className={styles.field}>{t('Job UUID', 'کام کی شناخت')}
                    <input name="job_id" maxLength={36} dir="ltr" defaultValue={params.get('job_id') ?? ''}/>
                </label>
                {([
                    ['job_status', t('Job status', 'کام کی حالت'), states],
                    ['order_status', t('Order status', 'آرڈر کی حالت'), orderStates],
                    ['payment_status', t('Payment status', 'ادائیگی کی حالت'), paymentStates],
                    ['fulfillment_status', t('Fulfillment status', 'تکمیل کی حالت'), fulfillmentStates],
                ] as const).map(([name, label, options]) => <label className={styles.field} key={name}>{label}
                    <select name={name} aria-label={label} defaultValue={params.get(name) ?? ''}>
                        <option value="">{t('Any', 'کوئی بھی')}</option>
                        {options.map(value => <option value={value} key={value}>{name === 'job_status' ? printLabel(value, ur) : orderStatus(value, ur)}</option>)}
                    </select>
                </label>)}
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
                <AdminButton variant="outline" onClick={() => applyProductionFilters('/admin/print-jobs', new FormData(), scoped)}>{t('Reset filters', 'فلٹر صاف کریں')}</AdminButton>
                <AdminButton variant="outline" onClick={() => { page.refresh(); setCountRefresh(count => count + 1); }}>{t('Refresh print jobs', 'پرنٹ کے کام تازہ کریں')}</AdminButton>
            </form>
            <ProductionFeedback {...page} t={t}/>
            {page.data && (page.data.items.length ? <ManagementTable label={t('Print jobs table', 'پرنٹ کے کاموں کی جدول')} columns={columns}>
                {page.data.items.map(job => <tr role="row" key={job.job_id}>
                    <td role="cell" data-label={columns[0]}><bdi>{job.order_number}</bdi></td>
                    <td role="cell" data-label={columns[1]}><bdi>{job.job_revision}</bdi></td>
                    <td role="cell" data-label={columns[2]}><PrintBadge value={job.job_status} ur={ur}/></td>
                    <td role="cell" data-label={columns[3]}><bdi>{productionTimestamp(job.created_at, ur)}</bdi></td>
                    <td role="cell" data-label={columns[4]}><bdi>{job.attempt_count}</bdi></td>
                    <td role="cell" data-label={columns[5]}><ManagementStatus value={job.fulfillment_status} ur={ur}/></td>
                    <td role="cell" data-label={columns[6]}><Link className={styles.link} prefetch={false} href={'/admin/print-jobs/' + job.job_id}
                        aria-label={t('Open job for', 'اس آرڈر کا کام کھولیں') + ' ' + job.order_number + ' · ' + job.job_revision}>
                        {t('Open job', 'کام کھولیں')}</Link></td>
                </tr>)}
            </ManagementTable> : <AdminEmptyState ur={ur} title={t('No matching print jobs', 'کوئی مماثل پرنٹ کام نہیں')}
                description={t('Try a different filter or order number.', 'دوسرا فلٹر یا آرڈر نمبر آزمائیں۔')}/>)}
            {page.data && <ManagementPager count={page.data.items.length} busy={page.busy} next={page.next} previous={page.previous} ur={ur}/>}
        </AdminCard>
    </>;
}

function PrintDetail({ jobId, ur, capabilities }: { jobId: string; ur: boolean; capabilities: readonly string[] }) {
    const t = productionText(ur);
    const [detail, setDetail] = useState<Detail>();
    const [readFailed, setReadFailed] = useState(false);
    const [version, setVersion] = useState(0);
    const [historyVersion, setHistoryVersion] = useState(0);
    const [inspection, setInspection] = useState<{ approved: boolean; reason: string }>();
    const [download, setDownload] = useState<{ id: string; url?: string; error?: number }>();
    const [downloading, setDownloading] = useState('');
    const downloadingRef = useRef<AbortController | null>(null);
    const urlRef = useRef<string | null>(null);
    useEffect(() => () => { downloadingRef.current?.abort(); if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
    useEffect(() => {
        let timer: number | undefined;
        let request: AbortController | undefined;
        let disposed = false;
        let monitor = false;
        let interval = 5000;
        function schedule() {
            window.clearTimeout(timer);
            if (!disposed && monitor && !document.hidden) timer = window.setTimeout(() => void read(), interval);
        }
        async function read() {
            if (disposed || request) return;
            const controller = new AbortController();
            request = controller;
            try {
                const item = await printRead('detail', { id: jobId, signal: controller.signal }) as Detail;
                if (disposed || controller.signal.aborted) return;
                setDetail(item);
                setReadFailed(false);
                monitor = active(item.status);
                interval = 5000;
            } catch (error) {
                if (disposed || controller.signal.aborted) return;
                setReadFailed(true);
                if (error instanceof PrintMetadataError && [401,403,404,422].includes(error.status)) {
                    monitor = false;
                    setDetail(undefined);
                } else interval = Math.min(30000, interval * 2);
            } finally {
                request = undefined;
                schedule();
            }
        }
        function visible() {
            if (document.hidden) window.clearTimeout(timer);
            else if (monitor) { window.clearTimeout(timer); void read(); }
        }
        document.addEventListener('visibilitychange', visible);
        void read();
        return () => {
            disposed = true;
            window.clearTimeout(timer);
            request?.abort();
            document.removeEventListener('visibilitychange', visible);
        };
    }, [jobId, version]);

    async function downloadPdf(artifact: Artifact) {
        if (downloadingRef.current) return;
        const abort = new AbortController();
        downloadingRef.current = abort;
        setDownloading(artifact.id);
        setDownload(undefined);
        if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
        let status = 503;
        try {
            const response = await fetch('/admin/print-jobs/download-api?' + new URLSearchParams({ job: jobId, artifact: artifact.id }),
                { method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(35000)]) });
            if (!response.ok) { status = response.status; throw Error(); }
            if (response.headers.get('content-type')?.split(';')[0].trim() !== 'application/pdf') throw Error();
            const file = await response.blob();
            if (abort.signal.aborted) return;
            if (file.size !== artifact.size_bytes) throw Error();
            const url = URL.createObjectURL(file);
            urlRef.current = url;
            const link = document.createElement('a');
            link.href = url;
            link.download = 'SR-print.pdf';
            document.body.append(link);
            try { link.click(); } finally { link.remove(); }
            setDownload({ id: artifact.id, url });
            setVersion(count => count + 1);
        } catch {
            if (!abort.signal.aborted) setDownload({ id: artifact.id, error: status });
        } finally {
            if (downloadingRef.current === abort) { downloadingRef.current = null; setDownloading(''); }
        }
    }

    const printPdf = detail?.artifacts.find(file => file.format === 'pdf' && !file.deleted_at
        && (!file.retention_until || Date.parse(file.retention_until) > Date.now()));
    return <>
        <AdminPageHeader title={t('Print Job Details', 'پرنٹ کے کام کی تفصیل')}
            description={detail?.order_number}
            actions={<Link className={styles.link} href="/admin/print-jobs" prefetch={false}>{t('Back to print jobs', 'پرنٹ کے کاموں پر واپس')}</Link>}/>
        {!detail && !readFailed && <SafeReturnLoader variant="section" ur={ur} message={t('Loading print job…', 'پرنٹ کام لوڈ ہو رہا ہے…')}/>}
        {readFailed && <p className={styles.notice} role="alert">{t('The latest job status could not be loaded.', 'پرنٹ کام کی تازہ حالت دستیاب نہیں۔')}</p>}
        <div className={styles.actions}><AdminButton variant="outline" onClick={() => setVersion(count => count + 1)}>{t('Refresh Print Job', 'پرنٹ کام تازہ کریں')}</AdminButton>
            {active(detail?.status) && <span className={production.activeStatus} role="status">{t('Monitoring current status', 'موجودہ حالت کی نگرانی جاری ہے')}</span>}
        </div>
        {inspection && <p className={styles.notice} role="status">{inspection.approved
            ? t('Physical inspection passed.', 'عملی جانچ کامیاب ہو گئی۔')
            : t('Failed inspection recorded for this revision.', 'اس ورژن کی ناکام جانچ درج ہو گئی۔')} <bdi>{inspection.reason}</bdi></p>}
        {detail && <><div className={styles.columns}>
            <AdminCard className={styles.section}>
                <h2>{t('Production record', 'پرنٹ ریکارڈ')}</h2>
                <div><PrintBadge value={detail.status} ur={ur}/></div>
                <dl className={styles.facts}>
                    <div><dt>{t('Job ID', 'کام کی شناخت')}</dt><dd className={production.identifier}><bdi>{detail.id}</bdi></dd></div>
                    <div><dt>{t('Revision', 'ورژن')}</dt><dd><bdi>{detail.job_revision}</bdi></dd></div>
                    <div><dt>{t('Created', 'بنانے کی تاریخ')}</dt><dd><bdi>{productionTimestamp(detail.created_at ?? null, ur)}</bdi></dd></div>
                    <div><dt>{t('Attempts', 'کوششیں')}</dt><dd><bdi>{detail.attempt_count}</bdi></dd></div>
                    <div><dt>{t('Template fingerprint', 'ٹیمپلیٹ فنگر پرنٹ')}</dt><dd className={production.identifier}><bdi>{detail.template_fingerprint}</bdi></dd></div>
                    {detail.failure_category && <div><dt>{t('Recorded failure', 'درج ناکامی')}</dt><dd>{detail.failure_category === 'PHYSICAL_QA_FAILED'
                        ? t('Physical QA failed', 'عملی جانچ ناکام') : t('Print failure recorded', 'پرنٹ کی ناکامی درج ہے')}</dd></div>}
                </dl>
                <div className={production.linkRow}>
                    {capabilities.includes('orders.read') && <Link className={styles.link} prefetch={false} href={'/admin/orders/' + detail.order_id}>{t('Order details', 'آرڈر کی تفصیل')}</Link>}
                    {detail.is_latest && printPdf && detail.typed_order && available(detail.status) &&
                        <a className={styles.link} href="#physical-qa">{t('Physical QA', 'عملی جانچ')}</a>}
                    {capabilities.includes('fulfillment.manage') && detail.typed_order && detail.is_latest && detail.status === 'qa_passed' &&
                        <Link className={styles.link} prefetch={false} href={'/admin/orders/' + detail.order_id + '/shipment'}>{t('Shipment and readiness', 'ترسیل اور اہلیت')}</Link>}
                </div>
            </AdminCard>
            <AdminCard className={styles.section}>
                <h2>{t('PDF artifacts', 'پی ڈی ایف فائلیں')}</h2>
                {!detail.artifacts.length && <p>{t('No artifacts recorded for this revision.', 'اس ورژن کی کوئی فائل درج نہیں۔')}</p>}
                {detail.artifacts.map(artifact => {
                    const expired = !!artifact.retention_until && Date.parse(artifact.retention_until) <= Date.now();
                    const eligible = detail.typed_order && available(detail.status) && artifact.format === 'pdf' && !artifact.deleted_at && !expired;
                    const result = download?.id === artifact.id ? download : undefined;
                    return <div className={production.file} key={artifact.id}>
                        <p><strong><bdi>{artifact.format.toUpperCase()}</bdi></strong> · <bdi>{new Intl.NumberFormat(ur ? 'ur-PK' : 'en-PK', {
                            style: 'unit', unit: 'kilobyte', maximumFractionDigits: 1,
                        }).format(artifact.size_bytes / 1024)}</bdi></p>
                        <p className={production.identifier}>SHA-256 <bdi>{artifact.sha256_hex}</bdi></p>
                        {artifact.deleted_at ? <p>{t('Deleted', 'حذف شدہ')} · <bdi>{productionTimestamp(artifact.deleted_at, ur)}</bdi></p>
                            : expired ? <p>{t('Artifact expired', 'فائل کی میعاد ختم')}</p> : null}
                        {eligible && <div className={styles.actions}><AdminButton loading={downloading === artifact.id} disabled={Boolean(downloading)}
                            onClick={() => void downloadPdf(artifact)}>{downloading === artifact.id ? t('Downloading…', 'ڈاؤن لوڈ ہو رہی ہے…') : t('Download PDF', 'پی ڈی ایف ڈاؤن لوڈ کریں')}</AdminButton>
                            {result?.url && <a className={styles.link} href={result.url} download="SR-print.pdf">{t('Save PDF', 'پی ڈی ایف محفوظ کریں')}</a>}</div>}
                        {result?.error && <p role="alert">{[404,409,410].includes(result.error)
                            ? t('This print file is no longer available. Refresh the job.', 'یہ پرنٹ فائل اب دستیاب نہیں۔ کام تازہ کریں۔')
                            : t('The print file could not be downloaded. Try again.', 'پرنٹ فائل ڈاؤن لوڈ نہیں ہو سکی۔ دوبارہ کوشش کریں۔')}</p>}
                    </div>;
                })}
            </AdminCard>
        </div>
        <RestartPrintJobButton detail={detail} latest={detail.is_latest === true} orderNumber={detail.order_number} ur={ur}
            onQueued={() => { setVersion(count => count + 1); setHistoryVersion(count => count + 1); }}/>
        {detail.typed_order && detail.is_latest && printPdf && available(detail.status) &&
            <AdminPhysicalQA key={printPdf.sha256_hex} detail={detail} ur={ur} orderNumber={detail.order_number}
                onRecorded={(approved, reason) => {
                    setInspection({ approved, reason });
                    setVersion(count => count + 1);
                    setHistoryVersion(count => count + 1);
                }}/>}
        <RevisionHistory key={detail.order_id + ':' + historyVersion} detail={detail} ur={ur}/>
        </>}
    </>;
}

function RevisionHistory({ detail, ur }: { detail: Detail; ur: boolean }) {
    const t = productionText(ur);
    const query = new URLSearchParams({ commerce_model: 'single_qr', order_id: detail.order_id, sort: 'newest', limit: '10' });
    const page = useProductionPage(query.toString(), printList);
    const columns = [t('Revision', 'ورژن'), t('Status', 'حالت'), t('Created', 'بنانے کی تاریخ')];
    return <AdminCard className={styles.section}>
        <h2>{t('Revision history', 'ورژن کی تاریخ')}</h2>
        <ProductionFeedback {...page} t={t}/>
        {page.data && <><ManagementTable label={t('Print revision history', 'پرنٹ ورژن کی تاریخ')} columns={columns}>
            {page.data.items.map(job => <tr role="row" key={job.job_id}>
                <td role="cell" data-label={columns[0]}><Link className={styles.link} href={'/admin/print-jobs/' + job.job_id} prefetch={false}
                    aria-current={job.job_id === detail.id ? 'page' : undefined}>
                    {t('Revision', 'ورژن')} <bdi>{job.job_revision}</bdi></Link></td>
                <td role="cell" data-label={columns[1]}><PrintBadge value={job.job_status} ur={ur}/></td>
                <td role="cell" data-label={columns[2]}><bdi>{productionTimestamp(job.created_at, ur)}</bdi></td>
            </tr>)}
        </ManagementTable><ManagementPager count={page.data.items.length} busy={page.busy} next={page.next} previous={page.previous} ur={ur}/></>}
    </AdminCard>;
}

export function AdminPrintJobs({ jobId, initialOrderId, ur = false, capabilities = [] }: {
    jobId?: string; initialOrderId?: string; ur?: boolean; capabilities?: readonly string[]; liveConsoleAvailable?: boolean;
}) {
    const { authenticatedRoles } = useAdminRole();
    if (!authenticatedRoles.includes('operations')) return <p role="alert">{ur ? 'پرنٹ تک رسائی کی اجازت درکار ہے۔' : 'Operations permission is required for print jobs.'}</p>;
    return <AdminPageContainer>{jobId ? <PrintDetail key={jobId} jobId={jobId} ur={ur} capabilities={capabilities}/>
        : <PrintDirectory ur={ur} initialOrderId={initialOrderId}/>}</AdminPageContainer>;
}
