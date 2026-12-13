"use client";

import { SafeReturnLoader } from "./safereturn-loader";
import { useDeferredValue, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAdminRole } from './admin-shell';
import { AdminButton, AdminCard, AdminEmptyState, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { ManagementTable, managementDate } from './admin-management';
import { TemplateErrorNotice } from './template-error-notice';
import { templateRequest, templateError } from '../lib/admin-templates-client';
import type { TemplateRecord, TemplatePage } from '../lib/admin-templates-contract';
import styles from './admin-catalog-workspace.module.css';

const statuses = ['draft', 'active', 'retired'] as const;

export function templatePurpose(value: TemplateRecord['purpose'], ur: boolean) {
    return value === 'lost' ? (ur ? 'گمشدہ' : 'Lost') : (ur ? 'ایمرجنسی' : 'Emergency (ICE)');
}

export function TemplateRevisionBadge({ template, ur = false }: { template: TemplateRecord; ur?: boolean }) {
    const state = template.lifecycle_status;
    const labels = { draft: ur ? 'مسودہ' : 'Draft', active: ur ? 'فعال' : 'Active', retired: ur ? 'ریٹائرڈ' : 'Retired' };
    return <AdminStatusBadge label={labels[state]} variant={state === 'active' ? 'success' : state === 'draft' ? 'warning' : 'neutral'}/>;
}

export function PrintTemplatesList({ ur = false }: { ur?: boolean }) {
    const { authenticatedRoles } = useAdminRole();
    const canWrite = authenticatedRoles.includes('operations');
    const [page, setPage] = useState<TemplatePage | null>(null);
    const [purpose, setPurpose] = useState('');
    const [status, setStatus] = useState('');
    const [search, setSearch] = useState('');
    const [applied, setApplied] = useState({ purpose: '', status: '', cursors: [undefined] as (string | undefined)[] });
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState('');
    const query = useDeferredValue(search.trim().toLocaleLowerCase());
    const items = page?.items.filter(item => [item.name, item.key].join(' ').toLocaleLowerCase().includes(query)) ?? [];

    useEffect(() => {
        const controller = new AbortController();
        const cursor = applied.cursors.at(-1);
        const params = {
            limit: '20',
            ...(applied.purpose ? { purpose: applied.purpose } : {}),
            ...(applied.status ? { status: applied.status } : {}),
            ...(cursor ? { cursor } : {}),
        };
        setBusy(true);
        setError('');
        setPage(null);
        templateRequest<TemplatePage>('/admin/print-templates', { query: params, signal: controller.signal })
            .then(value => { if (!controller.signal.aborted) setPage(value); })
            .catch(cause => { if (!controller.signal.aborted) setError(templateError(cause, ur)); })
            .finally(() => { if (!controller.signal.aborted) setBusy(false); });
        return () => controller.abort();
    }, [applied, ur]);

    return <AdminPageContainer>
        <AdminPageHeader title={ur ? 'پرنٹ ٹیمپلیٹس' : 'Print templates'}
            description={ur ? 'پرنٹ ڈیزائن، ریویژنز اور جائزے کے لیے نمونے۔' : 'Manage print design revisions and synthetic proofs.'}
            actions={<>
                <Link prefetch={false} href="/admin/template-qa" className={styles.link}>{ur ? 'ٹیمپلیٹ جائزہ' : 'Template QA'}</Link>
                {canWrite && <Link prefetch={false} href="/admin/templates/new" className={styles.primaryLink}>{ur ? 'ٹیمپلیٹ بنائیں' : 'Create template'}</Link>}
            </>}/>
        <AdminCard>
            <form className={styles.toolbar} onSubmit={event => { event.preventDefault(); setApplied({ purpose, status, cursors: [undefined] }); }}>
                <label className={styles.search}>{ur ? 'صفحے پر تلاش' : 'Search this page'}<input type="search" maxLength={160} value={search} onChange={event => setSearch(event.target.value)} placeholder={ur ? 'نام یا ٹیمپلیٹ کلید' : 'Name or template key'}/></label>
                <label>{ur ? 'مقصد' : 'Purpose'}<select aria-label={ur ? 'مقصد کا فلٹر' : 'Purpose filter'} value={purpose} onChange={event => setPurpose(event.target.value)}>
                    <option value="">{ur ? 'تمام' : 'All'}</option><option value="lost">{templatePurpose('lost', ur)}</option><option value="ice">{templatePurpose('ice', ur)}</option>
                </select></label>
                <label>{ur ? 'حالت' : 'Status'}<select aria-label={ur ? 'حالت کا فلٹر' : 'Status filter'} value={status} onChange={event => setStatus(event.target.value)}>
                    <option value="">{ur ? 'تمام' : 'All'}</option>{statuses.map((value, index) => <option key={value} value={value}>{ur ? ['مسودہ', 'فعال', 'ریٹائرڈ'][index] : value}</option>)}
                </select></label>
                <AdminButton type="submit" variant="outline" disabled={busy}>{ur ? 'فلٹر لگائیں / تازہ کریں' : 'Apply filters / Refresh'}</AdminButton>
            </form>
            <p className={styles.scope}>{ur ? 'نام اور کلید کی تلاش موجودہ صفحے پر لاگو ہوتی ہے۔' : 'Name and key search apply to the current page.'}</p>
        </AdminCard>
        <TemplateErrorNotice message={error} ur={ur}/>
        {busy && <SafeReturnLoader variant="section" ur={ur} message={ur ? 'ٹیمپلیٹس لوڈ ہو رہے ہیں…' : 'Loading templates…'}/>}
        {page && <>
            {items.length ? <AdminCard><ManagementTable label={ur ? 'ٹیمپلیٹس' : 'Print templates'}
                columns={ur ? ['ٹیمپلیٹ', 'مقصد', 'حالت', 'ریکارڈ ورژن', 'تخلیق', 'کارروائی'] : ['Template', 'Purpose', 'Status', 'Record version', 'Created', 'Actions']}>
                {items.map(item => <tr key={item.template_id} role="row">
                    <td><strong dir="auto">{item.name}</strong><p className={styles.metadata}><bdi>{item.key}</bdi></p></td>
                    <td>{templatePurpose(item.purpose, ur)}</td><td><TemplateRevisionBadge template={item} ur={ur}/></td>
                    <td><bdi>{item.row_version}</bdi></td><td>{managementDate(item.created_at, ur)}</td>
                    <td><Link prefetch={false} href={'/admin/templates/' + item.template_id} className={styles.link}>{ur ? 'ریویژنز دیکھیں' : 'View revisions'}</Link></td>
                </tr>)}
            </ManagementTable></AdminCard> : <AdminEmptyState ur={ur} title={ur ? 'ان فلٹرز سے کوئی ٹیمپلیٹ نہیں ملا۔' : 'No templates match these filters.'}/>}
            <AdminCard><div className={styles.toolbarActions} style={{ padding: '1rem' }}>
                <AdminButton variant="outline" disabled={applied.cursors.length < 2} onClick={() => setApplied(value => ({ ...value, cursors: value.cursors.slice(0, -1) }))}>{ur ? 'پچھلا صفحہ' : 'Previous page'}</AdminButton>
                <AdminButton variant="outline" disabled={!page.next_cursor} onClick={() => {
                    if (page.next_cursor) setApplied(value => ({ ...value, cursors: [...value.cursors, page.next_cursor!] }));
                }}>{ur ? 'اگلا صفحہ' : 'Next page'}</AdminButton>
            </div></AdminCard>
        </>}
    </AdminPageContainer>;
}
