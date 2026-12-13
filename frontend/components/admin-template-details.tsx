"use client";
import { SafeReturnLoader } from "./safereturn-loader";
import { TemplateErrorNotice } from "./template-error-notice";
import { TemplateDesignFields } from "./template-design-fields";
import styles from './admin-templates.module.css';
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAdminRole } from './admin-shell';
import { AdminCard, AdminPageContainer, AdminPageHeader } from './admin-ui';
import { TemplateRevisionBadge, templatePurpose } from './admin-templates-list';
import { managementDate } from './admin-management';
import catalogStyles from './admin-catalog-workspace.module.css';
import { TemplateBindings } from './admin-template-bindings';
import { templateRequest, templateError, intentKeys, TemplateApiError } from '../lib/admin-templates-client';
import { uuid, design, type Detail, type Revision, type Receipt, type TemplateRecord } from '../lib/admin-templates-contract';
export interface AdminTemplateDetailsProps {
    keyParam: string;
    ur?: boolean;
}
export function AdminTemplateDetails({ keyParam, ur = false }: AdminTemplateDetailsProps) {
    const { authenticatedRoles } = useAdminRole(), canWrite = authenticatedRoles.includes('operations'), keys = useRef(intentKeys()), mutating = useRef(false);
    const [detail, setDetail] = useState<Detail | null>(null), [revision, setRevision] = useState<Revision | null>(null), [base, setBase] = useState(''), [content, setContent] = useState('{}'), [note, setNote] = useState(''), [reason, setReason] = useState(''), [conflict, setConflict] = useState(false), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [preview, setPreview] = useState<{
        url: string;
        fingerprint: string;
        version: number;
        id: string;
    } | null>(null);
    const [generating, setGenerating] = useState(false);
    const lifetime = useRef<AbortController | null>(null);
    const previewRef = useRef<string | null>(null), path = '/admin/print-templates/' + keyParam;
    const dirty = revision ? content !== JSON.stringify(revision.content, null, 2) : content !== '{}';
    function clearPreview() { if (previewRef.current)
        URL.revokeObjectURL(previewRef.current); previewRef.current = null; setPreview(null); }
    async function load(more = false) { const signal = lifetime.current?.signal; setBusy(true); setError(''); try {
        try {
            uuid(keyParam);
        }
        catch {
            throw new TemplateApiError(404);
        }
        const d = await templateRequest<Detail>(path, { signal, query: more && detail?.next_cursor ? { revisions_cursor: detail.next_cursor } : {} });
        if (signal?.aborted) return;
        setDetail(old => more && old ? { ...d, revisions: [...old.revisions, ...d.revisions] } : d);
        if (!more && revision) {
            const fresh = d.revisions.find(r => r.revision_id === revision.revision_id);
            if (fresh) {
                if (fresh.row_version !== revision.row_version || fresh.status !== revision.status || JSON.stringify(fresh.content) !== JSON.stringify(revision.content)) {
                    clearPreview(); setConfirmed(false);
                }
                if (!dirty) setContent(JSON.stringify(fresh.content, null, 2));
                setRevision(fresh);
                setConflict(false);
            }
            else {
                clearPreview(); setConfirmed(false);
                setConflict(true);
                setMessage('Selected revision is outside this page. Load its history and select it before editing.');
                return;
            }
        }
        else if (!revision) {
            clearPreview(); setConfirmed(false);
            setConflict(false);
            if (!more && content === '{}' && !note && d.revisions.length) {
                const latest = d.revisions.find(r => r.status === 'draft') ?? [...d.revisions].sort((a, b) => b.version - a.version)[0]; setRevision(latest); setBase(latest.revision_id); setContent(JSON.stringify(latest.content, null, 2));
            }
        }
        setMessage('Latest server data loaded. Unsaved editor text is retained; compare before saving.');
    }
    catch (e) {
        if (!signal?.aborted) setError(templateError(e, ur));
    }
    finally {
        if (!signal?.aborted) setBusy(false);
    } }
    useEffect(() => {
        const controller = new AbortController();
        lifetime.current = controller;
        void load();
        return () => { controller.abort(); if (previewRef.current) URL.revokeObjectURL(previewRef.current); };
    }, [keyParam]);
    useEffect(() => {
        const refresh = () => { if (!busy && !dirty && !note && !mutating.current) void load(); };
        window.addEventListener('focus', refresh);
        return () => window.removeEventListener('focus', refresh);
    }, [busy, dirty, note, revision?.revision_id, keyParam]);
    function choose(r: Revision | null) { if ((dirty || note) && !window.confirm('Discard unsaved editor changes?'))
        return; clearPreview(); setRevision(r); setBase(r?.revision_id ?? ''); setContent(r ? JSON.stringify(r.content, null, 2) : '{}'); setNote(''); setReason(''); setConfirmed(false); setConflict(false); setError(''); setMessage(''); }
    async function mutate(action: 'save' | 'preview' | 'submit-qa' | 'retire') {
        if (!detail || mutating.current || conflict)
            return;
        mutating.current = true;
        const signal = lifetime.current?.signal;
        setGenerating(action === 'preview');
        setBusy(true);
        setError('');
        setMessage('');
        try {
            let target = path, method = 'POST', body: unknown, version: number;
            if (action === 'save') {
                const parsed = design(JSON.parse(content));
                body = { content: parsed, version_note: note, ...(!revision ? { base_revision_id: base || null } : {}) };
                target += revision ? '/revisions/' + revision.revision_id : '/revisions';
                method = revision ? 'PATCH' : 'POST';
                version = revision?.row_version ?? detail.template.row_version;
            }
            else {
                if (!revision)
                    throw Error();
                target += '/revisions/' + revision.revision_id + '/' + action;
                version = revision.row_version;
                body = action === 'preview' ? { expected_revision: version } : action === 'submit-qa' ? { reason } : { reason, confirmed };
            }
            const options = { method, body, version, key: keys.current(target, method, body, version), signal };
            if (action === 'preview') {
                const result = await templateRequest<{ blob: Blob; fingerprint: string }>(target, options);
                if (signal?.aborted) return;
                clearPreview();
                const url = URL.createObjectURL(result.blob);
                previewRef.current = url;
                setPreview({ url, fingerprint: result.fingerprint, version: revision!.row_version, id: revision!.revision_id });
                setMessage(ur ? 'نمونے کی PDF تیار ہے۔' : 'Synthetic PDF ready.');
            }
            else {
                const { result } = await templateRequest<Receipt<Revision | { revision: Revision; template?: TemplateRecord }>>(target, options);
                if (signal?.aborted) return;
                clearPreview();
                const r = 'revision' in result ? result.revision : result;
                setRevision(r);
                setBase(r.revision_id);
                setContent(JSON.stringify(r.content, null, 2));
                setNote('');
                setConfirmed(false);
                setReason('');
                setDetail(d => d ? { ...d, template: 'revision' in result && result.template ? result.template : d.template, revisions: [r, ...d.revisions.filter(x => x.revision_id !== r.revision_id)] } : d);
                setMessage(action === 'submit-qa' ? 'Submitted for physical QA. Approval on Template QA will publish this revision automatically.' : action === 'retire' ? 'Revision retired; history retained.' : 'Draft saved.');
                if ('revision' in result && result.template) return;
                try {
                    const latest = await templateRequest<Detail>(path, { signal });
                    if (!signal?.aborted) setDetail(old => old ? { ...old, template: latest.template } : old);
                } catch {
                    if (!signal?.aborted) {
                        setConflict(true);
                        setError(ur ? 'تبدیلی محفوظ ہے۔ اگلی کارروائی سے پہلے تازہ ریکارڈ لوڈ کریں۔' : 'Change saved. Load the latest record before making another change.');
                    }
                }
            }
        }
        catch (e) {
            if (signal?.aborted) return;
            if (e instanceof TemplateApiError && [409, 412].includes(e.status))
                setConflict(true);
            setError(templateError(e, ur));
        }
        finally {
            mutating.current = false;
            if (!signal?.aborted) { setBusy(false); setGenerating(false); }
        }
    }
    const previewCurrent = !!preview && preview.id === revision?.revision_id && preview.version === revision.row_version && !dirty;
    const submissionHint = conflict ? 'Load the latest revision before submitting.' : dirty ? 'Save your design changes before generating the PDF.' : !previewCurrent ? 'Generate the saved revision PDF, then open it for review.' : !confirmed ? 'Confirm that you reviewed this PDF.' : reason.trim().length < 4 ? 'Add a review note of at least 4 characters.' : '';
    const hasDraft = !!detail?.revisions.some(r => r.status === 'draft');
    const revisions = [...(detail?.revisions ?? [])].sort((a, b) => b.version - a.version);
    const published = revisions.filter(item => item.status === 'published');
    return <AdminPageContainer className={styles.screen}><AdminPageHeader title={detail?.template.name ?? (ur ? 'ٹیمپلیٹ کی تفصیلات' : 'Template details')}
        actions={<Link className={catalogStyles.link} prefetch={false} href="/admin/templates">{ur ? 'ٹیمپلیٹس پر واپس' : 'Back to templates'}</Link>}/><div><button disabled={busy} onClick={() => void load()}>{ur ? 'تازہ ریکارڈ لوڈ کریں' : 'Load latest record (keep edits)'}</button></div>{conflict && <p>Load the latest record and compare edits before retrying.</p>}{busy && <SafeReturnLoader variant="inline" ur={ur} message={generating ? (ur ? 'نمونے کی PDF تیار ہو رہی ہے…' : 'Generating synthetic PDF…') : (ur ? 'درخواست جاری ہے…' : 'Working…')} announce/>}<TemplateErrorNotice message={error} ur={ur}/>{message && <p role="status">{message}</p>}{detail && <><AdminCard className={styles.revisionMeta}><strong><bdi>{detail.template.key}</bdi></strong><span>{templatePurpose(detail.template.purpose, ur)}</span><TemplateRevisionBadge template={detail.template} ur={ur}/><span>{ur ? 'ٹیمپلیٹ ریکارڈ ورژن' : 'template version'} <bdi>{detail.template.row_version}</bdi></span><span>{managementDate(detail.template.created_at, ur)}</span>{published.length > 0 && <span>{ur ? 'اس صفحے کے شائع شدہ ریویژن' : 'Published revisions shown'} <bdi>{published.map(item => item.version).join(', ')}</bdi></span>}</AdminCard><div className={styles.reviewLayout}><AdminCard><section className={styles.panel}><h2>{ur ? 'ریویژن کی تاریخ' : 'Revision history'}</h2>{!detail.revisions.length && <p>No revisions yet.</p>}{revisions.map(r => <button key={r.revision_id} disabled={busy} onClick={() => choose(r)} aria-pressed={revision?.revision_id === r.revision_id} className={styles.queueItem}>Revision {r.version} · {r.status} · row version {r.row_version}</button>)}{detail.next_cursor && <button disabled={busy} onClick={() => void load(true)}>{ur ? 'مزید ریویژن لوڈ کریں' : 'Load more revisions'}</button>}{canWrite && <button disabled={busy || detail.template.lifecycle_status === 'retired' || hasDraft} onClick={() => choose(null)}>{ur ? 'نیا مسودہ ریویژن' : 'New draft revision'}</button>}{hasDraft && <p role="status">An editable draft already exists. Select that draft to continue; only one draft per template is allowed.</p>}</section></AdminCard>
 <AdminCard><section className={styles.panel}><h2>{revision ? (ur ? 'ریویژن ' : 'Revision ') + revision.version : (ur ? 'نیا مسودہ ریویژن' : 'New draft revision')}</h2><fieldset disabled={busy} className="min-w-0 space-y-3"><p className="text-sm">{revision && <>Created: {revision.created_at} · Published: {revision.published_at ?? 'Not published'} · Fingerprint: {revision.fingerprint_sha256 ?? 'Not submitted'}</>}</p><p className="text-sm">Use the form below to configure the sticker. Only enrolled font/logo assets are supported; arbitrary files and URLs are unavailable.</p>{!revision && <label className="block">Base revision<select aria-label="Base revision" value={base} onChange={e => { setBase(e.target.value); const r = detail.revisions.find(r => r.revision_id === e.target.value); if (r)
            setContent(JSON.stringify(r.content, null, 2)); }} className="block max-w-full"><option value="">None (first revision only)</option>{detail.revisions.map(r => <option key={r.revision_id} value={r.revision_id}>Revision {r.version} · {r.status}</option>)}</select></label>}
 <TemplateDesignFields ur={ur} content={content} onChange={value=>{setContent(value);clearPreview();}} readOnly={!canWrite || !!revision && revision.status!=='draft'} purpose={detail.template.purpose}/>
 <details><summary>{ur ? 'ڈیزائن کا JSON' : 'Advanced design JSON'}</summary><label className="block">Content JSON<textarea aria-label="Content JSON" dir="ltr" rows={6} value={content} readOnly={!canWrite || !!revision && revision.status !== 'draft'} onChange={e => { setContent(e.target.value); clearPreview(); }} className="block w-full font-mono text-xs border rounded p-2"/></label></details>{revision && <details><summary>Latest server content for comparison</summary><pre className="overflow-auto text-xs">{JSON.stringify(revision.content, null, 2)}</pre></details>}
 {canWrite && (!revision || revision.status === 'draft') && <><label className="block">Version note<input minLength={4} maxLength={500} value={note} onChange={e => setNote(e.target.value)} className="block w-full border p-2"/></label><button disabled={busy || conflict || note.trim().length < 4 || !revision && detail.revisions.length > 0 && !base} onClick={() => void mutate('save')}>{ur ? 'مسودہ محفوظ کریں' : 'Save draft'}</button></>}
 {canWrite && revision?.status === 'draft' && <><button disabled={busy || conflict || dirty} onClick={() => void mutate('preview')}>{ur ? 'نمونے کی PDF بنائیں' : 'Generate synthetic PDF preview'}</button><label className="block">QA / retirement reason<input value={reason} maxLength={500} onChange={e => setReason(e.target.value)} className="block w-full border p-2"/></label><label className="block"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/> I reviewed the current revision and confirm this lifecycle action.</label><button disabled={busy || conflict || !previewCurrent || !confirmed || reason.trim().length < 4} onClick={() => void mutate('submit-qa')}>{ur ? 'آزاد جائزے کے لیے جمع کریں' : 'Submit for independent QA'}</button>{submissionHint && <p role="status">{submissionHint}</p>}<p className="text-sm">After submission, print and review the PDF on Template QA. Approve QA will publish the same revision automatically.</p></>}
 {revision?.status === 'pending_qa' && <p role="status">Awaiting physical QA. <Link prefetch={false} href="/admin/template-qa">Open Template QA</Link> to review the PDF. Approval publishes this revision automatically.</p>}
 {revision?.status === 'published' && <><p role="status">This revision is published. No additional QA submission or PDF generation is required. Product assignment is a separate action.</p>{canWrite && <><label className="block">QA / retirement reason<input value={reason} maxLength={500} onChange={e => setReason(e.target.value)} className="block w-full border p-2"/></label><label className="block"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/> I reviewed the current revision and confirm this lifecycle action.</label><button disabled={busy || conflict || dirty || !confirmed || reason.trim().length < 4} onClick={() => void mutate('retire')}>{ur ? 'شائع شدہ ریویژن ریٹائر کریں' : 'Retire published revision'}</button><p className="text-sm">Retirement requires backend publisher authorization and no active bindings. Rejections retain input.</p></>}</>}

 {previewCurrent && preview && <div className={styles.proof}><p>{ur ? 'نمونے کا فنگرپرنٹ' : 'Proof fingerprint'} <bdi>{preview.fingerprint}</bdi></p><a className={catalogStyles.link} href={preview.url} target="_blank" rel="noreferrer">{ur ? 'نمونے کی PDF کھولیں' : 'Open synthetic PDF preview'}</a></div>}</fieldset></section></AdminCard></div><TemplateBindings template={detail.template} revisions={revisions} canWrite={canWrite} ur={ur}/></>}</AdminPageContainer>;
}
