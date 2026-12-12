import Link from "next/link";
import type { Tag, Profile, Contacts, Preferences } from "../lib/qr-contract";
import { translate } from "../lib/qr-presentation";
import { CustomerIcon } from "./customer-icon";
import { DashboardRetry } from "./dashboard-retry";
import { ContactsSection, PreferenceEditor, PrivacyDisable, ProfileEditor, SavedNotice } from "./qr-forms";
import { FinderSummary, ProfileHeader } from "./qr-profile-parts";
import "./qr-library.css";
import "./qr-profile.css";

/** A failed load is shown as a failure with a retry, never as an empty section (CP.03.29). */
function SectionError({ ur, title }: { ur: boolean; title: string }) {
  const t = translate(ur);
  return <section className="qp-section" role="alert"><div className="qp-section-head"><h2>{title}</h2></div>
    <p className="qp-section-desc">{t("This section couldn’t be loaded. Your saved information has not been changed.", "یہ حصہ لوڈ نہیں ہو سکا۔ آپ کی محفوظ معلومات میں کوئی تبدیلی نہیں ہوئی۔")}</p><DashboardRetry ur={ur} /></section>;
}

export function QRProfileView({ tag, profile, contacts, prefs, ur, saved }: {
  tag: Tag; profile?: Profile; contacts?: Contacts; prefs?: Preferences; ur: boolean; saved?: { section?: string; action?: string } | null;
}) {
  const t = translate(ur), qrId = tag.qr_id, ice = tag.tag_type === "ice";
  const published = profile ? profile.published : tag.published;
  return <section className={`qr-profile${ice ? " qr-profile--ice" : ""}`}>
    <Link className="profile-back" href={tag.pair_id ? `/kits/${tag.pair_id}` : "/my-qr"}><CustomerIcon name="arrow" />{tag.pair_id ? t("Back to kit", "کٹ پر واپس") : t("My QR Codes", "میرے QR کوڈز")}</Link>
    <ProfileHeader tag={tag} published={published} ur={ur} />
    <p className="qp-lead">{t("Every printed copy of this tag uses this profile.", "اس ٹیگ کی تمام پرنٹ کاپیاں یہی پروفائل استعمال کرتی ہیں۔")}</p>
    {saved && <SavedNotice ur={ur} section={saved.section} action={saved.action} />}
    <div className="qp-layout">
      <div className="qp-main">
        {profile ? <ProfileEditor key={`profile-${profile.version}`} qrId={qrId} kind={tag.tag_type} profile={profile} ur={ur} />
          : <><SectionError ur={ur} title={ice ? t("Emergency profile", "ہنگامی پروفائل") : t("Item details", "چیز کی تفصیل")} />
            {ice && <PrivacyDisable qrId={qrId} scope="ice" version={tag.profile_version} ur={ur} />}</>}
        {ice ? (contacts ? <ContactsSection qrId={qrId} contacts={contacts} ur={ur} /> : <SectionError ur={ur} title={t("Emergency contacts", "ہنگامی رابطے")} />)
          : prefs ? <PreferenceEditor key={`preferences-${prefs.version}`} qrId={qrId} preferences={prefs} ur={ur} />
            : <><SectionError ur={ur} title={t("WhatsApp contact", "واٹس ایپ رابطہ")} /><PrivacyDisable qrId={qrId} scope="preferences" version={tag.preference_version} ur={ur} /></>}
      </div>
      <FinderSummary kind={tag.tag_type} published={published} ur={ur} />
    </div>
  </section>;
}
