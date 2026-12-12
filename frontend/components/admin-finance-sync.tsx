"use client";

import Link from 'next/link';
import { useRef, useState } from 'react';
import { AdminButton, AdminCard, AdminEmptyState, AdminLoading, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { AdminConfirmDialog } from './admin-confirm-dialog';
import { ManagementMetrics, ManagementTable } from './admin-management';
import { useAdminRole } from './admin-shell';
import { canReadSync, syncPage, syncStates, syncRetryReceipt, type SyncRecord } from '../lib/finance-storage-contract';
import { useFinanceStorageRead } from '../lib/use-finance-storage-read';
import management from './admin-management.module.css';
import styles from './admin-operations.module.css';

const root = '/admin/finance/sheet-sync';
const statuses = {
  pending: ['Pending', 'زیرِ التوا'],
  retry: ['Retry queued', 'دوبارہ کوشش قطار میں ہے'],
  synced: ['Synced (recorded)', 'ہم آہنگی درج ہے'],
  failed: ['Failed', 'ناکام'],
};

function Badge({ value, ur }: { value: SyncRecord['status']; ur: boolean }) {
  return <AdminStatusBadge label={statuses[value][ur ? 1 : 0]} variant={value === 'failed' ? 'danger' : value === 'synced' ? 'success' : 'warning'}/>;
}

export function AdminFinanceSync({ syncId, ur = false, admitted = false, retryAdmitted = false }: {
  syncId?: string; ur?: boolean; admitted?: boolean; retryAdmitted?: boolean;
}) {
  const allowed = canReadSync(useAdminRole().authenticatedRoles);
  return <AdminPageContainer>
    <AdminPageHeader title={syncId ? (ur ? 'مالی ہم آہنگی کی تفصیل' : 'Finance Sync Details') : (ur ? 'مالی ہم آہنگی' : 'Finance Synchronization')}
      description={ur ? 'بیرونی مالی ہم آہنگی کے درج شدہ نتائج دیکھیں۔' : 'Review recorded outcomes from the external finance synchronization workflow.'}/>
    {!allowed ? <AdminEmptyState kind="denied" ur={ur}/>
      : !admitted ? <AdminEmptyState kind="restricted" ur={ur} title={ur ? 'مالی ہم آہنگی غیر فعال ہے' : 'Live Finance integration disabled'}/>
        : <SyncRecords key={syncId ?? 'list'} syncId={syncId} retryAdmitted={retryAdmitted} ur={ur}/>}
  </AdminPageContainer>;
}

function SyncRecords({ syncId, retryAdmitted, ur }: { syncId?: string; retryAdmitted: boolean; ur: boolean }) {
  const read = useFinanceStorageRead(false, syncPage, syncId);
  const [status, setStatus] = useState('all');
  const [reference, setReference] = useState('');
  const [previousCursors, setPreviousCursors] = useState<(string | null)[]>([]);
  const [selected, setSelected] = useState<SyncRecord | null>(null);
  const [sending, setSending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState('');
  const inFlight = useRef(false);
  const t = (en: string, translation: string) => ur ? translation : en;
  const page = read.data;
  const items = (page?.items ?? []).filter(row => syncId ? row.id === syncId.toLowerCase()
    : (status === 'all' || row.status === status) && [row.id, row.order_id].some(id => id.includes(reference.trim().toLowerCase())));
  const suffix = read.query.current.size ? '?' + read.query.current : '';
  const columns = [
    t('Sync ID', 'ہم آہنگی کا شناختی نمبر'), t('Order reference', 'آرڈر کا حوالہ'), t('Status', 'حالت'),
    t('Attempts', 'کوششیں'), t('Updated', 'تازہ کاری'), t('Last synced', 'آخری ہم آہنگی'), t('Details', 'تفصیل'),
  ];
  function openPage(cursor: string | null) {
    const query = new URLSearchParams(read.query.current);
    if (cursor) query.set('cursor', cursor);
    else query.delete('cursor');
    void read.load(query);
  }

  async function retry() {
    if (!selected || inFlight.current || uncertain || !retryAdmitted) return;
    inFlight.current = true;
    setSending(true);
    setNotice('');
    const id = selected.id;
    try {
      const response = await fetch(root + '/api', {
        method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, confirmed: true }),
      });
      if (!response.ok && [400, 404, 409, 422, 429].includes(response.status)) {
        setNotice(t('Retry refused. Review the refreshed synchronization state before another confirmation.', 'دوبارہ کوشش مسترد ہوئی۔ تصدیق سے پہلے تازہ حالت دیکھیں۔'));
        await read.load(read.query.current);
        return;
      }
      if ([401, 403].includes(response.status)) read.clear();
      if (response.status !== 202) throw new Error();
      syncRetryReceipt(await response.json(), id);
      setNotice(t('Retry queued. Check this record again for the synchronization result.', 'دوبارہ کوشش قطار میں ہے۔ نتیجے کے لیے ریکارڈ دوبارہ دیکھیں۔'));
      await read.load(read.query.current);
    } catch {
      setUncertain(true);
      setNotice(t('Retry outcome unknown. Refresh the record and seek an authorized review before resubmitting.', 'دوبارہ کوشش کا نتیجہ نامعلوم ہے۔ دوبارہ بھیجنے سے پہلے ریکارڈ تازہ کر کے مجاز جائزہ حاصل کریں۔'));
    } finally {
      setSelected(null);
      setSending(false);
      inFlight.current = false;
    }
  }

  const refresh = <AdminButton variant="outline" disabled={read.busy || sending || read.error === 'invalid'} onClick={() => void read.load(read.query.current)}>
    {t('Refresh sync records', 'ہم آہنگی کے ریکارڈ تازہ کریں')}
  </AdminButton>;

  return <>
    {syncId && <div className={styles.actions}>
      <Link className={management.link} href={root + suffix} prefetch={false}>{t('Back to Finance Synchronization', 'مالی ہم آہنگی پر واپس جائیں')}</Link>
      {refresh}
    </div>}
    {!syncId && <>
      {page && <ManagementMetrics items={syncStates.map(value => ({
        label: t(`${statuses[value][0]} on loaded page`, `موجودہ صفحہ: ${statuses[value][1]}`),
        value: page.items.filter(row => row.status === value).length,
      }))}/>}
      <AdminCard className={styles.panel}><div className={management.toolbar}>
        <label className={management.field}>{t('Status (this page)', 'حالت (موجودہ صفحہ)')}
          <select aria-label={t('Status (this page)', 'حالت (موجودہ صفحہ)')} value={status} onChange={event => setStatus(event.target.value)}>
            <option value="all">{t('All statuses', 'تمام حالتیں')}</option>
            {syncStates.map(value => <option key={value} value={value}>{statuses[value][ur ? 1 : 0]}</option>)}
          </select>
        </label>
        <label className={management.field}>{t('Reference (this page)', 'حوالہ (موجودہ صفحہ)')}
          <input dir="ltr" maxLength={36} value={reference} onChange={event => setReference(event.target.value)} autoComplete="off"/>
        </label>
        <AdminButton variant="outline" onClick={() => { setStatus('all'); setReference(''); }}>{t('Clear filters', 'فلٹر صاف کریں')}</AdminButton>
        {refresh}
      </div></AdminCard>
    </>}
    {read.busy && <AdminLoading ur={ur}/>}
    {read.error && <p role="alert">{read.error === 'denied'
      ? t('Access denied. Verify your staff session.', 'رسائی مسترد ہوئی۔ عملے کے سیشن کی تصدیق کریں۔')
      : read.error === 'invalid' ? t('Invalid record reference or filters.', 'ریکارڈ کا حوالہ یا فلٹر غلط ہے۔') : t('Synchronization metadata unavailable. Refresh to try again.', 'ہم آہنگی کی معلومات دستیاب نہیں۔ دوبارہ تازہ کریں۔')}</p>}
    {notice && <p role={uncertain ? 'alert' : 'status'}>{notice}</p>}
    {page && !items.length && <AdminEmptyState ur={ur} kind={page.items.length ? 'noMatches' : 'noRecords'}
      title={syncId ? t('Record unavailable on the linked page', 'منسلک صفحے پر ریکارڈ دستیاب نہیں') : t('No sync records match on this page', 'اس صفحے پر مماثل ریکارڈ نہیں')}/>}
    {!syncId && page && <AdminCard className={styles.panel}>
      {!!items.length && <ManagementTable columns={columns} label={t('Finance synchronization metadata', 'مالی ہم آہنگی کی معلومات')}>
        {items.map(row => {
          const cells = [
            <bdi key="id">{row.id}</bdi>, <bdi key="order">{row.order_id}</bdi>, <Badge key="status" value={row.status} ur={ur}/>,
            <bdi key="attempts">{row.attempt_count}</bdi>, <bdi key="updated">{row.updated_at}</bdi>, <bdi key="synced">{row.last_synced_at ?? '—'}</bdi>,
            <Link key="detail" className={management.link} prefetch={false} href={root + '/' + row.id + suffix}>{t('View details', 'تفصیل دیکھیں')}</Link>,
          ];
          return <tr role="row" key={row.id}>{cells.map((cell, index) => <td role="cell" key={columns[index]} data-label={columns[index]}>{cell}</td>)}</tr>;
        })}
      </ManagementTable>}
      <div className={management.pager}>
        <p className={styles.hint}>{t('Records shown', 'دکھائے گئے ریکارڈ')} <bdi>{items.length} / {page.items.length}</bdi></p>
        <div className={styles.actions}>
          <AdminButton variant="outline" disabled={!previousCursors.length || sending} onClick={() => {
            openPage(previousCursors.at(-1) ?? null);
            setPreviousCursors(previousCursors.slice(0, -1));
          }}>{t('Previous page', 'پچھلا صفحہ')}</AdminButton>
          <AdminButton variant="outline" disabled={!page.next_cursor || sending} onClick={() => {
            setPreviousCursors([...previousCursors, read.query.current.get('cursor')]);
            openPage(page.next_cursor);
          }}>{t('Next page', 'اگلا صفحہ')}</AdminButton>
        </div>
      </div>
    </AdminCard>}
    {syncId && items.map(row => <AdminCard key={row.id} className={styles.panel}>
      <h2>{t('Synchronization metadata', 'ہم آہنگی کی معلومات')}</h2>
      <div><Badge value={row.status} ur={ur}/></div>
      <dl className={management.facts}>
        {[
          [columns[0], row.id], [columns[1], row.order_id], [columns[3], row.attempt_count], [t('Export version', 'برآمد کا ورژن'), row.last_export_version],
          [columns[4], row.updated_at], [columns[5], row.last_synced_at], [t('Recorded failure code', 'درج شدہ ناکامی کا کوڈ'), row.last_error_code],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{value ?? '—'}</bdi></dd></div>)}
      </dl>
      <p className={styles.hint}>{t('These are recorded results. PostgreSQL remains authoritative for payment state.', 'یہ درج شدہ نتائج ہیں۔ ادائیگی کی اصل حالت پوسٹ گریس میں محفوظ ہے۔')}</p>
      {retryAdmitted ? <div>
        <AdminButton disabled={uncertain || sending || !['failed', 'retry'].includes(row.status)} onClick={() => setSelected(row)}>{t('Review sync retry', 'دوبارہ کوشش کا جائزہ')}</AdminButton>
      </div> : <p className={styles.hint}>{t('Retry is restricted pending provider and release approval.', 'فراہم کنندہ اور اجرا کی منظوری تک دوبارہ کوشش محدود ہے۔')}</p>}
    </AdminCard>)}
    <AdminConfirmDialog isOpen={!!selected} cancelLabel={t('Cancel', 'منسوخ کریں')} title={t('Confirm Finance Sync Retry', 'مالی ہم آہنگی کی دوبارہ کوشش کی تصدیق')}
      message={t('Queue one retry for the selected record? This can update the approved external spreadsheet.', 'منتخب ریکارڈ کے لیے ایک دوبارہ کوشش قطار میں شامل کریں؟ اس سے منظور شدہ بیرونی شیٹ اپ ڈیٹ ہو سکتی ہے۔')}
      confirmLabel={t('Queue sync retry', 'دوبارہ کوشش قطار میں شامل کریں')} loading={sending}
      onConfirm={() => void retry()} onCancel={() => { if (!sending) setSelected(null); }}/>
  </>;
}
