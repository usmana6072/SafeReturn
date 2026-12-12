import { AdminCard, AdminStatusBadge } from './admin-ui';
import type { Detail } from '../lib/users-contract';
import management from './admin-management.module.css';
import styles from './admin-operations.module.css';

export function AdminUserDetails({ detail, ur }: { detail: Detail; ur: boolean }) {
  const user = detail.user;
  const state = detail.application_suspension;
  const facts = [
    [ur ? 'صارف کا شناختی نمبر' : 'User ID', user.user_id],
    [ur ? 'اندراج کا وقت' : 'Registered at', user.registered_at],
    [ur ? 'ای میل کی تصدیق' : 'Email verification', user.email_verified ? (ur ? 'تصدیق شدہ' : 'Verified') : (ur ? 'غیر مصدقہ' : 'Not verified')],
    [ur ? 'فراہم کنندہ کی رسائی' : 'Provider access', user.provider_access === 'banned' ? (ur ? 'ممنوع' : 'Banned') : (ur ? 'غیر ممنوع' : 'Not banned')],
  ];

  return <div className={styles.split}>
    <AdminCard className={styles.panel}>
      <h2>{ur ? 'صارف کے اندراج کی معلومات' : 'User metadata'}</h2>
      <dl className={management.facts}>{facts.map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd><bdi>{value}</bdi></dd></div>)}</dl>
      <p className={styles.hint}>{ur ? 'مشاہدے کا وقت' : 'Observed at'} <bdi>{detail.as_of}</bdi></p>
    </AdminCard>
    <AdminCard className={styles.panel}>
      <h2>{ur ? 'ایپ میں اکاؤنٹ کی حالت' : 'Application account state'}</h2>
      {state.status === 'ready' ? <>
        <AdminStatusBadge variant={state.state === 'suspended' ? 'warning' : 'neutral'}
          label={ur ? (state.state === 'suspended' ? 'معطل' : 'فعال') : state.state}/>
        <dl className={management.facts}>
          <div><dt>{ur ? 'ریکارڈ کا ورژن' : 'Revision'}</dt><dd>{state.revision}</dd></div>
          <div><dt>{ur ? 'حالت کا مشاہدہ' : 'State as of'}</dt><dd><bdi>{state.as_of}</bdi></dd></div>
        </dl>
      </> : <p>{ur ? 'ایپ میں معطلی کی حالت دستیاب نہیں۔' : 'Application suspension state unavailable. No state or revision is inferred.'}</p>}
      <p className={styles.hint}>{ur ? 'فراہم کنندہ کی رسائی اور ایپ میں معطلی الگ ریکارڈ ہیں۔ یہ معلومات صرف دیکھنے کے لیے ہیں۔' : 'Provider access and application suspension are recorded separately. This workspace is read-only.'}</p>
    </AdminCard>
  </div>;
}
