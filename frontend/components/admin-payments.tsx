'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AdminButton, AdminCard, AdminEmptyState, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { AdminConfirmDialog } from './admin-confirm-dialog';
import { trapAdminDialogTab } from './admin-dialog-focus';
import { ManagementMetrics, ManagementPager, ManagementStatus, ManagementTable, managementDate } from './admin-management';
import { useAdminRole } from './admin-shell';
import { IndependentFinance } from './independent-finance';
import { fetchMetadata, historicalAmount, type MetadataPage } from '../lib/admin-order-metadata';
import { PaymentReadError, readAttempts, readEvidence, paymentReadError, reviewPayment } from '../lib/admin-payments-client';
import type { Attempt, Evidence } from '../lib/admin-payments-contract';
import { dashboardPeriods, parseSingleQrDashboard, type DashboardPeriod, type SingleQrDashboardData } from '../lib/admin-single-qr-dashboard';
import { workflowRequest, type OrderSummary } from '../lib/fulfillment-workflow';
import styles from './admin-management.module.css';

const categories = ['review', 'awaiting_transfer', 'proof_submitted', 'verified', 'rejected', 'all'] as const;
type Category = typeof categories[number];
type Translate = (en: string, ur: string) => string;

function paymentError(error: unknown, ur: boolean) {
    if (!ur) return paymentReadError(error);
    const status = error instanceof PaymentReadError ? error.status : 503;
    const code = error instanceof PaymentReadError ? error.code : '';
    const messages: Record<string, string> = {
        SETTLEMENT_MISMATCH: 'بینک میں وصول شدہ رقم یا کرنسی ادائیگی سے مطابقت نہیں رکھتی۔',
        BANK_VERIFICATION_REQUIRED: 'بینک میں رقم کی تصدیق کریں اور درست حوالہ درج کریں۔',
        PAYMENT_EVIDENCE_REQUIRED: 'منظوری سے پہلے گاہک کو ادائیگی کا ثبوت دینا ہوگا۔',
        PAYMENT_CLOSED: 'فیصلہ پہلے درج ہو چکا ہے۔ ریکارڈ تازہ کریں۔',
        PAYMENT_CONFLICT: 'ادائیگی موجودہ ریکارڈ سے متصادم ہے۔ بینک کا حوالہ چیک کریں۔',
        ORDER_RECONCILIATION_REQUIRED: 'منظوری سے پہلے آرڈر کا حساب ملانا ضروری ہے۔',
        RESERVATION_RECONCILIATION_REQUIRED: 'منظوری سے پہلے آرڈر کی بکنگ کا حساب ملانا ضروری ہے۔',
    };
    return messages[code ?? ''] ?? ({
        401: 'دوبارہ سائن ان کریں۔', 403: 'مالیاتی اجازت اور دو مرحلہ تصدیق ضروری ہے۔',
        404: 'ریکارڈ دستیاب نہیں۔', 422: 'درج معلومات یا ثبوت درست نہیں۔', 429: 'کچھ دیر بعد دوبارہ کوشش کریں۔',
    } as Record<number,string>)[status] ?? 'ادائیگی یا ثبوت دستیاب نہیں۔';
}
function FinanceMetrics({ ur, roles, t }: { ur: boolean; roles: string[]; t: Translate }) {
    const [period, setPeriod] = useState<DashboardPeriod>('30d');
    const [result, setResult] = useState<{ period: DashboardPeriod; finance?: SingleQrDashboardData['finance'] }>();
    const scope = roles.includes('operations') ? 'full' : 'finance';
    useEffect(() => {
        const controller = new AbortController();
        fetch('/admin/dashboard/single-qr?period=' + period, { cache: 'no-store', redirect: 'error',
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) })
            .then(async response => {
                if (!response.ok) throw Error();
                return parseSingleQrDashboard(await response.json(), period,
                    scope === 'full' ? ['sales','recent','finance','production'] : ['sales','recent','finance']).finance;
            }).then(finance => { if (!controller.signal.aborted) setResult({ period, finance }); })
            .catch(() => { if (!controller.signal.aborted) setResult({ period }); });
        return () => controller.abort();
    }, [period, scope]);
    const projected = result?.period === period ? result : undefined;
    const finance = projected?.finance;
    const state = projected ? t('Unavailable', 'دستیاب نہیں') : t('Loading…', 'لوڈ ہو رہا ہے…');
    const count = finance?.awaiting_review;
    return <div className={styles.stack}>
        <label className={styles.field + ' ' + styles.period}>{t('Verified payment reporting period', 'تصدیق شدہ ادائیگی کی مدت')}
            <select value={period} onChange={event => setPeriod(event.target.value as DashboardPeriod)}>
                {dashboardPeriods.map((value, index) => <option key={value} value={value}>
                    {[t('Today', 'آج'), t('Last 7 days', 'گزشتہ ۷ دن'), t('Last 30 days', 'گزشتہ ۳۰ دن'), t('Last 90 days', 'گزشتہ ۹۰ دن')][index]}
                </option>)}
            </select>
        </label>
        <ManagementMetrics items={[
            { label: t('Verified payments · selected period', 'تصدیق شدہ ادائیگیاں · منتخب مدت'), value: finance ? 'PKR ' + finance.verified_amount : state },
            { label: t('Orders requiring review · current', 'جائزہ درکار آرڈرز · موجودہ'), value: count ? new Intl.NumberFormat(ur ? 'ur-PK' : 'en-PK').format(count.value) + (count.is_exact ? '' : '+') : state },
        ]}/>
    </div>;
}

function PaymentQueue({ ur, t }: { ur: boolean; t: Translate }) {
    const params = useSearchParams();
    const rawCategory = params.get('queue');
    const category = categories.find(value => value === rawCategory) ?? 'review';
    const number = params.get('order_number') ?? '';
    const [paging, setPaging] = useState<{ category: Category; number: string; cursors: string[] }>({ category, number, cursors: [] });
    const [reload, setReload] = useState(0);
    const [result, setResult] = useState<{ key: string; page?: MetadataPage }>();
    const cursors = paging.category === category && paging.number === number ? paging.cursors : [];
    const cursor = cursors.at(-1);
    const key = JSON.stringify([category, number, cursor, reload]);
    useEffect(() => {
        const controller = new AbortController();
        const q = new URLSearchParams({ model: 'single_qr' });
        if (category === 'review') q.set('review', 'required');
        else if (category !== 'all') q.set('payment_status', category);
        if (category === 'awaiting_transfer') q.set('order_status', 'placed');
        if (number) q.set('order_number', number);
        if (cursor) q.set('cursor', cursor);
        fetchMetadata(q, controller.signal).then(page => {
            if (!controller.signal.aborted) setResult({ page, key });
        }).catch(() => {
            if (!controller.signal.aborted) setResult({ key });
        });
        return () => controller.abort();
    }, [category, number, cursor, key]);
    const page = result?.key === key ? result.page : undefined;
    const pending = result?.key !== key;
    const labels = [t('Requires review', 'جائزہ درکار'), t('Awaiting transfer', 'منتقلی کا انتظار'),
        t('Proof submitted', 'ثبوت جمع ہے'), t('Verified', 'تصدیق شدہ'), t('Rejected', 'مسترد'), t('All orders', 'تمام آرڈرز')];
    const columns = [t('Order number', 'آرڈر نمبر'), t('Created', 'بنانے کی تاریخ'),
        t('Payment status', 'ادائیگی کی حالت'), t('Order total', 'آرڈر کی کل رقم'), t('Actions', 'کارروائیاں')];
    function change(view: Category, search: string) {
        const next = new URLSearchParams(params);
        if (view === 'review') next.delete('queue');
        else next.set('queue', view);
        if (search) next.set('order_number', search);
        else next.delete('order_number');
        setPaging({ category: view, number: search, cursors: [] });
        window.history.pushState(null, '', '/admin/payments' + (next.size ? '?' + next : ''));
    }
    return <AdminCard className={styles.section}>
        <h2>{t('Payment review queue', 'ادائیگی کے جائزے کی قطار')}</h2>
        <div className={styles.tabs}>{categories.map((value, index) =>
            <AdminButton key={value} variant={category === value ? 'primary' : 'outline'} aria-pressed={category === value}
                onClick={() => change(value, number)}>{labels[index]}</AdminButton>)}</div>
        <form className={styles.toolbar} key={number} onSubmit={event => {
            event.preventDefault();
            const search = String(new FormData(event.currentTarget).get('number')).trim();
            change(search ? 'all' : category, search);
        }}>
            <label className={styles.field}>{t('Exact order number', 'درست آرڈر نمبر')}
                <input name="number" dir="ltr" defaultValue={number} maxLength={40}/>
            </label>
            <AdminButton type="submit">{t('Find payment by order', 'آرڈر کی ادائیگی تلاش کریں')}</AdminButton>
            {number && <AdminButton variant="outline" onClick={() => change('review', '')}>{t('Clear search', 'تلاش صاف کریں')}</AdminButton>}
            <AdminButton variant="outline" onClick={() => { setPaging({ category, number, cursors: [] }); setReload(reload + 1); }}>
                {t('Refresh payment queue', 'قطار تازہ کریں')}
            </AdminButton>
        </form>
        {pending && <SafeReturnLoader variant="section" ur={ur} message={t('Loading payment queue…', 'ادائیگی کی قطار لوڈ ہو رہی ہے…')}/>}
        {!pending && !page && <p role="alert" className={styles.notice}>{t('The single QR payment queue is unavailable.', 'سنگل QR ادائیگی کی قطار دستیاب نہیں۔')}</p>}
        {page && (page.items.length ? <ManagementTable label={t('Payment queue', 'ادائیگی کی قطار')} columns={columns}>
            {page.items.map(order => {
                const next = new URLSearchParams(params);
                next.set('orderId', order.order_id);
                return <tr role="row" key={order.order_id}>
                    <td role="cell" data-label={columns[0]}><strong><bdi>{order.order_number}</bdi></strong></td>
                    <td role="cell" data-label={columns[1]}><bdi>{managementDate(order.created_at, ur)}</bdi></td>
                    <td role="cell" data-label={columns[2]}><ManagementStatus value={order.payment_status} ur={ur}/></td>
                    <td role="cell" data-label={columns[3]} className={styles.money}><bdi>{historicalAmount(order)}</bdi></td>
                    <td role="cell" data-label={columns[4]}><Link className={styles.link} href={'/admin/payments?' + next} prefetch={false}
                        aria-label={t('View payment attempts for ', 'ادائیگی کی کوششیں دیکھیں ') + order.order_number}>
                        {t('View payment attempts', 'ادائیگی کی کوششیں دیکھیں')}</Link></td>
                </tr>;
            })}
        </ManagementTable> : <AdminEmptyState title={t('No matching payments', 'کوئی مماثل ادائیگی نہیں')}
            description={t('Try another status or order number.', 'دوسری حالت یا آرڈر نمبر آزمائیں۔')} ur={ur}/>)}
        {page && <ManagementPager count={page.items.length} busy={pending} ur={ur}
            previous={cursors.length ? () => setPaging({ category, number, cursors: cursors.slice(0, -1) }) : undefined}
            next={page.next_cursor ? () => setPaging({ category, number, cursors: [...cursors, page.next_cursor!] }) : undefined}/>}
    </AdminCard>;
}

const reviewable = (attempt: Attempt) => attempt.state === 'submitted' || attempt.state === 'under_review';
type ReviewForm = { attempt: Attempt; decision: 'verify' | 'reject'; bankVerified: boolean; reference: string; amount: string; reason: string };

function PaymentDetail({ orderId, attemptId, ur, canPrint, t }: {
    orderId: string; attemptId?: string; ur: boolean; canPrint: boolean; t: Translate;
}) {
    const params = new URLSearchParams(useSearchParams());
    params.delete('orderId');
    const [items, setItems] = useState<Attempt[]>();
    const [order, setOrder] = useState<OrderSummary>();
    const [reload, setReload] = useState(0);
    const [readError, setReadError] = useState('');
    const [review, setReview] = useState<ReviewForm>();
    const [confirm, setConfirm] = useState(false);
    const [sending, setSending] = useState(false);
    const [reviewError, setReviewError] = useState('');
    const [notice, setNotice] = useState('');
    const transaction = useRef<{ signature: string; key: string } | null>(null);
    const submitting = useRef(false);
    const [ambiguous, setAmbiguous] = useState(false);
    const [evidence, setEvidence] = useState<Evidence>();
    const [preview, setPreview] = useState<{ url?: string; failed?: boolean }>();
    const dialog = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
        readAttempts(orderId, signal).then(({ items }) => {
            if (!controller.signal.aborted) setItems(attemptId ? items.filter(item => item.attempt_id === attemptId) : items);
        }).catch(error => { if (!controller.signal.aborted) setReadError(paymentError(error, ur)); });
        workflowRequest<OrderSummary>('order', orderId, { signal }).then(value => {
            if (!controller.signal.aborted) setOrder(value);
        }).catch(() => {});
        return () => controller.abort();
    }, [orderId, attemptId, reload, ur]);

    useEffect(() => {
        if (!evidence || !dialog.current) return;
        const controller = new AbortController();
        const panel = dialog.current;
        const trigger = document.activeElement;
        let url: string | undefined;
        panel.showModal();
        readEvidence(evidence, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])).then(blob => {
            if (controller.signal.aborted) return;
            url = URL.createObjectURL(blob);
            setPreview({ url });
        }).catch(() => { if (!controller.signal.aborted) setPreview({ failed: true }); });
        return () => {
            controller.abort();
            if (url) URL.revokeObjectURL(url);
            panel.close();
            if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
        };
    }, [evidence]);

    function refresh() {
        setItems(undefined);
        setReadError('');
        setReload(value => value + 1);
    }
    function openReview(attempt: Attempt, decision: ReviewForm['decision']) {
        setReviewError('');
        setNotice('');
        setReview({ attempt, decision, bankVerified: false, reference: '', amount: '', reason: '' });
    }
    async function submit() {
        if (!review || submitting.current) return;
        const { attempt, decision } = review;
        const payload = decision === 'verify'
            ? { decision, reason: review.reason.trim(), bank_verified: review.bankVerified, bank_match_reference: review.reference.trim(),
                settled_amount: review.amount, settled_currency: attempt.currency_code }
            : { decision, reason: review.reason.trim() };
        const signature = JSON.stringify([attempt.attempt_id, payload]);
        if (transaction.current && transaction.current.signature !== signature) return;
        transaction.current ??= { signature, key: crypto.randomUUID() };
        submitting.current = true;
        setSending(true);
        setReviewError('');
        try {
            const result = await reviewPayment(attempt.attempt_id, payload, transaction.current.key);
            if (result.attempt_id !== attempt.attempt_id || result.order_id !== orderId ||
                result.state !== (decision === 'verify' ? 'verified' : 'rejected')) throw Error();
            transaction.current = null;
            setAmbiguous(false);
            setReview(undefined);
            setNotice(result.state === 'verified' ? t('Bank payment verified.', 'بینک ادائیگی کی تصدیق ہو گئی۔')
                : t('Payment rejected.', 'ادائیگی مسترد کر دی گئی۔'));
            refresh();
        } catch (error) {
            const definitive = !ambiguous && error instanceof PaymentReadError && [401, 403, 404, 409, 422, 429].includes(error.status);
            if (definitive) transaction.current = null;
            else setAmbiguous(true);
            setReviewError(definitive ? paymentError(error, ur)
                : t('The result could not be confirmed. Retry the same submission to check its outcome.', 'نتیجہ معلوم نہیں ہو سکا۔ نتیجہ جاننے کے لیے یہی درخواست دوبارہ بھیجیں۔'));
        } finally {
            submitting.current = false;
            setSending(false);
            setConfirm(false);
        }
    }

    const unavailable = t('Unavailable', 'دستیاب نہیں');
    const name = order?.order_number ?? orderId;
    const amount = review ? review.attempt.currency_code + ' ' + review.attempt.amount : '';
    const verify = review?.decision === 'verify';
    const action = verify ? t('Verify payment', 'ادائیگی کی تصدیق') : t('Reject payment', 'ادائیگی مسترد کریں');
    const columns = [t('Attempt ID', 'کوشش کی شناخت'), t('Status', 'حالت'), t('Recorded amount', 'درج شدہ رقم'),
        t('Evidence', 'ثبوت'), t('Review', 'جائزہ')];

    return <>
        <AdminPageHeader title={t('Payment records', 'ادائیگی کا ریکارڈ')} description={order?.order_number}
            actions={<Link className={styles.link} href={'/admin/payments' + (params.size ? '?' + params : '')} prefetch={false}>{t('Back to payment queue', 'ادائیگی کی قطار پر واپس')}</Link>}/>
        <AdminCard className={styles.section}>
            <div className={styles.actions}>
                <h2>{t('Payment attempts', 'ادائیگی کی کوششیں')}</h2>
                {order && <ManagementStatus value={order.payment_status} ur={ur}/>}
                {order && <Link className={styles.link} href={'/admin/orders/' + orderId} prefetch={false}>{t('Order details', 'آرڈر کی تفصیل')}</Link>}
            </div>
            <div><AdminButton variant="outline" disabled={sending || ambiguous} onClick={refresh}>{t('Refresh records', 'ریکارڈ تازہ کریں')}</AdminButton></div>
            {readError ? <p role="alert" className={styles.notice}>{readError}</p>
                : !items ? <SafeReturnLoader variant="section" ur={ur} message={t('Loading protected payment records…', 'محفوظ ادائیگی ریکارڈ لوڈ ہو رہے ہیں…')}/> : null}
            {notice && <p role="status" className={styles.notice}>{notice}</p>}
            {items && (items.length ? <ManagementTable label={t('Payment attempts', 'ادائیگی کی کوششیں')} columns={columns}>
                {items.map(attempt => <tr role="row" key={attempt.attempt_id}>
                    <td role="cell" data-label={columns[0]}><bdi>{attempt.attempt_id}</bdi></td>
                    <td role="cell" data-label={columns[1]}>{['verified','rejected','under_review','refunded'].includes(attempt.state)
                        ? <ManagementStatus value={attempt.state} ur={ur}/>
                        : <AdminStatusBadge label={({
                            initiated: t('Initiated', 'شروع ہوئی'), submitted: t('Submitted', 'جمع ہوئی'),
                            expired: t('Expired', 'میعاد ختم'), disputed: t('Disputed', 'متنازع'),
                        } as Record<string,string>)[attempt.state] ?? unavailable}/>}</td>
                    <td role="cell" data-label={columns[2]} className={styles.money}><bdi>{attempt.currency_code} {attempt.amount}</bdi></td>
                    <td role="cell" data-label={columns[3]}><div className={styles.stack}>{attempt.evidence.length ? attempt.evidence.map(file =>
                        <div key={file.id}><bdi>{file.content_type} · {Math.ceil(file.bytes_size / 1024)} KB</bdi>{' '}
                            {file.content_type === 'application/pdf' ? <span>{t('Preview unavailable', 'پیش منظر دستیاب نہیں')}</span>
                                : <AdminButton variant="outline" onClick={() => { setPreview(undefined); setEvidence(file); }}>{t('View evidence', 'ثبوت دیکھیں')}</AdminButton>}</div>)
                        : t('No evidence', 'کوئی ثبوت نہیں')}</div></td>
                    <td role="cell" data-label={columns[4]}>{reviewable(attempt) && <div className={styles.actions}>
                        <AdminButton disabled={ambiguous || sending} onClick={() => openReview(attempt, 'verify')}>{t('Verify', 'تصدیق')}</AdminButton>
                        <AdminButton variant="outline" disabled={ambiguous || sending} onClick={() => openReview(attempt, 'reject')}>{t('Reject', 'مسترد کریں')}</AdminButton>
                    </div>}</td>
                </tr>)}
            </ManagementTable> : <AdminEmptyState ur={ur} title={t('No payment attempts returned', 'ادائیگی کی کوئی کوشش دستیاب نہیں')}
                description={t('The service returns up to 100 attempts for the selected order.', 'منتخب آرڈر کی زیادہ سے زیادہ ۱۰۰ کوششیں دکھائی جاتی ہیں۔')}/>)}
        </AdminCard>
        {review && <AdminCard className={styles.section}>
            <h2>{action}</h2>
            <p><bdi>{review.attempt.attempt_id}</bdi> · <bdi>{amount}</bdi></p>
            {reviewError && <p role="alert" className={styles.notice}>{reviewError}</p>}
            <form className={styles.stack} onSubmit={event => { event.preventDefault(); setConfirm(true); }}>
                {verify && <>
                    <p>{t('Check the bank statement before approving. An uploaded receipt does not establish settlement.', 'منظوری سے پہلے بینک اسٹیٹمنٹ دیکھیں۔ اپ لوڈ شدہ رسید رقم کی وصولی ثابت نہیں کرتی۔')}</p>
                    <div className={styles.toolbar}>
                        <label className={styles.field}>{t('Bank match reference', 'بینک کا مماثل حوالہ')}
                            <input dir="ltr" required minLength={4} maxLength={120} disabled={ambiguous || sending} value={review.reference}
                                onChange={event => setReview({ ...review, reference: event.target.value })}/>
                        </label>
                        <label className={styles.field}>{t('Settled amount', 'وصول شدہ رقم')} <bdi>{review.attempt.currency_code}</bdi>
                            <input dir="ltr" inputMode="decimal" required pattern="[0-9]{1,10}\.[0-9]{2}" placeholder="0.00" disabled={ambiguous || sending}
                                value={review.amount} onChange={event => setReview({ ...review, amount: event.target.value })}/>
                        </label>
                    </div>
                    <label><input type="checkbox" required checked={review.bankVerified} disabled={ambiguous || sending}
                        onChange={event => setReview({ ...review, bankVerified: event.target.checked })}/>{' '}
                        {t('I verified the bank settlement for this amount and currency.', 'میں نے اسی رقم اور کرنسی کی بینک میں وصولی کی تصدیق کی ہے۔')}</label>
                </>}
                <label className={styles.field}>{t('Review reason', 'فیصلے کی وجہ')}
                    <textarea rows={3} required minLength={4} maxLength={1000} disabled={ambiguous || sending} value={review.reason}
                        onChange={event => setReview({ ...review, reason: event.target.value })}/>
                </label>
                <div className={styles.actions}>
                    <AdminButton type="submit" loading={sending} variant={verify ? 'primary' : 'destructive'}>
                        {ambiguous ? t('Retry same submission', 'وہی درخواست دوبارہ بھیجیں') : t('Review decision', 'فیصلے کا جائزہ لیں')}
                    </AdminButton>
                    <AdminButton variant="outline" disabled={sending || ambiguous} onClick={() => setReview(undefined)}>{t('Cancel', 'منسوخ کریں')}</AdminButton>
                </div>
            </form>
            <AdminConfirmDialog isOpen={confirm} title={action} variant={verify ? 'primary' : 'danger'} loading={sending}
                message={[
                    t('Order', 'آرڈر') + ' ' + name,
                    t('Attempt', 'کوشش') + ' ' + review.attempt.attempt_id,
                    t('Recorded amount', 'درج شدہ رقم') + ' ' + amount,
                    ...(verify ? [t('Settled amount', 'وصول شدہ رقم') + ' ' + review.attempt.currency_code + ' ' + review.amount] : []),
                    verify ? t('Verification records settlement and begins QR allocation when eligible.', 'تصدیق وصولی درج کرتی ہے اور اہل آرڈر کی QR تخصیص شروع کرتی ہے۔')
                        : t('Rejection closes this attempt.', 'مسترد کرنے سے یہ کوشش بند ہو جائے گی۔')].join(' · ')}
                confirmLabel={action} onConfirm={() => void submit()} onCancel={() => setConfirm(false)}/>
        </AdminCard>}
        <IndependentFinance orderId={orderId} ur={ur} refreshVersion={reload}/>
        {canPrint && order?.payment_status === 'verified' && <Link className={styles.link}
            href={'/admin/print-jobs?orderId=' + orderId} prefetch={false}>{t('View print jobs for this order', 'اس آرڈر کے پرنٹ کے کام دیکھیں')}</Link>}
        <dialog ref={dialog} className={styles.evidence} aria-labelledby="payment-evidence-heading" onKeyDown={trapAdminDialogTab}
            onCancel={event => { event.preventDefault(); setEvidence(undefined); }}>
            <div className={styles.section}>
                <h2 id="payment-evidence-heading">{t('Private payment evidence', 'ادائیگی کا نجی ثبوت')}</h2>
                <AdminButton variant="outline" onClick={() => setEvidence(undefined)}>{t('Close evidence', 'ثبوت بند کریں')}</AdminButton>
                {preview?.url && <img src={preview.url} alt={t('Payment receipt submitted by the customer', 'گاہک کی جمع کردہ ادائیگی کی رسید')} referrerPolicy="no-referrer"/>}
                {preview?.failed ? <p role="alert">{t('Evidence is unavailable or has expired.', 'ثبوت دستیاب نہیں یا اس کی میعاد ختم ہو گئی ہے۔')}</p>
                    : !preview && <SafeReturnLoader variant="section" ur={ur} message={t('Loading evidence…', 'ثبوت لوڈ ہو رہا ہے…')}/>}
            </div>
        </dialog>
    </>;
}

export function AdminPayments({ ur = false, orderId, attemptId, capabilities }: {
    ur?: boolean; orderId?: string; attemptId?: string; capabilities?: readonly string[]; liveConsoleAvailable?: boolean;
}) {
    const { authenticatedRoles } = useAdminRole();
    const t = (en: string, u: string) => ur ? u : en;
    if (!authenticatedRoles.includes('finance')) return <p role="alert">{t('Finance role and MFA are required.', 'مالیاتی اجازت اور دو مرحلہ تصدیق ضروری ہے۔')}</p>;
    return <AdminPageContainer>
        {orderId ? <PaymentDetail key={orderId + ':' + (attemptId ?? '')} orderId={orderId} attemptId={attemptId} ur={ur}
            canPrint={authenticatedRoles.includes('operations') && Boolean(capabilities?.includes('printing.manage'))} t={t}/>
            : <><AdminPageHeader title={t('Payments', 'ادائیگیاں')} description={t('Review bank transfers and manage payment attempts for single QR orders.', 'سنگل QR آرڈرز کی بینک منتقلی اور ادائیگی کی کوششوں کا جائزہ لیں۔')}/>
                <FinanceMetrics ur={ur} roles={authenticatedRoles} t={t}/><PaymentQueue ur={ur} t={t}/></>}
    </AdminPageContainer>;
}
