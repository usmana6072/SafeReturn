import Link from "next/link";
import { ReactNode } from "react";
import { customerLanguage } from "../customer-actions";
import { CustomerIcon } from "../../components/customer-icon";
import "./auth.css";

/**
 * Shared frame for every authentication screen: login, signup, recovery, reset, verification and
 * the sign-in continuation error (CP.01.09–11). Uses the customer design system (`.sr-theme`) and
 * its own `.auth-page` scope, so the legacy global `.auth-*` / `.account-form` rules that admin
 * screens still rely on are left untouched.
 */
export function AuthShell({ children, ur }: { children: ReactNode; ur: boolean }) {
  return <div className="auth-page sr-theme" dir={ur ? "rtl" : "ltr"} lang={ur ? "ur" : "en"}>
    <a className="skip-link" href="#main-content">{ur ? "مواد پر جائیں" : "Skip to content"}</a>
    <header className="auth-top">
      <Link href="/" className="auth-brand">
        <img src="/icon-96.png" width="32" height="32" alt=""/><bdi>SafeReturn</bdi></Link>
      <div className="auth-top-actions">
        <form action={customerLanguage}>
          <input type="hidden" name="language" value={ur ? "en" : "ur"}/>
          <button className="auth-language" type="submit" lang={ur ? "en" : "ur"}>{ur ? "English" : "اردو"}</button>
        </form>
        <Link href="/" className="auth-back" aria-label={ur ? "ویب سائٹ پر واپس" : "Back to website"}>
          <CustomerIcon name="arrow"/><span aria-hidden="true">{ur ? "ویب سائٹ" : "Website"}</span></Link>
      </div>
    </header>
    <main id="main-content" tabIndex={-1} className="auth-main">
      <section className="auth-card">{children}</section>
      <aside className="auth-visual" aria-hidden="true">
        <div className="auth-visual-stage">
          <img className="auth-sticker auth-sticker--lost" src="/images/homepage/products/lost-qr.webp" width="848" height="1264" alt="" decoding="async"/>
          <img className="auth-sticker auth-sticker--ice" src="/images/homepage/products/ICE-QR.webp" width="847" height="1264" alt="" decoding="async"/>
        </div>
        <div className="auth-visual-copy">
          <p className="auth-visual-title">{ur ? "اپنی اہم چیزوں سے جڑے رہیں۔" : "Good things are worth keeping close."}</p>
          <p>{ur ? "اپنے QR پروفائلز سنبھالیں اور صرف منتخب معلومات شیئر کریں۔"
            : "Manage your QR profiles, share the right details and stay connected."}</p>
        </div>
      </aside>
    </main>
  </div>;
}
