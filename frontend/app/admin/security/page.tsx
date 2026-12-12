import Link from 'next/link';
import { AdminPage } from '../../../components/admin-page';
import { AdminButton, AdminCard, AdminPageContainer, AdminPageHeader, AdminStatusBadge } from '../../../components/admin-ui';
import { adminMessages, adminRoleLabel } from '../../../lib/admin-messages';
import { adminNavigation } from '../../../lib/admin-navigation';
import { logout } from '../../auth/actions';
import management from '../../../components/admin-management.module.css';
import styles from '../../../components/admin-operations.module.css';

export const metadata = { title: 'My staff account | SafeReturn' };

export default function Page() {
  return <AdminPage path="/admin/security">{(security, ur, userId) => {
    const t = adminMessages[ur ? 'ur' : 'en'];
    const roles = security.assignedRoles ?? security.roles;
    const modules = adminNavigation(security);
    return <AdminPageContainer>
      <AdminPageHeader title={t.account} description={ur ? 'اپنا انتظامی اکاؤنٹ، سیشن اور موجودہ اجازتیں دیکھیں۔' : 'Review your staff account, session and current permissions.'}
        actions={<Link className={management.link} href="/admin/settings" prefetch={false}>{ur ? 'انتظامی ترتیبات' : 'Administration Settings'}</Link>}/>
      <div className={styles.split}>
        <AdminCard className={styles.panel}>
          <h2>{ur ? 'اکاؤنٹ کی معلومات' : 'Account information'}</h2>
          <dl className={management.facts}>
            <div><dt>{ur ? 'اکاؤنٹ کا شناختی نمبر' : 'Account reference'}</dt><dd><bdi>{userId}</bdi></dd></div>
            <div><dt>{t.roles}</dt><dd>{roles.map(role => adminRoleLabel(role, ur)).join(ur ? '، ' : ', ')}</dd></div>
          </dl>
        </AdminCard>
        <AdminCard className={styles.panel}>
          <h2>{t.security}</h2>
          <div><AdminStatusBadge variant="success" label={ur ? 'اس سیشن کی کثیر مرحلہ تصدیق مکمل ہے' : 'MFA verified for this session'}/></div>
          <p>{ur ? 'حساس کارروائیوں کے لیے مقررہ مدت میں دوبارہ توثیق یا مخصوص کردار درکار ہو سکتے ہیں۔' : 'Sensitive actions may require a fresh sign-in or specific role approvals.'}</p>
          <div className={styles.actions}>
            <Link className={management.link} href="/admin/security/mfa?returnTo=%2Fadmin%2Fsecurity" prefetch={false}>{ur ? 'توثیق کار کی ترتیبات' : 'Authenticator settings'}</Link>
            <form action={logout}><AdminButton type="submit" variant="outline">{t.logout}</AdminButton></form>
          </div>
        </AdminCard>
      </div>
      <div className={styles.split}>
        <AdminCard className={styles.panel}>
          <h2>{ur ? 'موجودہ اجازتیں' : 'Effective capabilities'}</h2>
          <p className={styles.hint}>{ur ? 'ہر کارروائی کی اضافی شرائط اسی کے صفحے پر جانچی جاتی ہیں۔' : 'Each operation applies its own access and release requirements.'}</p>
          {security.capabilities.length ? <ul className={styles.tokens}>{security.capabilities.map(capability => <li key={capability}><code dir="ltr">{capability}</code></li>)}</ul>
            : <p>{ur ? 'اس سیشن میں کوئی اجازت فراہم نہیں ہوئی۔' : 'No capabilities were supplied for this session.'}</p>}
        </AdminCard>
        <AdminCard className={styles.panel}>
          <h2>{t.availableModules}</h2>
          <ul className={styles.links}>{modules.filter(item => item.path !== '/admin/settings').map(item => <li key={item.path}>
            <Link className={management.link} href={item.path} prefetch={false}>{item.label[ur ? 1 : 0]}</Link>
          </li>)}</ul>
        </AdminCard>
      </div>
    </AdminPageContainer>;
  }}</AdminPage>;
}
