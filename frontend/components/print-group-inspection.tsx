'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AdminButton } from './admin-ui';
import { workflowRequest, type PhysicalQA } from '../lib/fulfillment-workflow';
import styles from './admin-print-jobs.module.css';

const checks = [
  ['scan_passed', 'QR codes scan correctly', 'کیو آر درست اسکین ہوتے ہیں'],
  ['logo_quiet_zone_passed', 'Artwork, logo and quiet zones are correct', 'ڈیزائن، لوگو اور خالی حاشیے درست ہیں'],
  ['bilingual_passed', 'English and Urdu are readable', 'انگریزی اور اردو پڑھنے کے قابل ہیں'],
  ['cutting_packaging_passed', 'Cutting and packaging are correct', 'کٹائی اور پیکنگ درست ہیں'],
  ['actual_scale_passed', 'Physical dimensions match actual scale', 'اصل سائز میں پیمائش درست ہے'],
] as const;

export function PrintGroupInspection({ jobId, t, ur, close, updated }: {
  ur: boolean;
  jobId: string; t: (en: string, ur: string) => string; close: () => void; updated: () => void;
}) {
  const [qa, setQa] = useState<PhysicalQA>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const last = useRef<{ body: string; key: string } | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    workflowRequest<PhysicalQA>('qa', jobId, { signal: stop.signal }).then(setQa)
      .catch(() => { if (!stop.signal.aborted) setError(t('Physical inspection is unavailable.', 'جسمانی جانچ دستیاب نہیں۔')); });
    return () => stop.abort();
  }, [jobId, t]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!qa || busy) return;
    const data = new FormData(event.currentTarget);
    const body = JSON.stringify({
      approved: data.get('result') === 'pass', artifact_sha256: qa.artifact_sha256,
      inspected_item_ids: data.getAll('item'),
      observed: qa.expected.map((entry, index) => ({
        tag_type: entry.tag_type, symbol_mm: entry.symbol_mm, copies: Number(data.get('copies' + index)),
      })),
      ...Object.fromEntries(checks.map(([name]) => [name, data.get(name) === 'on'])),
      reason: String(data.get('reason')).trim(),
    });
    if (last.current?.body !== body) last.current = { body, key: crypto.randomUUID() };
    setBusy(true); setError('');
    try {
      await workflowRequest('qa', jobId, {
        method: 'POST', body, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': last.current.key },
      });
      updated();
    } catch {
      setError(t('Check the observed counts and confirmations, then retry.', 'تعداد اور تصدیقات دیکھ کر دوبارہ کوشش کریں۔'));
    } finally { setBusy(false); }
  }

  return <>
    {error && <p role="alert" className={styles.notice}>{error}</p>}
    {!qa ? !error && <SafeReturnLoader variant="section" ur={ur} message={ur ? "جانچ لوڈ ہو رہی ہے" : "Loading inspection…"}/> : <form onSubmit={submit} className={styles.groupForm}>
      <p>{t('Sticker PDF checksum', 'اسٹیکر پی ڈی ایف چیک سم')} <bdi className={styles.mono}>{qa.artifact_sha256}</bdi></p>
      {qa.inspection_items.map(item => <label className={styles.check} key={item.id}>
        <input name="item" type="checkbox" value={item.id}/>{item.product_name_snapshot}
      </label>)}
      {qa.expected.map((entry, index) => <label key={index}>{entry.tag_type} · {entry.symbol_mm} mm · {t('Expected', 'متوقع')} {entry.copies}
        <input name={'copies' + index} type="number" min="1" max="5000" required/>
      </label>)}
      {checks.map(([key, en, ur]) => <label key={key} className={styles.check}><input name={key} type="checkbox"/>{t(en, ur)}</label>)}
      <label>{t('Inspection result', 'جانچ کا نتیجہ')}<select name="result" required defaultValue="">
        <option value="" disabled>{t('Select result', 'نتیجہ منتخب کریں')}</option>
        <option value="pass">{t('Pass', 'منظور')}</option><option value="fail">{t('Fail', 'نامنظور')}</option>
      </select></label>
      <label>{t('Inspection note', 'جانچ کا نوٹ')}<textarea name="reason" required minLength={4} maxLength={1000}/></label>
      <div className={styles.actions}>
        <AdminButton variant="secondary" disabled={busy} onClick={close}>{t('Cancel', 'منسوخ کریں')}</AdminButton>
        <AdminButton type="submit" loading={busy}>{t('Record inspection', 'جانچ درج کریں')}</AdminButton>
      </div>
    </form>}
  </>;
}
