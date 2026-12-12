import Link from 'next/link';
import { unstable_rethrow } from 'next/navigation';
import { staffSecurity } from '../../../../lib/auth/staff';
import { mfaReturn } from '../../../../lib/auth/mfa-return';
import { getLanguage } from '../../../../lib/i18n';
import { AdminButton, AdminCard, AdminEmptyState, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from '../../../../components/admin-ui';
import { adminLanguage } from '../../actions';
import { MfaForm } from './form';
import management from '../../../../components/admin-management.module.css';
import styles from '../../../../components/admin-operations.module.css';

export const metadata = { title: 'Account Security | SafeReturn', robots: { index: false, follow: false }, referrer: 'no-referrer' as const };
export const dynamic = 'force-dynamic';

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const ur = await getLanguage() === 'ur';
  const returnTo = mfaReturn((await searchParams).returnTo);
  try {
    const session = await staffSecurity();
    const result = await session.client.auth.mfa.listFactors();
    if (result.error) throw new Error('Unavailable');
    const verified = session.security.mfa_verified;
    const factors = result.data.all.filter(factor => factor.factor_type === 'totp')
      .map(factor => ({ id: factor.id, status: factor.status }));
    return <AdminPageContainer className={styles.mfa}>
      <AdminPageHeader title={ur ? 'اکاؤنٹ کی سکیورٹی' : 'Account Security'}
        description={ur ? 'عملے کے سیشن کے لیے اپنے توثیق کار کا استعمال کریں۔' : 'Use your authenticator to secure your staff session.'}
        actions={verified
          ? <Link className={management.link} href="/admin/security" prefetch={false}>{ur ? 'میرا اکاؤنٹ' : 'My account'}</Link>
          : <form action={adminLanguage}>
            <input type="hidden" name="language" value={ur ? 'en' : 'ur'}/>
            <input type="hidden" name="returnTo" value={`/admin/security/mfa?returnTo=${encodeURIComponent(returnTo)}`}/>
            <AdminButton variant="outline" type="submit" lang={ur ? 'en' : 'ur'}>{ur ? 'English' : 'اردو'}</AdminButton>
          </form>}/>
      <AdminCard className={styles.panel}>
        <div><AdminStatusBadge variant={verified ? 'success' : 'warning'} label={verified
          ? (ur ? 'اس سیشن کی تصدیق مکمل ہے' : 'MFA verified for this session')
          : (ur ? 'توثیق کار کی تصدیق درکار ہے' : 'Authenticator verification required')}/></div>
        {verified && <p className={styles.hint}>{ur ? 'حساس کارروائی کے لیے مقررہ وقت میں دوبارہ توثیق درکار ہو سکتی ہے۔' : 'A sensitive operation may separately require recent authentication.'}</p>}
        <MfaForm factors={factors} returnTo={returnTo} ur={ur}/>
      </AdminCard>
      <AdminCard className={styles.panel}>
        <h2>{ur ? 'توثیق کار دستیاب نہیں؟' : 'Lost your authenticator?'}</h2>
        <p>{ur ? 'اپنے سکیورٹی ذمہ دار سے مقررہ قابلِ اعتماد ذریعے سے رابطہ کریں۔ وہ آپ کی شناخت کی الگ تصدیق کے بعد بحالی کا جائزہ لیں گے۔' : 'Contact your designated security owner through your established trusted channel. They must independently verify your identity and review recovery.'}</p>
        <p className={styles.hint}>{ur ? 'سیٹ اپ کلید یا یک وقتی کوڈ کسی کو نہ بھیجیں۔ نامکمل سیٹ اپ کے لیے بھی اپنے سکیورٹی ذمہ دار سے مدد لیں۔' : 'Keep setup keys and one-time codes private. Contact your security owner for help with an unfinished setup.'}</p>
      </AdminCard>
    </AdminPageContainer>;
  } catch (error) {
    unstable_rethrow(error);
    return <AdminPageContainer className={styles.mfa}><AdminEmptyState heading="h1" kind="unavailable" ur={ur}
      title={ur ? 'عملے کی سکیورٹی دستیاب نہیں' : 'Staff security unavailable'}
      description={ur ? 'دوبارہ سائن ان کریں یا اپنے سکیورٹی ذمہ دار سے رابطہ کریں۔' : 'Sign in again or contact your security owner.'}
      action={<Link className={management.link} href="/login" prefetch={false}>{ur ? 'سائن ان کریں' : 'Sign in'}</Link>}/></AdminPageContainer>;
  }
}
