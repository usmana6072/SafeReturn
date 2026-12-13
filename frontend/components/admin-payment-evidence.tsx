'use client';

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AdminButton, AdminCard } from './admin-ui';
import { trapAdminDialogTab } from './admin-dialog-focus';
import { SafeReturnLoader } from './safereturn-loader';
import { PaymentReadError, readEvidence } from '../lib/admin-payments-client';
import type { Attempt, Evidence } from '../lib/admin-payments-contract';
import styles from './admin-management.module.css';

type Selection = { attemptId: string; file: Evidence; download: boolean };
type Result = { url: string; blob: Blob } | { status: number };

const PdfEvidencePreview = lazy(() => import('./admin-payment-pdf-preview').catch(() => ({
    default: ({ ur }: { ur: boolean }) =>
        <p role="alert">{ur ? 'اس پی ڈی ایف کا پیش منظر نہیں دکھایا جا سکا۔' : 'This PDF could not be previewed.'}</p>,
})));

const formats: Record<string, string> = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'application/pdf': 'PDF' };
function filename(file: Evidence) {
    const extension = file.content_type === 'image/jpeg' ? 'jpg' : formats[file.content_type]?.toLowerCase();
    return 'payment-evidence' + (extension ? '.' + extension : '');
}

export function PaymentEvidence({ orderId, attempts, ur, onDenied }: {
    orderId: string; attempts: Attempt[]; ur: boolean; onDenied: (error: PaymentReadError) => void;
}) {
    const t = (en: string, translation: string) => ur ? translation : en;
    const timestamp = new Intl.DateTimeFormat(ur ? 'ur-PK' : 'en-PK', {
        dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi',
    });
    const [selection, setSelection] = useState<Selection>();
    const selected = selection && attempts.some(attempt => attempt.attempt_id === selection.attemptId
        && attempt.evidence.some(file => file.id === selection.file.id)) ? selection : undefined;

    return <AdminCard className={styles.section}>
        <h2>{t('Payment Evidence', 'ادائیگی کا ثبوت')}</h2>
        {attempts.map(attempt => <section id={'payment-evidence-' + attempt.attempt_id} key={attempt.attempt_id} className={styles.stack}>
            {attempts.length > 1 && <h3>{t('Payment attempt', 'ادائیگی کی کوشش')} <bdi>{attempt.attempt_id}</bdi></h3>}
            {attempt.evidence.length ? <ul className={styles.evidenceFiles}>
                {attempt.evidence.map((file, index) => <li key={file.id} className={styles.evidenceFile}>
                    <div>
                        <strong>{t('Customer attachment', 'گاہک کی منسلک فائل')} {index + 1}</strong>
                        <p><bdi>{formats[file.content_type] ?? file.content_type} · {Math.ceil(file.bytes_size / 1024)} KB</bdi> · {t('Submitted', 'جمع کر دیا گیا')}</p>
                        {file.created_at && <time dateTime={file.created_at}>{timestamp.format(new Date(file.created_at))}</time>}
                    </div>
                    <div className={styles.actions}>
                        <AdminButton variant="outline"
                            onClick={() => setSelection({ attemptId: attempt.attempt_id, file, download: false })}>
                            {t('View evidence', 'ثبوت دیکھیں')}
                        </AdminButton>
                        <AdminButton variant="outline" onClick={() => setSelection({ attemptId: attempt.attempt_id, file, download: true })}>
                            {t('Download evidence', 'ثبوت ڈاؤن لوڈ کریں')}
                        </AdminButton>
                    </div>
                </li>)}
            </ul> : !attempt.evidence_unavailable && <p>{t('No evidence submitted for this payment attempt.', 'اس ادائیگی کی کوشش کے لیے کوئی ثبوت جمع نہیں ہوا۔')}</p>}
            {attempt.evidence_unavailable && <p>{attempt.evidence.length
                ? t('Some submitted attachments are no longer available.', 'کچھ جمع شدہ فائلیں اب دستیاب نہیں۔')
                : t('Evidence was submitted but is no longer available.', 'ثبوت جمع کیا گیا تھا لیکن اب دستیاب نہیں۔')}</p>}
        </section>)}
        {selected && <EvidenceViewer key={selected.file.id} selection={selected} orderId={orderId} ur={ur}
            onClose={() => setSelection(undefined)} onDenied={onDenied}/>}
    </AdminCard>;
}

function EvidenceViewer({ selection: { file, attemptId, download }, orderId, ur, onClose, onDenied }: {
    selection: Selection; orderId: string; ur: boolean; onClose: () => void; onDenied: (error: PaymentReadError) => void;
}) {
    const t = (en: string, translation: string) => ur ? translation : en;
    const dialog = useRef<HTMLDialogElement>(null);
    const image = useRef<HTMLImageElement>(null);
    const downloadLink = useRef<HTMLAnchorElement>(null);
    const autoDownload = useRef(download);
    const [result, setResult] = useState<Result>();
    const [retry, setRetry] = useState(0);
    const [width, setWidth] = useState<number>();
    const [naturalWidth, setNaturalWidth] = useState(0);
    const previewable = file.content_type === 'image/png' || file.content_type === 'image/jpeg';
    const status = result && 'status' in result ? result.status : undefined;
    const attachment = result && 'url' in result ? result : undefined;
    const url = attachment?.url;

    useEffect(() => {
        const panel = dialog.current;
        if (!panel) return;
        const trigger = document.activeElement;
        panel.showModal();
        return () => {
            panel.close();
            if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
        };
    }, []);
    useEffect(() => {
        function dismiss() { dialog.current?.close(); }
        function hide() { if (document.hidden) dismiss(); }
        document.addEventListener('visibilitychange', hide);
        window.addEventListener('pagehide', dismiss);
        return () => {
            document.removeEventListener('visibilitychange', hide);
            window.removeEventListener('pagehide', dismiss);
        };
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        let objectUrl: string | undefined;
        readEvidence(file, orderId, attemptId, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
            .then(blob => {
                if (controller.signal.aborted) return;
                objectUrl = URL.createObjectURL(blob);
                setResult({ url: objectUrl, blob });
            }).catch(error => {
                if (controller.signal.aborted) return;
                if (error instanceof PaymentReadError && (error.status === 401 || error.status === 403)) onDenied(error);
                else setResult({ status: error instanceof PaymentReadError ? error.status : 503 });
            });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [file, orderId, attemptId, retry, onDenied]);
    useEffect(() => {
        if (url && autoDownload.current && dialog.current?.open) {
            autoDownload.current = false;
            downloadLink.current?.click();
        }
    }, [url]);

    function zoom(factor: number) {
        const fit = image.current?.getBoundingClientRect().width ?? naturalWidth;
        setWidth(current => Math.min(naturalWidth * 3, Math.max(24, (current ?? fit) * factor)));
    }

    function reload() {
        setResult(undefined);
        setWidth(undefined);
        setNaturalWidth(0);
        setRetry(value => value + 1);
    }

    return <dialog ref={dialog} className={styles.evidence} aria-labelledby="payment-evidence-heading"
        onKeyDown={trapAdminDialogTab} onClose={() => { if (!dialog.current?.open) onClose(); }}
        onCancel={event => { event.preventDefault(); onClose(); }}>
        <div className={styles.section}>
            <div className={styles.actions}>
                <h2 id="payment-evidence-heading">{t('Private payment evidence', 'ادائیگی کا نجی ثبوت')}</h2>
                <AdminButton variant="outline" onClick={onClose}>{t('Close evidence', 'ثبوت بند کریں')}</AdminButton>
            </div>
            {!result && <SafeReturnLoader variant="section" ur={ur} message={t('Loading payment evidence…', 'ادائیگی کا ثبوت لوڈ ہو رہا ہے…')}/>}
            {status && <>
                <p role="alert">{status === 422
                    ? t('Evidence integrity validation failed. The file could not be verified.', 'ثبوت کی سالمیت کی جانچ ناکام ہو گئی۔ فائل کی تصدیق نہیں ہو سکی۔')
                    : status === 404
                        ? t('This submitted attachment is currently unavailable.', 'یہ جمع شدہ فائل فی الحال دستیاب نہیں۔')
                        : status === 429
                            ? t('Too many requests. Wait a moment, then retry.', 'بہت زیادہ درخواستیں ہو گئیں۔ کچھ دیر بعد دوبارہ کوشش کریں۔')
                            : t('Payment evidence could not be retrieved. Try again.', 'ادائیگی کا ثبوت حاصل نہیں ہو سکا۔ دوبارہ کوشش کریں۔')}</p>
                {status !== 422 && <AdminButton variant="outline" onClick={reload}>{t('Retry evidence', 'ثبوت دوبارہ لوڈ کریں')}</AdminButton>}
            </>}
            {url && <>
                <div className={styles.actions}>
                    {previewable && <>
                        <AdminButton variant="outline" disabled={!naturalWidth} onClick={() => setWidth(naturalWidth)}>{t('View full size', 'اصل سائز میں دیکھیں')}</AdminButton>
                        <AdminButton variant="outline" disabled={!naturalWidth} onClick={() => zoom(1.25)}>{t('Zoom in', 'بڑا کریں')}</AdminButton>
                        <AdminButton variant="outline" disabled={!naturalWidth} onClick={() => zoom(0.8)}>{t('Zoom out', 'چھوٹا کریں')}</AdminButton>
                        <AdminButton variant="outline" disabled={!width} onClick={() => setWidth(undefined)}>{t('Reset zoom', 'زوم بحال کریں')}</AdminButton>
                    </>}
                    <a ref={downloadLink} className={styles.link} href={url} download={filename(file)}>{t('Download evidence', 'ثبوت ڈاؤن لوڈ کریں')}</a>
                </div>
                {previewable ? <div className={styles.evidenceViewport} dir="ltr" tabIndex={0}
                    role="region" aria-label={t('Scrollable receipt preview', 'اسکرول کے ساتھ رسید کا پیش منظر')}>
                    <img ref={image} src={url} alt={t('Payment receipt submitted by the customer', 'گاہک کی جمع کردہ ادائیگی کی رسید')}
                        referrerPolicy="no-referrer" onLoad={event => setNaturalWidth(event.currentTarget.naturalWidth)}
                        onError={() => setResult({ status: 422 })}
                        style={width ? { inlineSize: width, maxInlineSize: 'none', maxBlockSize: 'none' } : undefined}/>
                </div> : !download && attachment && <Suspense fallback={<SafeReturnLoader variant="section" ur={ur}
                    message={t('Loading PDF preview…', 'پی ڈی ایف کا پیش منظر لوڈ ہو رہا ہے…')}/>}>
                    <PdfEvidencePreview blob={attachment.blob} ur={ur}/>
                </Suspense>}
            </>}
        </div>
    </dialog>;
}
