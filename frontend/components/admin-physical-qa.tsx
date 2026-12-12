'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { AdminButton, AdminCard, AdminStatusBadge } from './admin-ui';
import { AdminConfirmDialog } from './admin-confirm-dialog';
import { ManagementTable } from './admin-management';
import { productionText } from './admin-production';
import { productionCommandError, useProductionCommand } from './admin-production-command';
import { workflowRequest, type PhysicalQA } from '../lib/fulfillment-workflow';
import type { Detail } from '../lib/admin-print-jobs-contract';
import styles from './admin-management.module.css';
import production from './admin-production.module.css';

const checks = [
    ['scan_passed', 'Scanned every QR code on the physical print', 'پرنٹ پر ہر QR کوڈ اسکین کیا'],
    ['actual_scale_passed', 'Checked actual print scale', 'اصل پرنٹ پیمانہ چیک کیا'],
    ['logo_quiet_zone_passed', 'Checked logo and QR quiet zone', 'لوگو اور QR کے خالی حاشیے کو چیک کیا'],
    ['bilingual_passed', 'Checked English and Urdu text', 'انگریزی اور اردو متن چیک کیا'],
    ['cutting_packaging_passed', 'Checked cutting and packaging', 'کٹائی اور پیکنگ چیک کی'],
] as const;

export function AdminPhysicalQA({ detail, orderNumber, ur, onRecorded }: {
    detail: Detail; orderNumber?: string; ur: boolean; onRecorded: (approved: boolean, reason: string) => void;
}) {
    const [snapshot, setSnapshot] = useState<PhysicalQA>();
    const [readError, setReadError] = useState<unknown>();
    const [issue, setIssue] = useState('');
    const [draft, setDraft] = useState<{ body: string; approved: boolean; reason: string }>();
    const [confirm, setConfirm] = useState(false);
    const [recorded, setRecorded] = useState(false);
    const command = useProductionCommand();
    const t = productionText(ur);
    const jobId = detail.id;

    useEffect(() => {
        const abort = new AbortController();
        workflowRequest<PhysicalQA>('qa', jobId, { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20000)]) })
            .then(value => {
                if (abort.signal.aborted) return;
                if (value.job_id !== jobId || value.order_id !== detail.order_id || !/^[a-f0-9]{64}$/.test(value.artifact_sha256) ||
                    !['ready','downloaded','qa_passed'].includes(value.status) ||
                    !Array.isArray(value.expected) || !value.expected.length || value.expected.length > 50 ||
                    !Array.isArray(value.inspection_items) || !value.inspection_items.length || value.inspection_items.length > 50)
                    throw Error('Invalid physical inspection projection');
                setSnapshot(value);
            })
            .catch(error => { if (!abort.signal.aborted) setReadError(error); });
        return () => abort.abort();
    }, [jobId, detail.order_id]);

    function review(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (command.busy || !snapshot) return;
        if (command.uncertain && draft) { setConfirm(true); return; }
        const form = new FormData(event.currentTarget);
        const approved = form.get('decision') === 'approve';
        const checkValues = Object.fromEntries(checks.map(([key]) => [key, form.get(key) === 'on']));
        const inspected = form.getAll('inspection_item').map(String);
        const observed = snapshot.expected.flatMap((row, index) => {
            const symbol_mm = String(form.get('size_' + index) ?? '').trim();
            const count = String(form.get('copies_' + index) ?? '').trim();
            return symbol_mm || count ? [{ tag_type: row.tag_type, symbol_mm, copies: Number(count) }] : [];
        });
        const reason = String(form.get('reason') ?? '').trim();
        if (!['approve','fail'].includes(String(form.get('decision'))) || reason.length < 4 ||
            !observed.length || observed.some(row => !/^[0-9]{2,3}(?:\.[0-9]{1,2})?$/.test(row.symbol_mm) ||
                !Number.isInteger(row.copies) || row.copies < 1 || row.copies > 5000)) {
            setIssue(t('Enter a decision, a reason, and at least one complete measured size and copy count.',
                'فیصلہ، وجہ اور کم از کم ایک مکمل پیمائش اور تعداد درج کریں۔'));
            return;
        }
        const group = (rows: PhysicalQA['expected']) => {
            const amounts = new Map<string, number>();
            for (const row of rows) {
                const key = row.tag_type + ':' + Number(row.symbol_mm);
                amounts.set(key, (amounts.get(key) ?? 0) + row.copies);
            }
            return JSON.stringify([...amounts].sort());
        };
        if (approved && (!Object.values(checkValues).every(Boolean) ||
            inspected.length !== snapshot.inspection_items.length || group(observed) !== group(snapshot.expected))) {
            setIssue(t('Approval requires matching measurements and copy counts, every inspection check, and every logical item.',
                'منظوری کے لیے متوقع پیمائش، درست تعداد، تمام جانچیں اور ہر منطقی شے کی تصدیق ضروری ہے۔'));
            return;
        }
        setIssue('');
        setDraft({ approved, reason, body: JSON.stringify({ approved, artifact_sha256: snapshot.artifact_sha256,
            observed, ...checkValues, inspected_item_ids: inspected, reason }) });
        setConfirm(true);
    }

    async function submit() {
        if (!draft) return;
        await command.run(draft.body, async key => {
            const result = await workflowRequest<{ approved: boolean; status: string }>('qa', jobId, {
                method: 'POST', body: draft.body, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
            });
            if (result.approved !== draft.approved || result.status !== (draft.approved ? 'qa_passed' : 'failed')) throw Error();
            setRecorded(true);
            onRecorded(result.approved, draft.reason);
        }, (error, uncertain) => setIssue(productionCommandError(error, uncertain, ur)));
        setConfirm(false);
    }

    const columns = [t('Purpose', 'مقصد'), t('Expected size', 'متوقع سائز'), t('Expected copies', 'متوقع تعداد')];
    const purpose = (kind: string) => kind === 'ice' ? t('Emergency ICE', 'ہنگامی رابطہ') : t('Lost & Found', 'گمشدہ اور ملنے والی اشیاء');
    return <section id="physical-qa" className={styles.stack}>
        <h2>{t('Physical quality assurance', 'عملی معیار کی جانچ')}</h2>
        {readError ? <p className={styles.notice} role="alert">{productionCommandError(readError, false, ur)}</p>
            : !snapshot ? <p role="status">{t('Loading inspection requirements…', 'جانچ کی شرائط لوڈ ہو رہی ہیں…')}</p>
            : <div className={styles.columns}>
                <AdminCard className={styles.section}>
                    <h3>{t('Inspection reference', 'جانچ کا حوالہ')}</h3>
                    <p><bdi>{orderNumber ?? detail.order_id}</bdi> · {t('Revision', 'ورژن')} <bdi>{detail.job_revision}</bdi></p>
                    <p>SHA-256 <bdi className={production.identifier}>{snapshot.artifact_sha256}</bdi></p>
                    <ManagementTable label={t('Expected measurements', 'متوقع پیمائش')} columns={columns}>
                        {snapshot.expected.map(row => <tr role="row" key={row.tag_type + row.symbol_mm}>
                            <td role="cell" data-label={columns[0]}>{purpose(row.tag_type)}</td>
                            <td role="cell" data-label={columns[1]}><bdi>{row.symbol_mm} mm</bdi></td>
                            <td role="cell" data-label={columns[2]}><bdi>{row.copies}</bdi></td>
                        </tr>)}
                    </ManagementTable>
                    <p>{t('Logical inspection items', 'جانچ کی منطقی اشیاء')} <bdi>{snapshot.inspection_items.length}</bdi></p>
                </AdminCard>
                <AdminCard className={styles.section}>
                    {snapshot.status === 'qa_passed' ? <AdminStatusBadge variant="success" label={t('Physical inspection passed', 'عملی جانچ کامیاب')}/>
                     : recorded ? null : <form className={styles.stack} onSubmit={review}>
                        <h3>{t('Record physical observations', 'عملی مشاہدات درج کریں')}</h3>
                        {issue && <p role="alert" className={styles.notice}>{issue}</p>}
                        <fieldset className={production.fieldset} disabled={command.busy || command.uncertain}>
                            <legend>{t('Measured sizes and counts', 'ناپے گئے سائز اور تعداد')}</legend>
                            {snapshot.expected.map((row, index) => <div className={styles.toolbar} key={row.tag_type + row.symbol_mm}>
                                <p>{purpose(row.tag_type)} <bdi>{row.symbol_mm} mm</bdi></p>
                                <label className={styles.field}>{t('Measured mm', 'ناپی گئی ملی میٹر')}
                                    <input name={'size_' + index} dir="ltr" inputMode="decimal" placeholder="mm" maxLength={6}/>
                                </label>
                                <label className={styles.field}>{t('Observed copies', 'دیکھی گئی تعداد')}
                                    <input name={'copies_' + index} dir="ltr" type="number" min={1} max={5000}/>
                                </label>
                            </div>)}
                        </fieldset>
                        <fieldset className={production.fieldset} disabled={command.busy || command.uncertain}>
                            <legend>{t('Inspection checklist', 'جانچ کی فہرست')}</legend>
                            {checks.map(([key, en, u]) => <label className={production.check} key={key}><input type="checkbox" name={key}/> {t(en, u)}</label>)}
                            {snapshot.inspection_items.map((item, index) => <label className={production.check} key={item.id}>
                                <input type="checkbox" name="inspection_item" value={item.id}/>
                                {t('Inspected item', 'جانچی گئی شے')} <bdi>{index + 1}</bdi> · <bdi>{item.product_name_snapshot}</bdi> · {purpose(item.qr_type_snapshot)}
                            </label>)}
                        </fieldset>
                        <fieldset className={production.fieldset} disabled={command.busy || command.uncertain}>
                            <legend>{t('Record the outcome', 'نتیجہ درج کریں')}</legend>
                            <label className={styles.field}>{t('Inspection decision', 'جانچ کا فیصلہ')}
                                <select name="decision" required defaultValue=""><option value="">{t('Select a decision', 'فیصلہ منتخب کریں')}</option>
                                    <option value="approve">{t('Pass inspection', 'جانچ منظور کریں')}</option>
                                    <option value="fail">{t('Fail inspection', 'جانچ ناکام درج کریں')}</option>
                                </select>
                            </label>
                            <label className={styles.field}>{t('Inspection reason', 'جانچ کی وجہ')}
                                <textarea name="reason" required minLength={4} maxLength={1000} rows={2}/>
                            </label>
                        </fieldset>
                        <AdminButton type="submit" loading={command.busy}>{command.uncertain
                            ? t('Retry same inspection', 'وہی جانچ دوبارہ بھیجیں') : t('Review inspection decision', 'جانچ کے فیصلے کا جائزہ لیں')}</AdminButton>
                    </form>}
                </AdminCard>
            </div>}
        <AdminConfirmDialog isOpen={confirm} loading={command.busy} variant={draft?.approved ? 'primary' : 'danger'}
            title={draft?.approved ? t('Confirm passed inspection', 'کامیاب جانچ کی تصدیق') : t('Confirm failed inspection', 'ناکام جانچ کی تصدیق')}
            message={[orderNumber ?? detail.order_id, t('Revision', 'ورژن') + ' ' + detail.job_revision,
                draft?.approved ? t('Record approval against this PDF checksum.', 'منظوری اس پی ڈی ایف چیک سم کے ساتھ درج کریں۔')
                    : t('Record this revision as failed.', 'اس ورژن کی ناکامی درج کریں۔')].join(' · ')}
            onConfirm={() => void submit()} onCancel={() => setConfirm(false)}/>
    </section>;
}
