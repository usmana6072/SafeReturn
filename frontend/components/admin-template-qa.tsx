"use client";

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAdminRole } from './admin-shell';
import { AdminButton, AdminCard, AdminPageContainer, AdminPageHeader } from './admin-ui';
import { templatePurpose } from './admin-templates-list';
import { TemplateErrorNotice } from './template-error-notice';
import { templateRequest, templateError, intentKeys, TemplateApiError } from '../lib/admin-templates-client';
import type { TemplatePage, Detail, Revision, TemplateRecord, QAState, Receipt } from '../lib/admin-templates-contract';
import styles from './admin-templates.module.css';
import catalogStyles from './admin-catalog-workspace.module.css';

type Entry = { template: TemplateRecord; revision: Revision };
type Older = { template: TemplateRecord; cursor: string };
const revisionPath = (entry: Entry) => '/admin/print-templates/' + entry.template.template_id + '/revisions/' + entry.revision.revision_id;
const pending = (detail: Detail) => detail.template.lifecycle_status === 'retired' ? [] : detail.revisions
    .filter(revision => revision.status === 'pending_qa').map(revision => ({ template: detail.template, revision }));

export function TemplateQA({ ur = false }: { ur?: boolean }) {
    const { authenticatedRoles } = useAdminRole();
    const [entries, setEntries] = useState<Entry[]>([]);
    const [selected, setSelected] = useState<Entry | null>(null);
    const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
    const [next, setNext] = useState<string | null>(null);
    const [older, setOlder] = useState<Older[]>([]);
    const [reload, setReload] = useState(0);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState('');
    const [reviewLoading, setReviewLoading] = useState(false);
    const [review, setReview] = useState<QAState | null>(null);
    const [reviewError, setReviewError] = useState('');
    const [note, setNote] = useState('');
    const [preview, setPreview] = useState<{ url: string; fingerprint: string; bytes: number } | null>(null);
    const keys = useRef(intentKeys());
    const command = useRef<AbortController | null>(null);
    const proofUrl = useRef<string | null>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const cursor = cursors.at(-1);

    function clearPreview() {
        if (proofUrl.current) URL.revokeObjectURL(proofUrl.current);
        proofUrl.current = null;
        setPreview(null);
    }

    useEffect(() => () => {
        command.current?.abort();
        if (proofUrl.current) URL.revokeObjectURL(proofUrl.current);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        setLoading(true);
        setLoaded(false);
        setError('');
        setEntries([]);
        setOlder([]);
        setNext(null);
        async function load() {
            try {
                const page = await templateRequest<TemplatePage>('/admin/print-templates', {
                    signal, query: { limit: '8', ...(cursor ? { cursor } : {}) },
                });
                const templates = page.items.filter(template => template.lifecycle_status !== 'retired');
                const details = await Promise.all(templates.map(template => templateRequest<Detail>('/admin/print-templates/' + template.template_id, {
                    signal, query: { revisions_limit: '20' },
                })));
                if (signal.aborted) return;
                setEntries(details.flatMap(pending));
                setOlder(details.flatMap(detail => detail.next_cursor ? [{ template: detail.template, cursor: detail.next_cursor }] : []));
                setNext(page.next_cursor);
                setLoaded(true);
            } catch (cause) {
                if (!signal.aborted) setError(templateError(cause, ur));
            } finally {
                if (!signal.aborted) setLoading(false);
            }
        }
        void load();
        return () => controller.abort();
    }, [cursor, reload, ur]);

    useEffect(() => {
        if (!selected) return;
        const controller = new AbortController();
        setReviewLoading(true);
        heading.current?.focus();
        templateRequest<QAState>(revisionPath(selected) + '/qa', { signal: controller.signal }).then(result => {
            if (controller.signal.aborted) return;
            if (result.revision_id !== selected.revision.revision_id) throw new TemplateApiError(503);
            setReview(result);
        }).catch(cause => {
            if (!controller.signal.aborted) setReviewError(cause instanceof TemplateApiError && cause.status === 503
                ? (ur ? 'جائزے عارضی طور پر دستیاب نہیں ہیں۔' : 'QA reviews are temporarily unavailable. Contact a portal administrator, then refresh.')
                : templateError(cause, ur));
        }).finally(() => {
            if (!controller.signal.aborted) setReviewLoading(false);
        });
        return () => controller.abort();
    }, [selected, ur]);

    function select(entry: Entry | null) {
        clearPreview();
        setSelected(entry);
        setNote('');
        setReview(null);
        setReviewError('');
        setError('');
    }

    async function loadOlder(item: Older) {
        if (command.current) return;
        const controller = new AbortController();
        command.current = controller;
        setBusy(true);
        setError('');
        try {
            const detail = await templateRequest<Detail>('/admin/print-templates/' + item.template.template_id, {
                signal: controller.signal, query: { revisions_limit: '20', revisions_cursor: item.cursor },
            });
            if (controller.signal.aborted) return;
            setEntries(current => [...current, ...pending(detail).filter(entry => !current.some(existing => existing.revision.revision_id === entry.revision.revision_id))]);
            const nextCursor = detail.next_cursor;
            setOlder(current => current.flatMap(existing => existing.template.template_id === item.template.template_id
                ? (nextCursor ? [{ ...existing, cursor: nextCursor }] : []) : [existing]));
        } catch (cause) {
            if (!controller.signal.aborted) setError(templateError(cause, ur));
        } finally {
            command.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    }

    async function generate() {
        if (!selected || command.current) return;
        const controller = new AbortController();
        command.current = controller;
        setBusy(true);
        setError('');
        clearPreview();
        const r = selected.revision, path = revisionPath(selected) + '/preview';
        const body = { expected_revision: r.row_version };
        try {
            const value = await templateRequest<{ blob: Blob; fingerprint: string }>(path, {
                method: 'POST', body, version: r.row_version, key: keys.current(path, 'POST', body, r.row_version), signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            if (value.fingerprint !== r.fingerprint_sha256) throw new TemplateApiError(409);
            const url = URL.createObjectURL(value.blob);
            proofUrl.current = url;
            setPreview({ url, fingerprint: value.fingerprint, bytes: value.blob.size });
        } catch (cause) {
            if (!controller.signal.aborted) setError(templateError(cause, ur));
        } finally {
            command.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    }

    async function decide(decision: 'approved' | 'rejected') {
        if (!selected || !review?.can_review || review.revision_row_version !== selected.revision.row_version || !preview || command.current) return;
        const controller = new AbortController();
        command.current = controller;
        setBusy(true);
        setError('');
        const path = revisionPath(selected);
        const version = selected.revision.row_version;
        const body = { decision, reason: note.trim() || (decision === 'approved' ? 'Staff confirmed manual review of the printed PDF' : 'Staff rejected the printed PDF'),
            expected_review_version: review.review_version, preview_fingerprint: preview.fingerprint, confirmed: true };
        try {
            const result = await templateRequest<Receipt<QAState>>(path + '/qa-decision', {
                method: 'POST', body, version, key: keys.current(path + '/qa-decision', 'POST', body, version), signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            if (result.result.revision_id !== selected.revision.revision_id) throw new TemplateApiError(503);
            setReview(result.result);
            setEntries(current => current.filter(entry => entry.revision.revision_id !== result.result.revision_id));
            setNote('');
        } catch (cause) {
            if (controller.signal.aborted) return;
            if (cause instanceof TemplateApiError && [409, 412].includes(cause.status)) {
                setReview(null);
                clearPreview();
            }
            setError(templateError(cause, ur));
        } finally {
            command.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    }

    const disabled = busy || loading;
    const canDecide = review?.can_review && review.revision_row_version === selected?.revision.row_version
        && !!preview && (!note.trim() || note.trim().length >= 4);
    return <AdminPageContainer>
        <AdminPageHeader title={ur ? 'ٹیمپلیٹ کا معیار' : 'Template QA'}
            description={ur ? 'جمع شدہ ریویژن کا نمونہ پرنٹ کریں، جانچیں اور اپنا فیصلہ محفوظ کریں۔' : 'Print and inspect the proof for a submitted revision, then record your decision.'}
            actions={<AdminButton variant="outline" disabled={disabled} onClick={() => { select(null); setReload(value => value + 1); }}>{ur ? 'جمع شدہ ریویژن تازہ کریں' : 'Refresh submitted revisions'}</AdminButton>}/>
        <TemplateErrorNotice message={error} ur={ur}/>
        {loading && <SafeReturnLoader variant="section" ur={ur} message={ur ? 'ریویژن لوڈ ہو رہے ہیں…' : 'Loading template QA…'}/>}
        <div className={styles.reviewLayout}>
            <AdminCard><section className={styles.panel} aria-label={ur ? 'جمع شدہ ریویژن' : 'Submitted revisions'}>
                <h2>{ur ? 'جمع شدہ ریویژن' : 'Submitted revisions'}</h2>
                {loaded && !entries.length && <p role="status">{ur ? 'اس صفحے پر کوئی ریویژن زیرِ جائزہ نہیں۔' : 'No revisions pending QA on this page.'}</p>}
                {entries.map(entry => <AdminButton key={entry.revision.revision_id} variant="outline" className={styles.queueItem}
                    aria-pressed={selected?.revision.revision_id === entry.revision.revision_id} disabled={disabled}
                    onClick={() => { if (selected !== entry) select(entry); }}>
                    {entry.template.name} · {ur ? 'ریویژن' : 'Revision'} {entry.revision.version} · {templatePurpose(entry.template.purpose, ur)}
                </AdminButton>)}
                {older.map(item => <AdminButton key={item.template.template_id} variant="outline" disabled={disabled} onClick={() => void loadOlder(item)}>
                    {ur ? 'پرانے ریویژن' : 'Older revisions'} · {item.template.name}
                </AdminButton>)}
                <div className={catalogStyles.actions}>
                    <AdminButton variant="ghost" disabled={disabled || cursors.length < 2} onClick={() => { select(null); setCursors(value => value.slice(0, -1)); }}>{ur ? 'پچھلا صفحہ' : 'Previous page'}</AdminButton>
                    <AdminButton variant="ghost" disabled={disabled || !next} onClick={() => { if (next) { select(null); setCursors(value => [...value, next]); } }}>{ur ? 'اگلا صفحہ' : 'Next page'}</AdminButton>
                </div>
            </section></AdminCard>
            {selected && <AdminCard><section className={styles.panel}>
                <h2 ref={heading} tabIndex={-1}>{ur ? 'ریویژن' : 'Revision'} {selected.revision.version} · {review?.status ?? (ur ? 'زیرِ جائزہ' : 'Pending QA')}</h2>
                {reviewLoading && <SafeReturnLoader variant="section" ur={ur} message={ur ? 'جائزہ لوڈ ہو رہا ہے…' : 'Loading review record…'}/>}
                {reviewError && <p role="alert">{reviewError}</p>}
                {review?.publication_status === 'published' && <p role="status">{ur ? 'جائزہ منظور اور ٹیمپلیٹ شائع ہو گیا' : 'QA approved and template published'} · <bdi>{review.published_at}</bdi></p>}
                <p className={catalogStyles.metadata}><bdi>{selected.template.key}</bdi> · {templatePurpose(selected.template.purpose, ur)} · {ur ? 'ریکارڈ ورژن' : 'Row version'} <bdi>{review?.revision_row_version ?? selected.revision.row_version}</bdi></p>
                <p className="break-all">{ur ? 'جمع شدہ فنگرپرنٹ' : 'Submitted fingerprint'} <bdi>{selected.revision.fingerprint_sha256}</bdi></p>
                <Link className={catalogStyles.link} prefetch={false} href={'/admin/templates/' + selected.template.template_id}>{ur ? 'ٹیمپلیٹ دیکھیں' : 'Open template details'}</Link>
                <details><summary>{ur ? 'ڈیزائن کی معلومات' : 'Revision design metadata'}</summary><pre className="overflow-auto text-xs">{JSON.stringify(selected.revision.content, null, 2)}</pre></details>
                <AdminButton variant="outline" disabled={busy || !authenticatedRoles.some(role => ['owner', 'operations', 'template_qa'].includes(role))}
                    onClick={() => void generate()}>{ur ? 'پرنٹ کے لیے PDF حاصل کریں' : 'Get PDF for printing'}</AdminButton>
                {busy && <SafeReturnLoader variant="section" ur={ur} message={ur ? 'درخواست جاری ہے…' : 'Working…'}/>}
                {preview && <div className={styles.proof}>
                    <a className={catalogStyles.link} href={preview.url} target="_blank" rel="noreferrer" download={'template-revision-' + selected.revision.version + '.pdf'}>{ur ? 'نمونے کی PDF ڈاؤن لوڈ کریں' : 'Download synthetic PDF'}</a>
                    <p>{ur ? 'نمونے کا فنگرپرنٹ' : 'Proof fingerprint'} <bdi>{preview.fingerprint}</bdi></p>
                    <small><bdi>{preview.bytes}</bdi> {ur ? 'بائٹس' : 'bytes'}</small>
                </div>}
                <p>{ur ? 'PDF کو اصل سائز پر پرنٹ کریں۔ پیمائش، QR کی اسکیننگ اور متن و لوگو کی پڑھنے کی صلاحیت جانچیں۔ منظوری سے یہی ریویژن شائع ہوگا۔' : 'Print the PDF at actual size. Check the dimensions, scan the QR, and inspect the legibility of text and artwork. Approval publishes this revision.'}</p>
                <details><summary>{ur ? 'اختیاری نوٹ' : 'Add a note (optional)'}</summary><label className="block">{ur ? 'جائزے کا نوٹ' : 'Review note'}<textarea className="block w-full border rounded p-2" maxLength={500} value={note} onChange={event => setNote(event.target.value)}/></label></details>
                {review && !review.can_review && review.status === 'pending' && <p>{ur ? 'موجودہ اکاؤنٹ اس ریویژن کا فیصلہ درج نہیں کر سکتا۔' : 'Your current account cannot record a decision on this revision.'}</p>}
                <div className={catalogStyles.actions}>
                    <AdminButton disabled={busy || !canDecide} onClick={() => void decide('approved')}>{ur ? 'جائزہ منظور کریں' : 'Approve QA'}</AdminButton>
                    <AdminButton variant="destructive" disabled={busy || !canDecide} onClick={() => void decide('rejected')}>{ur ? 'جائزہ مسترد کریں' : 'Reject QA'}</AdminButton>
                </div>
                {review && <section aria-label={ur ? 'فیصلوں کی تاریخ' : 'QA decision history'}><h3>{ur ? 'فیصلوں کی تاریخ' : 'QA decision history'}</h3>
                    {!review.history.length && <p>{ur ? 'کوئی فیصلہ درج نہیں۔' : 'No QA decisions recorded.'}</p>}
                    {review.history.map(item => <article key={item.review_id} className={styles.proof}>
                        <strong>{item.decision} · <bdi>{item.decided_at}</bdi></strong><p>{ur ? 'جائزہ کار' : 'Reviewer'} <bdi>{item.reviewer_user_id}</bdi></p>
                        <p dir="auto">{item.review_note}</p><p>{item.evidence_kind === 'manual_print' ? (ur ? 'پرنٹ کا دستی جائزہ' : 'Manual print review') : (ur ? 'دستخط شدہ ثبوت کا جائزہ' : 'Signed evidence review')}</p>
                        {item.approval_id && <p>{ur ? 'منظوری کا حوالہ' : 'Evidence approval'} <bdi>{item.approval_id}</bdi></p>}
                    </article>)}
                </section>}
            </section></AdminCard>}
        </div>
    </AdminPageContainer>;
}
