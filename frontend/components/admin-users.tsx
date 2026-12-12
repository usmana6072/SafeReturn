"use client";

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminButton, AdminCard, AdminEmptyState, AdminLoading, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { ManagementPager, ManagementTable } from './admin-management';
import { useAdminRole } from './admin-shell';
import { AdminUserDetails } from './admin-user-details';
import { directoryPage, directoryCount, directoryDetail, selectedFilters, directoryError, DirectoryError } from '../lib/admin-user-directory-client';
import { canReadUserDirectory, type Filters } from '../lib/users-contract';
import management from './admin-management.module.css';
import styles from './admin-operations.module.css';

const empty = { user_id: '', email_verified: '', provider_access: '' };
const noFilters: Filters = { user_id: null, email_verified: null, provider_access: null };

type Read<T> = { busy: true } | { busy: false; data: T } | { busy: false; error: unknown };

function useDirectoryRead<T>(request: (signal: AbortSignal) => Promise<T>): Read<T> {
  const [result, setResult] = useState<{ request: typeof request; read: Read<T> } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    request(controller.signal).then(
      data => { if (!controller.signal.aborted) setResult({ request, read: { busy: false, data } }); },
      error => { if (!controller.signal.aborted) setResult({ request, read: { busy: false, error } }); },
    );
    return () => controller.abort();
  }, [request]);
  return result?.request === request ? result.read : { busy: true };
}

function errorText(error: unknown, ur: boolean) {
  if (!ur) return directoryError(error);
  const status = error instanceof DirectoryError ? error.status : 503;
  switch (status) {
    case 401: return 'صارفین کی فہرست دیکھنے کے لیے دوبارہ سائن ان کریں۔';
    case 403: return 'عملیات اور سکیورٹی منتظم کے کردار اور کثیر مرحلہ تصدیق درکار ہیں۔';
    case 404: return 'صارف کا ریکارڈ نہیں ملا یا اس تک رسائی دستیاب نہیں۔';
    case 422: return 'صارف کا مکمل UUID اور درست فلٹر درج کریں۔';
    case 429: return 'درخواستوں کی حد پوری ہو گئی ہے۔ کچھ دیر بعد دوبارہ کوشش کریں۔';
    default: return 'صارفین کی معلومات دستیاب نہیں۔ دوبارہ کوشش کریں۔';
  }
}

function providerLabel(banned: boolean, ur: boolean) {
  return banned ? (ur ? 'ممنوع' : 'Banned') : (ur ? 'غیر ممنوع' : 'Not banned');
}

export function AdminUsers({ userId, ur = false }: { userId?: string; ur?: boolean }) {
  const allowed = canReadUserDirectory(useAdminRole().authenticatedRoles);
  return <AdminPageContainer>
    <AdminPageHeader title={userId === undefined ? (ur ? 'صارفین کی فہرست' : 'User Directory') : (ur ? 'صارف کی تفصیل' : 'User Details')}
      description={ur ? 'صارفین کے اندراج اور اکاؤنٹ کی مجاز معلومات۔' : 'Review authorized registration and account status information.'}
      actions={userId !== undefined && <Link className={management.link} prefetch={false} href="/admin/users">{ur ? 'صارفین کی فہرست پر واپس جائیں' : 'Back to Users'}</Link>}/>
    {!allowed ? <AdminEmptyState kind="denied" ur={ur}/> : userId === undefined ? <UserList ur={ur}/> : <UserDetail key={userId} id={userId} ur={ur}/>}
  </AdminPageContainer>;
}

function UserDetail({ id, ur }: { id: string; ur: boolean }) {
  const [refresh, setRefresh] = useState(0);
  const read = useDirectoryRead(useCallback((signal: AbortSignal) => directoryDetail(id, signal), [id, refresh]));

  return <>
    <div className={styles.actions}><AdminButton variant="outline" disabled={read.busy} onClick={() => setRefresh(n => n + 1)}>
      {ur ? 'صارف کی معلومات تازہ کریں' : 'Refresh User'}
    </AdminButton></div>
    {read.busy ? <AdminLoading ur={ur}/> : 'error' in read ? <p role="alert">{errorText(read.error, ur)}</p> : <AdminUserDetails detail={read.data} ur={ur}/>}
  </>;
}

function UserList({ ur }: { ur: boolean }) {
  const [raw, setRaw] = useState(empty);
  const [filters, setFilters] = useState(noFilters);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [refresh, setRefresh] = useState(0);
  const [inputError, setInputError] = useState(false);
  const cursor = cursors.at(-1) ?? null;
  const list = useDirectoryRead(useCallback((signal: AbortSignal) => directoryPage(filters, cursor, signal), [filters, cursor, refresh]));
  const total = useDirectoryRead(useCallback((signal: AbortSignal) => directoryCount(filters, signal), [filters, refresh]));
  const denial = [list, total].find(read => 'error' in read && read.error instanceof DirectoryError && [401, 403].includes(read.error.status));
  const columns = ur
    ? ['صارف کا شناختی نمبر', 'اندراج کا وقت', 'ای میل کی تصدیق', 'فراہم کنندہ کی رسائی', 'تفصیل']
    : ['User ID', 'Registered at', 'Email verification', 'Provider access', 'Details'];

  function apply(clear = false) {
    try {
      const next = clear ? noFilters : selectedFilters({ ...raw, user_id: raw.user_id.trim() });
      if (clear) setRaw(empty);
      if (Object.keys(next).some(key => next[key as keyof Filters] !== filters[key as keyof Filters])) setFilters(next);
      setCursors([null]);
      setInputError(false);
    } catch {
      setInputError(true);
    }
  }

  const page = 'data' in list ? list.data : null;
  const count = 'data' in total ? total.data : null;
  const next = page?.next_cursor;
  const filtered = Object.values(filters).some(value => value !== null);

  return <>
    <AdminCard className={styles.panel}>
      <div className={styles.summary}>
        <div aria-busy={total.busy}>
          <h2>{ur ? 'مماثل اندراجات' : 'Matching registrations'}</h2>
          {denial || !count ? <p>{total.busy ? (ur ? 'تعداد معلوم کی جا رہی ہے…' : 'Loading count…') : (ur ? 'تعداد دستیاب نہیں' : 'Count unavailable')}</p>
            : <><strong><bdi>{count.count.is_exact ? count.count.value : `${count.count.value}+`}</bdi>{!count.count.is_exact && (ur ? ' (کم از کم)' : ' (lower bound)')}</strong>
              <p className={styles.hint}>{ur ? 'تعداد کا مشاہدہ' : 'Count as of'} <bdi>{count.as_of}</bdi></p></>}
        </div>
        <AdminButton variant="outline" disabled={list.busy || total.busy} onClick={() => {
          setCursors([null]); setRefresh(n => n + 1);
        }}>{ur ? 'فہرست تازہ کریں' : 'Refresh Users'}</AdminButton>
      </div>
      <p className={styles.hint}>{ur ? 'تعداد میں صرف محفوظ شدہ، غیر گمنام اندراجات شامل ہیں۔ تعداد اور فہرست الگ وقت پر حاصل ہوتی ہیں۔' : 'Counts retained, non-anonymous registrations. The count and list are observed separately.'}</p>
      {'error' in total && !denial && <p role="alert">{errorText(total.error, ur)}</p>}
    </AdminCard>
    <AdminCard className={styles.panel}>
      <form className={management.toolbar} onSubmit={event => { event.preventDefault(); apply(); }}>
        <label className={management.field}>{ur ? 'صارف کا مکمل UUID' : 'Exact user UUID'}
          <input dir="ltr" autoComplete="off" maxLength={36} aria-invalid={inputError} value={raw.user_id}
            onChange={event => { setRaw({ ...raw, user_id: event.target.value }); setInputError(false); }}/>
        </label>
        <label className={management.field}>{ur ? 'ای میل کی تصدیق' : 'Email verified'}
          <select aria-label={ur ? 'ای میل کی تصدیق' : 'Email verified'} value={raw.email_verified} onChange={event => setRaw({ ...raw, email_verified: event.target.value })}>
            <option value="">{ur ? 'تمام' : 'Any'}</option><option value="true">{ur ? 'تصدیق شدہ' : 'Verified'}</option>
            <option value="false">{ur ? 'غیر مصدقہ' : 'Not verified'}</option>
          </select>
        </label>
        <label className={management.field}>{columns[3]}
          <select aria-label={columns[3]} value={raw.provider_access} onChange={event => setRaw({ ...raw, provider_access: event.target.value })}>
            <option value="">{ur ? 'تمام' : 'Any'}</option><option value="banned">{providerLabel(true, ur)}</option>
            <option value="not_banned">{providerLabel(false, ur)}</option>
          </select>
        </label>
        <AdminButton type="submit">{ur ? 'فلٹر لگائیں' : 'Apply filters'}</AdminButton>
        <AdminButton type="button" variant="outline" onClick={() => apply(true)}>{ur ? 'فلٹر صاف کریں' : 'Clear filters'}</AdminButton>
      </form>
      {inputError && <p role="alert">{errorText(new DirectoryError(422), ur)}</p>}
    </AdminCard>
    {denial && 'error' in denial ? <p role="alert">{errorText(denial.error, ur)}</p>
      : list.busy ? <AdminLoading ur={ur}/>
        : 'error' in list ? <p role="alert">{errorText(list.error, ur)}</p>
          : page && <AdminCard className={styles.panel}>
            <p className={styles.hint}>{ur ? 'تازہ ترین اندراج پہلے۔ فہرست کا مشاہدہ' : 'Newest registration first. List as of'} <bdi>{page.as_of}</bdi></p>
            {page.items.length ? <ManagementTable columns={columns} label={ur ? 'صارفین کی فہرست' : 'User directory'}>
              {page.items.map(user => {
                const details = ur ? 'تفصیل دیکھیں' : 'View Details';
                const cells = [
                  <bdi key="id">{user.user_id}</bdi>,
                  <bdi key="time">{user.registered_at}</bdi>,
                  user.email_verified ? (ur ? 'تصدیق شدہ' : 'Verified') : (ur ? 'غیر مصدقہ' : 'Not verified'),
                  <AdminStatusBadge key="access" variant={user.provider_access === 'banned' ? 'warning' : 'neutral'} label={providerLabel(user.provider_access === 'banned', ur)}/>,
                  <Link key="detail" className={management.link} prefetch={false} href={'/admin/users/' + user.user_id}
                    aria-label={ur ? `صارف ${user.user_id} کی تفصیل` : `View Details for ${user.user_id}`}>{details}</Link>,
                ];
                return <tr role="row" key={user.user_id}>{cells.map((cell, index) => <td role="cell" key={columns[index]} data-label={columns[index]}>{cell}</td>)}</tr>;
              })}
            </ManagementTable> : <AdminEmptyState ur={ur} kind={filtered ? 'noMatches' : 'noRecords'} title={ur ? 'کوئی صارف نہیں ملا' : 'No matching users'}/>}
            <ManagementPager count={page.items.length} busy={list.busy} ur={ur}
              previous={cursors.length > 1 ? () => setCursors(path => path.slice(0, -1)) : undefined}
              next={next ? () => setCursors(path => [...path, next]) : undefined}/>
          </AdminCard>}
  </>;
}
