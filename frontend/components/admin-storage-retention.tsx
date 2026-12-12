"use client";

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AdminButton, AdminCard, AdminEmptyState, AdminLoading, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { ManagementMetrics, ManagementTable } from './admin-management';
import { useAdminRole } from './admin-shell';
import { artifactPage, canReadArtifacts, metadataQuery, type ArtifactRecord } from '../lib/finance-storage-contract';
import { useFinanceStorageRead } from '../lib/use-finance-storage-read';
import management from './admin-management.module.css';
import styles from './admin-operations.module.css';

const root = '/admin/storage';
const cleanFilters = { resource_type: '', order_id: '', job_id: '', limit: '50' };
const jobStates = {
  pending: ['Pending', 'زیرِ التوا'], leased: ['Assigned to a worker', 'ورکر کو تفویض'],
  retry: ['Retry queued', 'دوبارہ کوشش قطار میں'], completed: ['Completed', 'مکمل'], dead: ['Attempts ended', 'کوششیں ختم'],
};

function artifactLabel(type: ArtifactRecord['resource_type'], ur: boolean) {
  return type === 'print_artifact' ? (ur ? 'پرنٹ فائل' : 'Print artifact') : (ur ? 'ادائیگی کا ثبوت' : 'Payment evidence');
}

function Lifecycle({ row, ur }: { row: ArtifactRecord; ur: boolean }) {
  return <AdminStatusBadge variant={row.on_hold ? 'warning' : 'neutral'}
    label={row.deleted_at ? (ur ? 'حذف کا اندراج ہے' : 'Deletion recorded')
      : row.on_hold ? (ur ? 'برقرار رکھنے کی پابندی درج ہے' : 'Hold reported') : (ur ? 'کوئی حذف درج نہیں' : 'No deletion recorded')}/>;
}

export function AdminStorageRetention({ recordId, ur = false, admitted = false }: { recordId?: string; ur?: boolean; admitted?: boolean }) {
  const allowed = canReadArtifacts(useAdminRole().authenticatedRoles);
  return <AdminPageContainer>
    <AdminPageHeader title={recordId ? (ur ? 'نجی فائل کی تفصیل' : 'Storage Artifact Details') : (ur ? 'ذخیرہ اور برقرار رکھنا' : 'Storage & Retention')}
      description={ur ? 'نجی فائلوں کا میٹاڈیٹا، برقرار رکھنے کی حالت اور صفائی کے نتائج دیکھیں۔' : 'Review private artifact metadata, retention state and recorded cleanup.'}/>
    {!allowed ? <AdminEmptyState kind="denied" ur={ur}/>
      : !admitted ? <AdminEmptyState kind="restricted" ur={ur} title={ur ? 'ذخیرے کی براہِ راست معلومات غیر فعال ہیں' : 'Live Storage integration disabled'}/>
        : <Artifacts key={recordId ?? 'list'} recordId={recordId} ur={ur}/>}
  </AdminPageContainer>;
}

function Artifacts({ recordId, ur }: { recordId?: string; ur: boolean }) {
  const read = useFinanceStorageRead(true, artifactPage, recordId);
  const [filters, setFilters] = useState(cleanFilters);
  const [hold, setHold] = useState('all');
  const [invalid, setInvalid] = useState(false);
  const t = (en: string, translation: string) => ur ? translation : en;
  const page = read.data;
  const items = (page?.items ?? []).filter(row => recordId ? row.id === recordId.toLowerCase()
    : hold === 'all' || row.on_hold === (hold === 'held'));
  const suffix = read.query.current.size ? '?' + read.query.current : '';
  const columns = [
    t('Artifact ID', 'فائل کا شناختی نمبر'), t('Type', 'قسم'), t('Recorded state', 'درج شدہ حالت'), t('Size (bytes)', 'سائز (بائٹس)'),
    t('Retention until', 'برقرار رکھنے کی تاریخ'), t('Cleanup', 'صفائی'), t('Details', 'تفصیل'),
  ];

  useEffect(() => {
    try {
      const query = metadataQuery(new URLSearchParams(location.search), 'storage');
      setFilters({
        resource_type: query.get('resource_type') ?? '',
        order_id: query.get('order_id') ?? '',
        job_id: query.get('job_id') ?? '',
        limit: query.get('limit') ?? '50',
      });
    } catch {
      // The read hook displays the invalid query state.
    }
  }, []);

  function apply(reset = false) {
    try {
      const query = new URLSearchParams();
      if (reset) {
        setFilters(cleanFilters);
        setHold('all');
      } else {
        for (const [key, value] of Object.entries(filters)) if (value.trim()) query.set(key, value.trim());
      }
      const safe = metadataQuery(query, 'storage');
      setInvalid(false);
      void read.load(safe);
    } catch {
      setInvalid(true);
    }
  }

  const refresh = <AdminButton variant="outline" disabled={read.busy || read.error === 'invalid'} onClick={() => void read.load(read.query.current)}>
    {t('Refresh artifacts', 'فائلوں کا میٹاڈیٹا تازہ کریں')}
  </AdminButton>;

  return <>
    {recordId && <div className={styles.actions}>
      <Link className={management.link} href={root + suffix} prefetch={false}>{t('Back to Storage', 'ذخیرے پر واپس جائیں')}</Link>{refresh}
    </div>}
    {!recordId && <>
      <p className={styles.hint}>{t('The current inventory read spans commerce models. Use an order or print job reference to focus the result.', 'موجودہ فہرست میں مختلف تجارتی ماڈل شامل ہیں۔ نتائج محدود کرنے کے لیے آرڈر یا پرنٹ کام کا حوالہ درج کریں۔')}</p>
      {page && <ManagementMetrics items={[
        { label: t('Metadata records loaded', 'حاصل شدہ میٹاڈیٹا ریکارڈ'), value: page.items.length },
        { label: t('Holds reported in result', 'نتیجے میں درج پابندیاں'), value: page.items.filter(row => row.on_hold).length },
        { label: t('Deletions recorded in result', 'نتیجے میں درج حذف'), value: page.items.filter(row => row.deleted_at).length },
      ]}/>}
      <AdminCard className={styles.panel}>
        <form className={management.toolbar} onSubmit={event => { event.preventDefault(); apply(); }}>
          <label className={management.field}>{t('Artifact type', 'فائل کی قسم')}
            <select aria-label={t('Artifact type', 'فائل کی قسم')} value={filters.resource_type} onChange={event => setFilters({ ...filters, resource_type: event.target.value })}>
              <option value="">{t('All authorized types', 'تمام مجاز اقسام')}</option>
              <option value="print_artifact">{artifactLabel('print_artifact', ur)}</option>
              <option value="payment_evidence">{artifactLabel('payment_evidence', ur)}</option>
            </select>
          </label>
          <label className={management.field}>{t('Order reference', 'آرڈر کا حوالہ')}
            <input dir="ltr" autoComplete="off" maxLength={36} value={filters.order_id} onChange={event => setFilters({ ...filters, order_id: event.target.value })}/>
          </label>
          <label className={management.field}>{t('Print job reference', 'پرنٹ کام کا حوالہ')}
            <input dir="ltr" autoComplete="off" maxLength={36} value={filters.job_id} onChange={event => setFilters({ ...filters, job_id: event.target.value })}/>
          </label>
          <label className={management.field}>{t('Maximum records', 'ریکارڈ کی زیادہ سے زیادہ تعداد')}
            <select aria-label={t('Maximum records', 'ریکارڈ کی زیادہ سے زیادہ تعداد')} value={filters.limit} onChange={event => setFilters({ ...filters, limit: event.target.value })}>
              {[...new Set(['20', '50', '100', filters.limit])].sort((a, b) => Number(a) - Number(b)).map(limit => <option key={limit}>{limit}</option>)}
            </select>
          </label>
          <AdminButton type="submit" disabled={read.busy}>{t('Apply filters', 'فلٹر لگائیں')}</AdminButton>
          <AdminButton type="button" variant="outline" disabled={read.busy} onClick={() => apply(true)}>{t('Clear filters', 'فلٹر صاف کریں')}</AdminButton>
        </form>
        {invalid && <p role="alert">{t('Invalid filters. Enter complete UUIDs for order or job references.', 'فلٹر غلط ہیں۔ آرڈر یا پرنٹ کام کا مکمل UUID درج کریں۔')}</p>}
        <div className={management.toolbar}>
          <label className={management.field}>{t('Hold state (loaded records)', 'پابندی (حاصل شدہ ریکارڈ)')}
            <select aria-label={t('Hold state (loaded records)', 'پابندی (حاصل شدہ ریکارڈ)')} value={hold} onChange={event => setHold(event.target.value)}>
              <option value="all">{t('All', 'تمام')}</option><option value="held">{t('Hold reported', 'پابندی درج ہے')}</option>
              <option value="not-held">{t('No hold reported', 'کوئی پابندی درج نہیں')}</option>
            </select>
          </label>
          {refresh}
        </div>
      </AdminCard>
    </>}
    {read.busy && <AdminLoading ur={ur}/>}
    {read.error && <p role="alert">{read.error === 'denied'
      ? t('Access denied. Verify your staff session.', 'رسائی مسترد ہوئی۔ عملے کے سیشن کی تصدیق کریں۔')
      : read.error === 'invalid' ? t('Invalid record reference or filters.', 'ریکارڈ کا حوالہ یا فلٹر غلط ہے۔') : t('Artifact metadata unavailable. Refresh to try again.', 'فائل کا میٹاڈیٹا دستیاب نہیں۔ دوبارہ تازہ کریں۔')}</p>}
    {page && !items.length && <AdminEmptyState ur={ur} kind={page.items.length ? 'noMatches' : 'noRecords'}
      title={recordId ? t('Artifact unavailable in the linked result', 'منسلک نتیجے میں فائل دستیاب نہیں') : t('No artifacts in this result', 'اس نتیجے میں کوئی فائل نہیں')}/>}
    {!recordId && page && <AdminCard className={styles.panel}>
      {!!items.length && <ManagementTable columns={columns} label={t('Storage artifact metadata', 'نجی فائلوں کا میٹاڈیٹا')}>
        {items.map(row => {
          const cells = [
            <bdi key="id">{row.id}</bdi>, artifactLabel(row.resource_type, ur), <Lifecycle key="state" row={row} ur={ur}/>,
            <bdi key="size">{row.size_bytes ?? '—'}</bdi>, <bdi key="retention">{row.retention_until ?? '—'}</bdi>,
            row.cleanup_job ? jobStates[row.cleanup_job.status][ur ? 1 : 0] : '—',
            <Link key="detail" className={management.link} prefetch={false} href={root + '/' + row.id + suffix}>{t('View details', 'تفصیل دیکھیں')}</Link>,
          ];
          return <tr role="row" key={row.id}>{cells.map((cell, index) => <td role="cell" key={columns[index]} data-label={columns[index]}>{cell}</td>)}</tr>;
        })}
      </ManagementTable>}
      <p className={styles.hint}>{t('Records shown', 'دکھائے گئے ریکارڈ')} <bdi>{items.length} / {page.items.length}</bdi>. {t('The backend provides no cursor or complete total.', 'بیک اینڈ اگلا صفحہ یا مکمل تعداد فراہم نہیں کرتا۔')}</p>
    </AdminCard>}
    {recordId && items.map(row => <div className={styles.split} key={row.id}>
      <AdminCard className={styles.panel}>
        <h2>{t('Artifact metadata', 'فائل کا میٹاڈیٹا')}</h2>
        <div><Lifecycle row={row} ur={ur}/></div>
        <dl className={management.facts}>
          {[
            [columns[0], row.id], [columns[1], artifactLabel(row.resource_type, ur)], [t('Owner record reference', 'متعلقہ ریکارڈ کا حوالہ'), row.owner_id],
            [t('Format', 'فارمیٹ'), row.format], [columns[3], row.size_bytes], [columns[4], row.retention_until],
            [t('Deletion recorded at', 'حذف کے اندراج کا وقت'), row.deleted_at], [t('Hold reported', 'پابندی درج ہے'), row.on_hold ? t('Yes', 'ہاں') : t('No', 'نہیں')],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{value ?? '—'}</bdi></dd></div>)}
        </dl>
        <p className={styles.hint}>{t('Object availability requires a separate storage check.', 'فائل کی دستیابی جانچنے کے لیے ذخیرے کی علیحدہ جانچ درکار ہے۔')}</p>
      </AdminCard>
      <AdminCard className={styles.panel}>
        <h2>{t('Cleanup job metadata', 'صفائی کے کام کا میٹاڈیٹا')}</h2>
        {row.cleanup_job ? <dl className={management.facts}>{[
          [t('Job ID', 'کام کا شناختی نمبر'), row.cleanup_job.id], [t('Status', 'حالت'), jobStates[row.cleanup_job.status][ur ? 1 : 0]],
          [t('Attempts', 'کوششیں'), row.cleanup_job.attempt_count], [t('Recorded failure code', 'درج شدہ ناکامی کا کوڈ'), row.cleanup_job.last_error_code],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{value ?? '—'}</bdi></dd></div>)}</dl>
          : <p>{t('No cleanup job is reported.', 'صفائی کا کوئی کام درج نہیں۔')}</p>}
        <h3>{t('Retention actions unavailable', 'برقرار رکھنے کی کارروائیاں دستیاب نہیں')}</h3>
        <p className={styles.hint}>{t('Hold changes and cleanup retries remain restricted.', 'پابندی میں تبدیلی اور صفائی کی دوبارہ کوشش محدود ہے۔')}</p>
      </AdminCard>
    </div>)}
  </>;
}
