"use client";

import { SafeReturnLoader } from "./safereturn-loader";
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminButton, AdminCard, AdminEmptyState, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from './admin-ui';
import { parseLiveness, phase13Query } from '../lib/phase13-contract';
import management from './admin-management.module.css';
import styles from './admin-operations.module.css';

const staleAfter = 5 * 60 * 1000;
const dependencies = [
  ['Database readiness', 'ڈیٹابیس کی تیاری'], ['Authentication provider', 'توثیق فراہم کنندہ'],
  ['CPU utilization', 'سی پی یو کا استعمال'], ['Memory utilization', 'میموری کا استعمال'],
  ['Catalog media provider', 'کیٹلاگ میڈیا فراہم کنندہ'], ['Email delivery', 'ای میل کی ترسیل'],
  ['Private storage', 'نجی ذخیرہ'], ['Background workers', 'پس منظر کے ورکر'],
  ['Backups', 'بیک اپ'], ['Finance synchronization provider', 'مالی ہم آہنگی فراہم کنندہ'],
];

type Observation = {
  state: 'responded' | 'unavailable' | 'denied';
  completed: string;
  duration: number;
};

export function AdminSystemMonitoring({ ur = false, admitted = false }: { ur?: boolean; admitted?: boolean }) {
  return <AdminPageContainer>
    <AdminPageHeader title={ur ? 'نظام کی حالت' : 'System Health'}
      description={ur ? 'بیک اینڈ کے عمل کا براہِ راست جواب دیکھیں۔' : 'Check whether the backend process responds.'}/>
    {admitted ? <Liveness ur={ur}/> : <AdminEmptyState kind="restricted" ur={ur} title={ur ? 'براہِ راست جانچ غیر فعال ہے' : 'Live Liveness checks disabled'}/>}
    <AdminCard className={styles.panel}>
      <h2>{ur ? 'دیگر سگنلز' : 'Additional monitoring'}</h2>
      <p className={styles.hint}>{ur ? 'ان سگنلز کی علیحدہ جانچ دستیاب نہیں۔' : 'Independent checks are unavailable for these signals.'}</p>
      <dl className={management.facts}>{dependencies.map(([en, translation]) => <div key={en}>
        <dt>{ur ? translation : en}</dt><dd>{ur ? 'دستیاب نہیں' : 'Not Available'}</dd>
      </div>)}</dl>
    </AdminCard>
  </AdminPageContainer>;
}

function Liveness({ ur }: { ur: boolean }) {
  const [observation, setObservation] = useState<Observation | null>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const active = useRef<AbortController | null>(null);

  const check = useCallback(async () => {
    if (active.current || document.hidden) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    const started = performance.now();
    let state: Observation['state'] = 'unavailable';
    try {
      phase13Query(new URLSearchParams(location.search), 'liveness');
      const response = await fetch('/admin/system/api', {
        cache: 'no-store', redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      if (response.status === 401 || response.status === 403) state = 'denied';
      if (response.ok) {
        parseLiveness(await response.json());
        state = 'responded';
      }
    } catch {
      // The observation records the request failure without forwarding provider errors.
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
        setStale(false);
        setObservation({ state, completed: new Date().toISOString(), duration: Math.round(performance.now() - started) });
      }
    }
  }, []);

  useEffect(() => {
    function start() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', start);
      void check();
    }
    document.addEventListener('visibilitychange', start);
    start();
    return () => {
      document.removeEventListener('visibilitychange', start);
      const current = active.current;
      active.current = null;
      current?.abort();
    };
  }, [check]);

  useEffect(() => {
    if (!observation) return;
    const deadline = Date.parse(observation.completed) + staleAfter;
    const mark = () => { if (Date.now() >= deadline) setStale(true); };
    const timer = window.setTimeout(mark, Math.max(0, deadline - Date.now()));
    document.addEventListener('visibilitychange', mark);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', mark); };
  }, [observation]);

  const summary = observation?.state === 'denied'
    ? (ur ? 'موجودہ سیشن کو اس جانچ کی اجازت نہیں۔' : 'This session cannot run the liveness check.')
    : (ur ? 'بیک اینڈ کی رسائی کی تصدیق نہیں ہو سکی۔ دوبارہ کوشش کریں۔' : 'Backend reachability unconfirmed. Refresh to try again.');

  return <AdminCard className={styles.panel}>
    <div className={styles.summary}>
      <h2>{ur ? 'بیک اینڈ کے عمل کا جواب' : 'Backend process liveness'}</h2>
      <AdminButton variant="outline" disabled={busy} onClick={() => void check()}>{ur ? 'بیک اینڈ دوبارہ چیک کریں' : 'Refresh Backend Liveness'}</AdminButton>
    </div>
    <p className={styles.hint}>{ur ? 'یہ جانچ صرف عمل کے جواب کی پیمائش کرتی ہے۔' : 'This check measures process response only.'}</p>
    {busy && <SafeReturnLoader variant="section" ur={ur} message={ur ? 'جواب چیک کیا جا رہا ہے…' : 'Checking process response…'}/>}
    {observation?.state === 'responded' && <div>
      <AdminStatusBadge variant={stale || busy ? 'neutral' : 'success'} label={stale || busy ? (ur ? 'پچھلا جواب' : 'Previous response') : (ur ? 'عمل نے جواب دیا' : 'Process responded')}/>
      <p>{ur ? 'بیک اینڈ کے جواب کی حالت' : 'Backend liveness status:'} <bdi>ok</bdi></p>
    </div>}
    {observation && observation.state !== 'responded' && <p role="alert">{summary}</p>}
    {stale && <p className={styles.hint}>{ur ? 'یہ مشاہدہ پانچ منٹ سے پرانا ہے۔ نیا نتیجہ حاصل کرنے کے لیے تازہ کریں۔' : 'This observation is over five minutes old. Refresh for a current result.'}</p>}
    <dl className={management.facts}>
      <div><dt>{ur ? 'آخری جانچ کا وقت' : 'Last client check completed:'}</dt><dd>{observation ? <time dateTime={observation.completed}><bdi>{observation.completed}</bdi></time> : (ur ? 'جانچ نہیں ہوئی' : 'Not checked')}</dd></div>
      {observation && <div><dt>{ur ? 'براؤزر سے مکمل درخواست کا دورانیہ' : 'Browser round-trip duration'}</dt><dd><bdi>{observation.duration} ms</bdi></dd></div>}
    </dl>
  </AdminCard>;
}
