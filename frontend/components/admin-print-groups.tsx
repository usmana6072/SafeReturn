'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AdminButton, AdminCard, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { PrintGroupInspection } from './print-group-inspection';
import type { ArtifactKind, Detail, Group, GroupPage, Pending } from '../lib/admin-print-groups-contract';
import { orderStatus } from '../lib/order-status';
import styles from './admin-print-jobs.module.css';

type Translate = (en: string, ur: string) => string;
type Command = { action: 'generate' } | { action: 'retry' | 'delete' | 'regenerate'; group: Group };
const endpoint = '/admin/print-jobs/group-api';
const labels: Record<string, [string, string]> = {
  queued: ['Queued', 'قطار میں'], rendering: ['Rendering', 'تیاری جاری'], uploading: ['Uploading', 'اپ لوڈ جاری'],
  ready: ['Ready', 'تیار'], failed: ['Generation failed', 'تیاری ناکام'], deleted: ['Deleted', 'حذف شدہ'],
  deletion_pending: ['Deletion pending', 'حذف باقی ہے'],
  cleanup_failed: ['Cleanup failed · retry scheduled', 'حذف ناکام، دوبارہ کوشش ہوگی'],
  allocated: ['Allocated', 'مختص'], reconciliation_pending: ['Needs review', 'جائزہ درکار'],
  stock_shortage: ['QR stock shortage', 'کیو آر اسٹاک کم ہے'],
  allocation_incomplete: ['QR allocation incomplete', 'کیو آر تخصیص نامکمل ہے'],
  settlement_unavailable: ['Verified settlement unavailable', 'تصدیق شدہ ادائیگی دستیاب نہیں'],
  financial_review: ['Financial review required', 'مالی جائزہ درکار ہے'],
  cancellation_review: ['Cancellation review required', 'منسوخی کا جائزہ درکار ہے'],
  template_review: ['Template review required', 'سانچے کا جائزہ درکار ہے'],
  production_exception: ['Production exception', 'تیاری میں رکاوٹ'],
  product_snapshot_unavailable: ['Product snapshot incomplete', 'مصنوعات کا ریکارڈ نامکمل ہے'],
  delivery_snapshot_unavailable: ['Delivery information incomplete', 'ترسیل کی معلومات نامکمل ہیں'],
  production_hold_or_invalid_allocation: ['Production hold or invalid allocation', 'تیاری یا تخصیص میں رکاوٹ'],
  REAUTH_REQUIRED: ['Sign in and complete MFA again before retrying.', 'دوبارہ سائن ان اور دو مرحلہ تصدیق کریں۔'],
  PRINT_GROUP_RETENTION_HOLD: ['A retention hold protects this group.', 'اس گروپ کو محفوظ رکھنے کی پابندی ہے۔'],
  PRINT_GROUP_PACKING_ACTIVE: ['Finish dispatch or resolve packing first.', 'پہلے پیکنگ یا روانگی مکمل کریں۔'],
  PRINT_GROUP_GENERATION_ACTIVE: ['Wait until generation finishes.', 'تیاری مکمل ہونے کا انتظار کریں۔'],
  PRINT_ELIGIBILITY_CHANGED: ['Eligible orders changed. Refresh and confirm again.', 'اہل آرڈر بدل گئے ہیں۔ تازہ کریں۔'],
  PRINT_PRODUCTION_DATA_INVALID: ['Check the production snapshots before retrying.', 'دوبارہ کوشش سے پہلے تیاری کا ریکارڈ دیکھیں۔'],
  GROUP_CAPACITY_EXCEEDED: ['The eligible orders exceed the generation limit.', 'اہل آرڈرز موجودہ حد سے زیادہ ہیں۔'],
  PRINT_GROUP_BINDING_CHANGED: ['Order or delivery data changed. Review this group.', 'آرڈر یا ترسیل کی معلومات بدل گئی ہیں۔'],
  VERSION_MISMATCH: ['This group changed. Refresh before continuing.', 'گروپ بدل گیا ہے۔ پہلے تازہ کریں۔'],
  FORBIDDEN: ['Your session does not permit this action.', 'آپ کے سیشن کو اجازت نہیں ہے۔'],
  PRINT_GROUP_ARTIFACT_UNAVAILABLE: ['The PDF is unavailable.', 'پی ڈی ایف دستیاب نہیں ہے۔'],
  group_storage_upload_failed: ['Cloudinary upload failed', 'کلاؤڈینری اپ لوڈ ناکام'],
  group_storage_delete_failed: ['Cloudinary deletion failed', 'کلاؤڈینری پر حذف ناکام'],
};
function label(code: string, t: Translate) { return labels[code] ? t(...labels[code]) : code.replaceAll('_', ' '); }
function date(value: string | null, ur: boolean) {
  return value ? new Date(value).toLocaleString(ur ? 'ur-PK' : 'en-PK', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi',
  }) : '—';
}
function downloadLabel(kind: ArtifactKind, t: Translate) {
  return kind === 'stickers' ? t('Download Sticker PDF', 'اسٹیکر پی ڈی ایف ڈاؤن لوڈ') : t('Download Delivery PDF', 'ترسیل پی ڈی ایف ڈاؤن لوڈ');
}
function badge(group: Group, t: Translate) {
  return <AdminStatusBadge label={label(group.status, t)} variant={group.status === 'ready' ? 'success'
    : group.status.includes('failed') ? 'danger' : group.status === 'deleted' ? 'neutral' : 'info'}/>;
}
function retention(group: Group, t: Translate) {
  if (group.held) return t('Retention hold', 'تحفظ کی پابندی');
  if (group.deletion_source === 'manual') return t('Manual deletion', 'دستی حذف');
  if (group.deletion_source === 'all_delivered') return t('All orders delivered', 'تمام آرڈر پہنچ گئے');
  return t('Until all delivered', 'تمام آرڈر پہنچنے تک');
}
async function read<T>(action: string, params: Record<string, string> = {}, options?: RequestInit): Promise<T> {
  const response = await fetch(endpoint + '?' + new URLSearchParams({ action, ...params }), {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(50000), ...options,
  });
  if (!response.ok) {
    const code = (await response.json().catch(() => null))?.error?.code ?? 'PRINT_GROUPS_UNAVAILABLE';
    throw Object.assign(new Error(code), { status: response.status });
  }
  return response.json();
}
function PrintGroupDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}>
    <section className={styles.body}><h2>{title}</h2>{children}</section>
  </dialog>;
}
function Table({ columns, children }: { columns: string[]; children: ReactNode }) {
  return <div className={styles.scroll} tabIndex={0}><table>
    <thead><tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
    <tbody>{children}</tbody></table></div>;
}
function PendingTable({ items, t, ur }: { items: Pending['items']; t: Translate; ur: boolean }) {
  return <Table columns={[t('Order', 'آرڈر'), t('Payment verified', 'ادائیگی کی تصدیق'), t('QR identities', 'کیو آر شناختیں'), t('Copies', 'نقول'), t('Allocation', 'تخصیص'), t('Eligibility', 'اہلیت')]}>
    {items.map(item => <tr key={item.order_id}>
      <td><Link href={'/admin/orders/' + item.order_id}><bdi>{item.order_number}</bdi></Link></td>
      <td>{date(item.verified_at, ur)}</td><td>{item.logical_count}</td><td>{item.copy_count}</td>
      <td>{item.allocation_state ? label(item.allocation_state, t) : '—'}</td>
      <td>{item.blocker ? label(item.blocker, t) : t('Eligible', 'اہل')}</td>
    </tr>)}
  </Table>;
}
function Menu({ reference, title, children }: { reference: string; title: string; children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ left: number; top: number; above: boolean }>();
  return <div onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setAnchor(undefined); }}
    onKeyDown={event => { if (event.key === 'Escape') { setAnchor(undefined); button.current?.focus(); } }}>
    <button ref={button} className={styles.dots} aria-label={title + ' ' + reference} aria-expanded={!!anchor}
      onClick={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const above = window.innerHeight - bounds.bottom < 220;
        setAnchor(anchor ? undefined : { left: Math.max(8, Math.min(bounds.left, window.innerWidth - 241)), top: above ? bounds.top : bounds.bottom, above });
      }}>⋮</button>
    {anchor && <div className={styles.menuPanel} style={{ left: anchor.left, top: anchor.top, transform: anchor.above ? 'translateY(-100%)' : undefined }}
      onClick={event => { if ((event.target as HTMLElement).closest('button,a')) { setAnchor(undefined); button.current?.focus(); } }}>{children}</div>}
  </div>;
}

export function AdminPrintGroups({ ur, groupId, orderId }: { ur: boolean; groupId?: string; orderId?: string }) {
  const t = useCallback<Translate>((en, translation) => ur ? translation : en, [ur]);
  const [pending, setPending] = useState<Pending>();
  const [groups, setGroups] = useState<GroupPage>();
  const [detail, setDetail] = useState<Detail>();
  const [pendingOffset, setPendingOffset] = useState(0);
  const [offset, setOffset] = useState(0);
  const [history, setHistory] = useState(false);
  const [command, setCommand] = useState<Command>();
  const [inspection, setInspection] = useState<Detail['orders'][number]>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(true);
  const [downloads, setDownloads] = useState<ReadonlySet<string>>(() => new Set());
  const activeRead = useRef<AbortController | null>(null);
  const refreshCurrent = useRef<(() => Promise<void>) | null>(null);
  const submitting = useRef(false);
  const last = useRef<{ value: string; key: string } | null>(null);

  const refresh = useCallback(async (background = false) => {
    if (background && activeRead.current) return;
    activeRead.current?.abort();
    const controller = new AbortController();
    activeRead.current = controller;
    const init = { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(50000)]) };
    setReading(true);
    try {
      if (groupId) {
        const record = await read<Detail>('detail', { id: groupId }, init);
        if (!controller.signal.aborted) setDetail(record);
      }
      else {
        const [waiting, records] = await Promise.all([
          read<Pending>('pending', { offset: String(pendingOffset) }, init),
          read<GroupPage>('list', { history: String(history), offset: String(offset), ...(orderId ? { orderId } : {}) }, init),
        ]);
        if (!controller.signal.aborted) { setPending(waiting); setGroups(records); }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const failure = error as Error & { status?: number };
        if (failure.status === 401 || failure.status === 403) {
          setPending(undefined);
          setGroups(undefined);
          setDetail(undefined);
        }
        setError(failure.message);
        controller.abort();
      }
    } finally {
      if (activeRead.current === controller) {
        activeRead.current = null;
        setReading(false);
      }
    }
  }, [groupId, pendingOffset, history, offset, orderId]);
  useEffect(() => {
    refreshCurrent.current = refresh;
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(true); }, 5000);
    return () => {
      activeRead.current?.abort();
      activeRead.current = null;
      refreshCurrent.current = null;
      window.clearInterval(timer);
    };
  }, [refresh]);
  function open(value: Command) { setError(''); setNotice(''); setCommand(value); }
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!command || submitting.current) return;
    const { action } = command;
    const params: Record<string, string> = action === 'generate' ? {} : { id: command.group.id };
    const data = new FormData(event.currentTarget);
    const body = JSON.stringify({ confirmed: true, ...(action === 'generate' ? {} : { revision: command.group.revision }),
      ...(action === 'delete' ? { reason: String(data.get('reason')).trim() } : {}),
      ...(action === 'regenerate' ? { unprinted_confirmed: data.get('unprinted') === 'on' } : {}) });
    const value = JSON.stringify({ action, params, body });
    if (value !== last.current?.value) last.current = { value, key: crypto.randomUUID() };
    submitting.current = true; setBusy(true); setError('');
    try {
      const result = await read<{ status: string; reference?: string }>(action, params, {
        method: 'POST', body, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': last.current.key },
      });
      last.current = null; setCommand(undefined);
      setNotice(result.status === 'empty' ? t('No eligible orders were available.', 'کوئی اہل آرڈر نہیں تھا۔')
        : [result.reference, label(result.status, t)].filter(Boolean).join(' · '));
      await refreshCurrent.current?.();
    } catch (error) { setError((error as Error).message); }
    finally { submitting.current = false; setBusy(false); }
  }
  async function download(group: Group, kind: ArtifactKind) {
    const key = group.id + ':' + kind;
    if (downloads.has(key)) return;
    setDownloads(previous => new Set(previous).add(key));
    setError('');
    try {
      const response = await fetch(endpoint + '?' + new URLSearchParams({ action: kind, id: group.id }), {
        method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(50000),
      });
      if (!response.ok) throw Error((await response.json().catch(() => null))?.error?.code ?? 'PRINT_GROUP_ARTIFACT_UNAVAILABLE');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url; link.download = `${group.reference}-${kind}.pdf`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setError((error as Error).message); }
    finally {
      setDownloads(previous => {
        const pending = new Set(previous);
        pending.delete(key);
        return pending;
      });
    }
  }
  function downloadButton(group: Group, kind: ArtifactKind, detailed = false) {
    const loading = downloads.has(group.id + ':' + kind);
    const content = loading ? <SafeReturnLoader variant="inline" ur={ur} message={ur ? "ڈاؤن لوڈ جاری ہے" : "Downloading…"}/> : downloadLabel(kind, t);
    const onClick = () => void download(group, kind);
    return detailed ? <AdminButton key={kind} variant="secondary" disabled={loading} aria-busy={loading} onClick={onClick}>{content}</AdminButton>
      : <button key={kind} disabled={loading} aria-busy={loading} onClick={onClick}>{content}</button>;
  }
  function actions(group: Group, canDelete: boolean) {
    return <Menu reference={group.reference} title={t('Actions for', 'گروپ کے اعمال')}>
      <Link prefetch={false} href={'/admin/print-jobs?groupId=' + group.id}>{t('View Group Details', 'گروپ کی تفصیلات دیکھیں')}</Link>
      {group.status === 'ready' && (['stickers', 'delivery'] as const).map(kind => downloadButton(group, kind))}
      {group.status === 'failed' && <button onClick={() => open({ action: 'retry', group })}>{t('Retry Generation', 'تیاری دوبارہ کریں')}</button>}
      {canDelete && !group.held && ['ready', 'failed'].includes(group.status) && <div className={styles.menuDanger}>
        <button onClick={() => open({ action: 'delete', group })}>{t('Delete Print Group', 'پرنٹ گروپ حذف کریں')}</button>
      </div>}
    </Menu>;
  }
  const errorText = error && (labels[error] ? label(error, t) : t('Print Jobs are unavailable. Refresh to try again.', 'پرنٹ کام دستیاب نہیں۔ دوبارہ کوشش کے لیے تازہ کریں۔'));
  const selected = command && command.action !== 'generate' ? command.group : undefined;
  const eligibleRows = pending?.items.filter(item => !item.blocker) ?? [];
  const blockedRows = pending?.items.filter(item => item.blocker) ?? [];
  const title = command?.action === 'delete' ? t('Delete Print Group', 'پرنٹ گروپ حذف کریں')
    : command?.action === 'retry' ? t('Retry Generation', 'تیاری دوبارہ کریں')
    : command?.action === 'regenerate' ? t('Regenerate unprinted orders', 'غیر مطبوعہ آرڈرز دوبارہ تیار کریں')
    : t('Generate PDFs', 'پی ڈی ایف تیار کریں');
  return <div className={styles.screen} dir={ur ? 'rtl' : 'ltr'}><AdminPageContainer>
    <AdminPageHeader title={groupId ? t('Print Group Details', 'پرنٹ گروپ کی تفصیلات') : t('Print Jobs', 'پرنٹ کام')}
      description={detail?.reference}
      actions={groupId ? <Link href="/admin/print-jobs">{t('Back to Print Jobs', 'پرنٹ کام پر واپس')}</Link> : <>
        <Link href={'/admin/print-jobs?legacy=1' + (orderId ? '&orderId=' + orderId : '')}>{t('Legacy Print Jobs', 'پرانے پرنٹ کام')}</Link>
        <AdminButton className={styles.primary} disabled={!pending?.enabled || !pending.eligible_count || busy}
          onClick={() => open({ action: 'generate' })}>{t('Generate PDFs', 'پی ڈی ایف تیار کریں')}</AdminButton>
      </>}/>
    {errorText && !command && <p role="alert" className={styles.notice}>{errorText}</p>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {!groupId && pending && groups && <>
      <div className={styles.metrics}>{[
        [t('Orders awaiting generation', 'تیاری کے منتظر آرڈرز'), pending.eligible_count],
        [t('Sticker copies awaiting generation', 'تیاری کے منتظر اسٹیکرز'), pending.copy_count],
        [t('Blocked orders', 'رکے ہوئے آرڈرز'), pending.blocked_count],
        [t('Active groups', 'فعال گروپس'), groups.counts.active],
        [t('Failed groups', 'ناکام گروپس'), groups.counts.failed],
        [t('Ready groups', 'تیار گروپس'), groups.counts.ready],
        [t('Completed cleanup', 'حذف مکمل'), groups.counts.completed],
      ].map(([name, count]) => <AdminCard key={name}><div className={styles.metric}>{name}<strong>{count}</strong></div></AdminCard>)}</div>
      {!pending.enabled && <p className={styles.notice}>{t('Consolidated generation is paused.', 'مشترکہ تیاری فی الحال معطل ہے۔')}</p>}
      <AdminCard><section className={styles.body}>
        <h2>{t('Awaiting Generation', 'تیاری کا انتظار')}</h2>
        {eligibleRows.length > 0 && <PendingTable items={eligibleRows} t={t} ur={ur}/>}
        {blockedRows.length > 0 && <>
          <h2>{t('Blocked orders', 'رکے ہوئے آرڈرز')}</h2>
          <PendingTable items={blockedRows} t={t} ur={ur}/>
        </>}
        {!pending.items.length && <p>{t('No orders are awaiting generation.', 'کوئی آرڈر تیاری کا منتظر نہیں۔')}</p>}
        <div className={styles.actions}>
          <AdminButton variant="secondary" disabled={!pendingOffset} onClick={() => setPendingOffset(Math.max(0, pendingOffset - pending.limit))}>{t('Previous', 'پچھلا')}</AdminButton>
          <AdminButton variant="secondary" disabled={pendingOffset + pending.limit >= pending.eligible_count + pending.blocked_count} onClick={() => setPendingOffset(pendingOffset + pending.limit)}>{t('Next', 'اگلا')}</AdminButton>
        </div>
      </section></AdminCard>
      <AdminCard><section className={styles.body}>
        <h2>{t('Print Groups', 'پرنٹ گروپس')}</h2>
        <div className={styles.actions}>
          <AdminButton variant={history ? 'secondary' : 'primary'} aria-pressed={!history} onClick={() => { setHistory(false); setOffset(0); }}>{t('Active records', 'فعال ریکارڈ')}</AdminButton>
          <AdminButton variant={history ? 'primary' : 'secondary'} aria-pressed={history} onClick={() => { setHistory(true); setOffset(0); }}>{t('Deleted records', 'حذف شدہ ریکارڈ')}</AdminButton>
          <AdminButton variant="secondary" onClick={() => { setError(''); void refresh(); }}>{t('Refresh', 'تازہ کریں')}</AdminButton>
        </div>
        {orderId && <Link href="/admin/print-jobs">{t('Show all groups', 'تمام گروپس دکھائیں')}</Link>}
        {groups.items.length ? <Table columns={[t('Actions', 'اعمال'), t('Group', 'گروپ'), t('Orders', 'آرڈرز'), t('QRs / copies', 'کیو آر / نقول'), t('Status', 'حالت'), t('PDFs', 'پی ڈی ایف'), t('Delivered', 'پہنچ گئے'), t('Retention', 'تحفظ')]}>
          {groups.items.map(group => <tr key={group.id}>
            <td>{actions(group, groups.can_delete)}</td>
            <td><Link href={'/admin/print-jobs?groupId=' + group.id}><bdi>{group.reference}</bdi></Link><p>{date(group.created_at, ur)}</p></td>
            <td>{group.order_count}</td><td>{group.logical_count} / {group.copy_count}</td>
            <td>{badge(group, t)}{group.failure_code && <p>{label(group.failure_code, t)}</p>}</td>
            <td>{group.status === 'ready' ? t('Both available', 'دونوں دستیاب') : '—'}</td>
            <td>{group.delivered_count} / {group.order_count}</td><td>{retention(group, t)}</td>
          </tr>)}
        </Table> : <p>{t('No print group records in this view.', 'اس منظر میں کوئی پرنٹ گروپ نہیں۔')}</p>}
        <div className={styles.actions}>
          <AdminButton variant="secondary" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 20))}>{t('Previous', 'پچھلا')}</AdminButton>
          <AdminButton variant="secondary" disabled={!groups.has_more} onClick={() => setOffset(offset + 20)}>{t('Next', 'اگلا')}</AdminButton>
        </div>
      </section></AdminCard>
    </>}
    {detail && <>
      <AdminCard><section className={styles.body}>
        <div className={styles.actions}>{actions(detail, detail.can_delete)}{badge(detail, t)}
          {detail.status === 'ready' && (['stickers', 'delivery'] as const).map(kind => downloadButton(detail, kind, true))}
          {detail.can_delete && detail.recoverable_count > 0 && <AdminButton variant="secondary" onClick={() => open({ action: 'regenerate', group: detail })}>{t('Regenerate unprinted orders', 'غیر مطبوعہ آرڈرز دوبارہ تیار کریں')}</AdminButton>}
        </div>
        <dl className={styles.facts}>{[
          [t('Delivered', 'پہنچ گئے'), `${detail.delivered_count} / ${detail.order_count}`],
          [t('Sticker copies', 'اسٹیکر کی نقول'), detail.copy_count], [t('Attempts', 'کوششیں'), detail.attempts],
          [t('Created', 'درخواست'), date(detail.created_at, ur)], [t('Ready', 'تیار'), date(detail.ready_at, ur)],
          [t('Retention', 'تحفظ'), retention(detail, t)],
          ...(detail.deleted_at ? [[t('Deleted', 'حذف شدہ'), date(detail.deleted_at, ur)]] : []),
          ...(detail.deletion_requested_at ? [[t('Deletion requested', 'حذف کی درخواست'), date(detail.deletion_requested_at, ur)]] : []),
          ...(detail.deletion_reason ? [[t('Deletion reason', 'حذف کی وجہ'), detail.deletion_reason]] : []),
          ...(detail.deletion_requested_by ? [[t('Requested by', 'درخواست گزار'), detail.deletion_requested_by]] : []),
        ].map(([key, value]) => <div key={key}><dt>{key}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>
        {detail.failure_code && <p className={styles.notice}>{label(detail.failure_code, t)}</p>}
        <h2>{t('PDF artifacts', 'پی ڈی ایف فائلیں')}</h2>
        {detail.artifacts.map(file => <p key={file.kind}><bdi className={styles.mono}>{file.filename}</bdi>
          {file.size_bytes && ` · ${file.size_bytes.toLocaleString()} B`}
          {file.deleted_at ? ` · ${t('Deleted', 'حذف شدہ')}` : file.uploaded_at ? ` · ${t('Verified upload', 'اپ لوڈ کی تصدیق')}` : ` · ${t('Awaiting upload', 'اپ لوڈ باقی ہے')}`}
          {file.sha256_hex && <><br/><bdi className={styles.mono}>{file.sha256_hex}</bdi></>}</p>)}
      </section></AdminCard>
      <AdminCard><section className={styles.body}>
        <h2>{t('Orders in document sequence', 'دستاویز میں آرڈرز کی ترتیب')}</h2>
        <Table columns={[t('Position', 'ترتیب'), t('Order', 'آرڈر'), t('Copies', 'نقول'), t('Physical QA', 'جسمانی جانچ'), t('Shipment', 'ترسیل')]}>
          {detail.orders.map(item => <tr key={item.order_id}>
            <td>{item.sequence}</td><td><Link href={'/admin/orders/' + item.order_id}><bdi>{item.order_number}</bdi></Link></td><td>{item.copy_count}</td>
            <td>{item.qa_approved === true ? t('Passed', 'منظور') : item.qa_approved === false ? t('Inspection failed', 'جانچ ناکام') : t('Awaiting inspection', 'جانچ کا انتظار')}
              {detail.status === 'ready' && item.qa_approved !== true && !item.shipment_status && <AdminButton variant="secondary" onClick={() => setInspection(item)}>{t('Inspect print', 'پرنٹ کی جانچ کریں')}</AdminButton>}</td>
            <td><Link href={'/admin/orders/' + item.order_id + '/shipment'}>{orderStatus(item.shipment_status ?? item.fulfillment_status, ur)}</Link></td>
          </tr>)}
        </Table>
      </section></AdminCard>
    </>}
    {reading && !pending && !detail && <SafeReturnLoader variant="section" ur={ur} message={ur ? "پرنٹ کام لوڈ ہو رہے ہیں" : "Loading Print Jobs…"}/>}
    {command && <PrintGroupDialog title={title} close={() => { if (!busy) setCommand(undefined); }}>
      <form onSubmit={confirm} className={styles.groupForm}>
        {command.action === 'generate' && <>
          <p>{pending?.eligible_count} {t('eligible orders', 'اہل آرڈرز')} · {pending?.copy_count} {t('sticker copies', 'اسٹیکر کی نقول')}</p>
          <p>{t('Confirmation uses all orders eligible at acceptance. It creates exactly two private PDFs for stickers and delivery information.', 'تصدیق کے وقت تمام اہل آرڈرز کے لیے دو نجی پی ڈی ایف بنیں گی۔ ایک اسٹیکرز اور دوسری ترسیل کے لیے۔')}</p>
        </>}
        {selected && <p><bdi>{selected.reference}</bdi> · {label(selected.status, t)}</p>}
        {command.action === 'delete' && selected && <>
          <p>{t('Orders', 'آرڈرز')} {selected.order_count} · {t('Delivered', 'پہنچ گئے')} {selected.delivered_count} · {t('Undelivered', 'باقی')} {selected.order_count - selected.delivered_count}</p>
          {selected.delivered_count < selected.order_count && <p className={styles.deleteWarning} role="alert">{t('Some orders are undelivered. Deletion may interrupt printing, physical QA, packaging or fulfillment.', 'کچھ آرڈرز ابھی نہیں پہنچے۔ حذف کرنے سے طباعت، جانچ، پیکنگ یا ترسیل رک سکتی ہے۔')}</p>}
          <p>{t('Both PDFs become unavailable. Order, payment, shipment and QA history is retained.', 'دونوں پی ڈی ایف دستیاب نہیں رہیں گی۔ آرڈر، ادائیگی، ترسیل اور جانچ کا ریکارڈ محفوظ رہے گا۔')}</p>
          <ul>{(['stickers', 'delivery'] as const).map(kind => <li key={kind}><bdi className={styles.mono}>{selected.reference}-{kind}.pdf</bdi></li>)}</ul>
          <label>{t('Deletion reason', 'حذف کی وجہ')}<textarea name="reason" required minLength={4} maxLength={500} rows={3}/></label>
        </>}
        {command.action === 'retry' && <p>{t('Retry the same orders in the same sequence.', 'انہی آرڈرز اور اسی ترتیب کے ساتھ دوبارہ کوشش کریں۔')}</p>}
        {command.action === 'regenerate' && <label className={styles.check}><input type="checkbox" name="unprinted" required/>
          {t('I confirm that the eligible orders were never printed.', 'میں تصدیق کرتا ہوں کہ اہل آرڈرز کبھی نہیں چھپے۔')}</label>}
        {errorText && <p className={styles.notice} role="alert">{errorText}</p>}
        <div className={styles.actions}>
          <AdminButton variant="secondary" disabled={busy} onClick={() => { setCommand(undefined); setError(''); }}>{t('Cancel', 'منسوخ کریں')}</AdminButton>
          <AdminButton variant={command.action === 'delete' ? 'destructive' : 'primary'} type="submit" loading={busy}>
            {command.action === 'delete' ? t('Delete Both PDFs', 'دونوں پی ڈی ایف حذف کریں') : title}</AdminButton>
        </div>
      </form>
    </PrintGroupDialog>}
    {inspection && <PrintGroupDialog title={t('Physical QA', 'جسمانی جانچ') + ' ? ' + inspection.order_number} close={() => setInspection(undefined)}>
      <PrintGroupInspection ur={ur} jobId={inspection.job_id} t={t} close={() => setInspection(undefined)}
        updated={() => { setInspection(undefined); void refresh(); }}/>
    </PrintGroupDialog>}
  </AdminPageContainer></div>;
}
