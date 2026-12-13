'use client';

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useRef, useState } from 'react';
import { AdminButton, AdminCard, AdminPageHeader } from './admin-ui';
import { AdminConfirmDialog } from './admin-confirm-dialog';
import { managementDate } from './admin-management';
import { PhoneOrIdentifierInput } from './phone-or-identifier-input';
import styles from './admin-management.module.css';

const fields = [
    ['bank_name', 'Bank name', 'بینک کا نام', 1, 160],
    ['account_title', 'Account title', 'اکاؤنٹ کا عنوان', 1, 160],
    ['account_number', 'Account number', 'اکاؤنٹ نمبر', 4, 80],
    ['raast_id', 'Raast ID', 'راست آئی ڈی', 4, 80],
    ['instructions_en', 'Instructions in English', 'انگریزی ہدایات', 1, 2000],
    ['instructions_ur', 'Instructions in Urdu', 'اردو ہدایات', 1, 2000],
] as const;
type Values = Record<typeof fields[number][0], string>;
type Instructions = Values & { version: string; approved_at: string };
const formValues = (active?: Instructions | null) =>
    Object.fromEntries(fields.map(([key]) => [key, active?.[key] ?? ''])) as Values;

export function PaymentInstructionsAdmin({ ur }: { ur: boolean }) {
    const [active, setActive] = useState<Instructions | null>();
    const [values, setValues] = useState(formValues());
    const [loadFailed, setLoadFailed] = useState(false);
    const [error, setError] = useState<number>();
    const [notice, setNotice] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const [saving, setSaving] = useState(false);
    const [resetVersion, setResetVersion] = useState(0);
    const submitted = useRef(false);
    const t = (en: string, u: string) => ur ? u : en;

    useEffect(() => {
        const controller = new AbortController();
        fetch('/admin/payment-instructions-api', { cache: 'no-store', redirect: 'error',
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) })
            .then(async response => {
                if (!response.ok) throw Error();
                return await response.json() as Instructions | null;
            }).then(value => {
                if (controller.signal.aborted) return;
                setActive(value);
                setValues(formValues(value));
            }).catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
        return () => controller.abort();
    }, []);

    async function publish() {
        if (submitted.current) return;
        submitted.current = true;
        setSaving(true);
        setError(undefined);
        setNotice(false);
        try {
            const response = await fetch('/admin/payment-instructions-api', {
                method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000),
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...values, confirm_publish: true }),
            });
            if (!response.ok) {
                setError(response.status);
                return;
            }
            const published = await response.json() as Instructions;
            setActive(published);
            setValues(formValues(published));
            setNotice(true);
        } catch {
            setError(503);
        } finally {
            submitted.current = false;
            setSaving(false);
            setConfirm(false);
        }
    }

    return <>
        <AdminPageHeader title={t('Payment instructions', 'ادائیگی کی ہدایات')}
            description={t('Manage the bank and Raast instructions used at checkout.', 'چیک آؤٹ پر دکھائی جانے والی بینک اور راست کی ہدایات کا انتظام کریں۔')}/>
        {loadFailed && <p role="alert" className={styles.notice}>{t('Could not load payment instructions.', 'ادائیگی کی ہدایات لوڈ نہیں ہو سکیں۔')}</p>}
        {active === undefined && !loadFailed && <SafeReturnLoader variant="section" ur={ur} message={t('Loading instructions…', 'ہدایات لوڈ ہو رہی ہیں…')}/>}
        {active !== undefined && <div className={styles.columns}>
            <AdminCard className={styles.section}>
                <h2>{t('Edit instructions', 'ہدایات میں ترمیم')}</h2>
                {error && <p role="alert" className={styles.notice}>
                    {error === 422 ? t('Check the required fields.', 'ضروری معلومات چیک کریں۔')
                        : error === 401 || error === 403 ? t('Publishing requires an authorized staff session.', 'اشاعت کے لیے مجاز عملے کا سیشن ضروری ہے۔')
                            : t('Publication could not be confirmed. Reload the current instructions before trying again.', 'اشاعت کی تصدیق نہیں ہو سکی۔ دوبارہ کوشش سے پہلے موجودہ ہدایات تازہ کریں۔')}
                </p>}
                {notice && <p className={styles.notice} role="status">{t('New instructions published.', 'نئی ہدایات شائع ہو گئیں۔')}</p>}
                <form className={styles.stack} onSubmit={event => { event.preventDefault(); setConfirm(true); }}>
                    <div className={styles.toolbar}>
                        {fields.slice(0, 4).map(([key, en, u, min, max]) => key === 'raast_id'
                            ? <div className={styles.field} key={key}>
                                <label htmlFor="payment-raast-id">{t(en, u)} <span aria-hidden="true">*</span></label>
                                <PhoneOrIdentifierInput key={`${active?.version}-${resetVersion}`}
                                    id="payment-raast-id" ur={ur} value={values[key]} disabled={saving}
                                    onChange={raast_id => setValues({ ...values, raast_id })}
                                    identifierLabel={t('Use a Raast identifier', 'راست آئی ڈی استعمال کریں')} />
                            </div>
                            : <label className={styles.field} key={key}>{t(en, u)}
                                <input required minLength={min} maxLength={max} dir={key === 'account_number' ? 'ltr' : 'auto'} autoComplete="off"
                                    value={values[key]} onChange={event => setValues({ ...values, [key]: event.target.value })}/>
                            </label>)}
                    </div>
                    {fields.slice(4).map(([key, en, u, min, max]) => <label className={styles.field} key={key}>{t(en, u)}
                        <textarea required minLength={min} maxLength={max} rows={3} dir={key === 'instructions_ur' ? 'rtl' : 'ltr'}
                            value={values[key]} onChange={event => setValues({ ...values, [key]: event.target.value })}/>
                    </label>)}
                    <div className={styles.actions}>
                        <AdminButton type="submit" loading={saving}>{t('Review and publish', 'جائزہ لے کر شائع کریں')}</AdminButton>
                        <AdminButton variant="outline" disabled={saving} onClick={() => { setValues(formValues(active)); setResetVersion(version => version + 1); setError(undefined); setNotice(false); }}>
                            {t('Reset changes', 'تبدیلیاں واپس کریں')}
                        </AdminButton>
                    </div>
                </form>
            </AdminCard>
            <AdminCard className={styles.section}>
                <h2>{t('Currently published', 'موجودہ شائع شدہ ہدایات')}</h2>
                {active ? <dl className={styles.facts}>
                    <div><dt>{t('Version', 'ورژن')}</dt><dd><bdi>{active.version}</bdi></dd></div>
                    <div><dt>{t('Published', 'اشاعت')}</dt><dd><bdi>{managementDate(active.approved_at, ur)}</bdi></dd></div>
                    {fields.map(([key, en, u]) => <div key={key}><dt>{t(en, u)}</dt><dd><bdi>{active[key]}</bdi></dd></div>)}
                </dl> : <p>{t('No instructions have been published.', 'ابھی کوئی ہدایات شائع نہیں ہوئیں۔')}</p>}
            </AdminCard>
        </div>}
        <AdminConfirmDialog isOpen={confirm} title={t('Publish payment instructions?', 'ادائیگی کی ہدایات شائع کریں؟')}
            message={[t('Future checkouts will use these bank, account and Raast details.', 'آئندہ چیک آؤٹ پر یہ بینک، اکاؤنٹ اور راست معلومات دکھائی جائیں گی۔'),
                ...fields.slice(0, 4).map(([key, en, u]) => t(en, u) + ' ' + values[key])].join(' · ')}
            confirmLabel={t('Publish instructions', 'ہدایات شائع کریں')} loading={saving}
            onConfirm={() => void publish()} onCancel={() => setConfirm(false)}/>
    </>;
}
