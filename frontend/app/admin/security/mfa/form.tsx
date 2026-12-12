"use client";

import { useActionState } from 'react';
import { AdminButton } from '../../../../components/admin-ui';
import management from '../../../../components/admin-management.module.css';
import styles from '../../../../components/admin-operations.module.css';
import { mfaAction, type MfaState } from './actions';

const urErrors: Record<string, string> = {
  rate_limited: 'بہت زیادہ کوششیں ہو چکی ہیں۔ کچھ دیر انتظار کریں۔',
  session_expired: 'آپ کا سیشن ختم ہو گیا ہے۔ دوبارہ سائن ان کریں۔',
  network_changed: 'نیٹ ورک کنکشن بدل گیا ہے۔ مستحکم کنکشن پر دوبارہ کوشش کریں۔',
  policy_denied: 'سکیورٹی پالیسی نے تصدیق مسترد کر دی۔ اپنے سکیورٹی ذمہ دار سے رابطہ کریں۔',
  factor_missing: 'یہ توثیق کار دستیاب نہیں۔ دوبارہ سائن ان کریں یا سکیورٹی ذمہ دار سے رابطہ کریں۔',
  challenge_expired: 'تصدیق کی مدت ختم ہو گئی۔ نیا کوڈ استعمال کریں۔',
  code_rejected: 'کوڈ غلط ہے یا اس کی مدت ختم ہو گئی ہے۔ نیا کوڈ آزمائیں۔',
  format: 'توثیق کار کا چھ ہندسوں والا کوڈ درج کریں۔',
  exists: 'ایک توثیق کار پہلے سے موجود ہے۔ اس کی تصدیق کریں یا بحالی کی ہدایات دیکھیں۔',
  unavailable: 'تصدیق دستیاب نہیں۔ دوبارہ سائن ان کریں یا سکیورٹی ذمہ دار سے رابطہ کریں۔',
};

export function MfaForm({ factors, returnTo, ur }: { factors: { id: string; status: string }[]; returnTo: string; ur: boolean }) {
  const [state, action, pending] = useActionState<MfaState, FormData>(mfaAction, {});
  const linked = state.factor ?? factors[0]?.id;
  return <form action={action} aria-busy={pending}>
    <input type="hidden" name="returnTo" value={returnTo}/>
    {state.error && <p role="alert">{ur ? (urErrors[state.errorCode ?? 'unavailable'] ?? urErrors.unavailable) : state.error}</p>}
    {state.secret && <div>
      <p>{ur ? 'اپنی توثیق کار ایپ میں QR اسکین کریں یا یہ سیٹ اپ کلید درج کریں۔ اسے محفوظ رکھیں۔' : 'Scan the QR code or enter this setup key in your authenticator app. Keep it private.'}</p>
      {state.qr && <img src={state.qr} alt={ur ? 'توثیق کار کے سیٹ اپ کا QR' : 'Authenticator setup QR code'} width={176} height={176}/>}
      <code dir="ltr" className={styles.setupKey}>{state.secret}</code>
    </div>}
    {linked ? <>
      <label className={management.field}>{ur ? 'توثیق کار' : 'Authenticator'}
        <select name="factor" aria-label={ur ? 'توثیق کار' : 'Authenticator'} key={linked} defaultValue={linked}>
          {state.factor && !factors.some(factor => factor.id === state.factor) && <option value={state.factor}>{ur ? 'نیا توثیق کار' : 'New authenticator'}</option>}
          {factors.map((factor, index) => <option key={factor.id} value={factor.id}>
            {ur ? `توثیق کار ${index + 1} (${factor.status === 'verified' ? 'تصدیق شدہ' : 'زیرِ تکمیل'})` : `Authenticator ${index + 1} (${factor.status === 'verified' ? 'verified' : 'setup pending'})`}
          </option>)}
        </select>
      </label>
      <label className={management.field}>{ur ? 'چھ ہندسوں والا کوڈ' : 'Six-digit code'}
        <input dir="ltr" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required aria-describedby="admin-mfa-code-help"/>
      </label>
      <p id="admin-mfa-code-help" className={styles.hint}>{ur ? 'فون کی تاریخ اور وقت خودکار رکھیں اور میعاد ختم ہونے سے پہلے ایپ کا موجودہ کوڈ درج کریں۔' : 'Set your phone’s time automatically and enter the current code from your app before it expires.'}</p>
      <AdminButton type="submit" name="mode" value="verify" disabled={pending}>{pending ? (ur ? 'تصدیق جاری ہے…' : 'Verifying…') : (ur ? 'توثیق کار کی تصدیق کریں' : 'Verify authenticator')}</AdminButton>
    </> : <>
      <p>{ur ? 'سیٹ اپ شروع کرنے کے لیے فون پر ایک توثیق کار ایپ کھولیں۔' : 'Open an authenticator app on your phone before starting setup.'}</p>
      <AdminButton type="submit" name="mode" value="enroll" disabled={pending}>{pending ? (ur ? 'سیٹ اپ جاری ہے…' : 'Setting up…') : (ur ? 'توثیق کار سیٹ کریں' : 'Set up authenticator')}</AdminButton>
    </>}
  </form>;
}
