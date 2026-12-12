import Link from 'next/link';
import { AdminPage } from '../../../components/admin-page';
import { AdminButton, AdminCard, AdminPageContainer, AdminPageHeader } from '../../../components/admin-ui';
import { adminLanguage } from '../actions';
import { adminMessages } from '../../../lib/admin-messages';
import { adminNavigation } from '../../../lib/admin-navigation';
import management from '../../../components/admin-management.module.css';
import styles from '../../../components/admin-operations.module.css';

export const metadata = { title: 'Administration Settings | SafeReturn' };

export default function Page() {
  return <AdminPage path="/admin/settings">{(security, ur) => {
    const t = adminMessages[ur ? 'ur' : 'en'];
    const modules = adminNavigation(security);
    const groups = [
      { title: ur ? 'تجارت' : 'Commerce', paths: ['/admin/payment-instructions'] },
      { title: ur ? 'عملیات' : 'Operations', paths: ['/admin/finance/sheet-sync', '/admin/storage', '/admin/system'] },
    ];
    return <AdminPageContainer>
      <AdminPageHeader title={ur ? 'انتظامی ترتیبات' : 'Administration Settings'}
        description={ur ? 'اپنے اکاؤنٹ، زبان اور مجاز انتظامی حصوں تک رسائی حاصل کریں۔' : 'Manage your account and language, and open authorized operational workspaces.'}/>
      <div className={styles.split}>
        <AdminCard className={styles.panel}>
          <h2>{ur ? 'اکاؤنٹ' : 'Account'}</h2>
          <ul className={styles.links}>
            <li><Link className={management.link} href="/admin/security" prefetch={false}>{ur ? 'میرا اکاؤنٹ اور اجازتیں' : 'My account and permissions'}</Link></li>
            <li><Link className={management.link} href="/admin/security/mfa?returnTo=%2Fadmin%2Fsecurity" prefetch={false}>{t.security}</Link></li>
          </ul>
        </AdminCard>
        <AdminCard className={styles.panel}>
          <h2>{ur ? 'ترجیحات' : 'Preferences'}</h2>
          <p>{ur ? 'موجودہ زبان اردو ہے۔' : 'The current language is English.'}</p>
          <form action={adminLanguage}>
            <input type="hidden" name="returnTo" value="/admin/settings"/>
            <input type="hidden" name="language" value={ur ? 'en' : 'ur'}/>
            <AdminButton type="submit" variant="outline" lang={ur ? 'en' : 'ur'}>{ur ? 'Switch to English' : 'اردو میں دیکھیں'}</AdminButton>
          </form>
          <p className={styles.hint}>{ur ? 'سائیڈ بار کی ترجیح بدلنے کے لیے ڈیسک ٹاپ ہیڈر میں سمیٹنے یا پھیلانے کا بٹن استعمال کریں۔' : 'Use the desktop header’s sidebar button to change your sidebar preference.'}</p>
        </AdminCard>
        {groups.map(group => {
          const links = modules.filter(item => group.paths.includes(item.path));
          return links.length > 0 && <AdminCard key={group.title} className={styles.panel}>
            <h2>{group.title}</h2>
            <ul className={styles.links}>{links.map(item => <li key={item.path}>
              <Link className={management.link} href={item.path} prefetch={false}>{item.label[ur ? 1 : 0]}</Link>
            </li>)}</ul>
          </AdminCard>;
        })}
      </div>
    </AdminPageContainer>;
  }}</AdminPage>;
}
