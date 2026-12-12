import { createHash } from "node:crypto";
import Link from "next/link";
import { ownerApi } from "../../../lib/qr-server";
import { getLanguage } from "../../../lib/i18n";
import { customerOperationAvailable } from "../../../lib/customer-capabilities";
import { changeScanLanguage } from "./scan-language";
import { ScanForm } from "../../../components/scan-form";
import { ContactReveal, WhatsAppAction } from "../../../components/public-actions";
import { FinderMessageForm } from "../../../components/finder-message";
import { CustomerIcon } from "../../../components/customer-icon";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "SafeReturn QR scan",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

type PublicQR = {
  tag_type: "lost" | "ice";
  status:
    "unactivated" | "active" | "owner_disabled" | "admin_suspended" | "revoked";
  locale_options: ("en" | "ur")[];
  lost_item?: {
    label: string | null;
    description: string | null;
    reward_text: string | null;
  };
  features?: {
    finder_form_enabled: boolean;
    whatsapp_contact_enabled: boolean;
    location_sharing_available: boolean;
  };
  whatsapp_contact?: { action_available: boolean; disclosure_notice: string };
  ice?: {
    display_name: string | null;
    blood_group: string | null;
    medical_notes: null;
    contacts: {
      contact_id: string;
      relationship_label: string;
      display_name: string | null;
      reveal_available: boolean;
    }[];
    owner_information_disclaimer: string;
  };
};

const statusCopy = {
  en: {
    unavailable: "We could not verify this QR code.",
    unavailableHelp: "Check that the whole code was scanned, then scan it again.",
    temporary: "This page is temporarily unavailable.",
    temporaryHelp: "The QR code may be fine. Please try again in a moment.",
    rate: "Too many requests right now.",
    rateHelp: "Please wait a minute, then try again.",
    retry: "Try again",
    urgent: "If someone needs urgent help, contact local emergency services directly.",
    lostKind: "Lost & Found",
    iceKind: "Emergency ICE",
    unactivated: "This tag is not active yet.",
    owner_disabled: "This tag is currently unavailable.",
    admin_suspended: "This tag is temporarily unavailable.",
    revoked: "This QR code is no longer valid.",
    lost: "Found this item?",
    ice: "Emergency information",
    lostEmpty: "The owner has not published item details yet.",
    iceEmpty: "The owner has not published emergency details yet.",
    noPhone: "Contact numbers are not shown on the initial scan.",
    activate: "Activate QR",
    activatePurchase: "Open My QR codes to activate",
    language: "اردو",
    home: "Back to website",
  },
  ur: {
    unavailable: "ہم اس کیو آر کوڈ کی تصدیق نہیں کر سکے۔",
    unavailableHelp: "دیکھ لیں کہ پورا کوڈ اسکین ہوا ہے، پھر دوبارہ اسکین کریں۔",
    temporary: "یہ صفحہ عارضی طور پر دستیاب نہیں ہے۔",
    temporaryHelp: "ممکن ہے کوڈ درست ہو۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔",
    rate: "اس وقت بہت زیادہ درخواستیں موصول ہو رہی ہیں۔",
    rateHelp: "ایک منٹ انتظار کریں، پھر دوبارہ کوشش کریں۔",
    retry: "دوبارہ کوشش کریں",
    urgent: "اگر کسی کو فوری مدد درکار ہو تو براہِ راست مقامی ہنگامی خدمات سے رابطہ کریں۔",
    lostKind: "گمشدہ سامان",
    iceKind: "ہنگامی معلومات (ICE)",
    unactivated: "یہ ٹیگ ابھی فعال نہیں ہے۔",
    owner_disabled: "یہ ٹیگ فی الحال دستیاب نہیں ہے۔",
    admin_suspended: "یہ ٹیگ عارضی طور پر دستیاب نہیں ہے۔",
    revoked: "یہ کیو آر کوڈ اب درست نہیں ہے۔",
    lost: "کیا آپ کو یہ چیز ملی ہے؟",
    ice: "ہنگامی معلومات",
    lostEmpty: "مالک نے ابھی سامان کی معلومات شائع نہیں کیں۔",
    iceEmpty: "مالک نے ابھی ہنگامی معلومات شائع نہیں کیں۔",
    noPhone: "ابتدائی اسکین میں رابطہ نمبر ظاہر نہیں کیے جاتے۔",
    activate: "کیو آر فعال کریں",
    activatePurchase: "فعال کرنے کے لیے میرے QR کوڈز کھولیں",
    language: "English",
    home: "ویب سائٹ پر واپس",
  },
} as const;

export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params,
    ur = (await getLanguage()) === "ur";
  const language = ur ? "ur" : "en";
  const t = statusCopy[language];
  const siteKey = process.env.NEXT_PUBLIC_SAFERETURN_TURNSTILE_SITE_KEY ?? "";
  const binding = (action: string, contact = "") => createHash("sha256").update(`${action}:${token}:${contact}`).digest("hex");
  let profile: PublicQR | null = null;
  // Why there is no profile: a bad or unknown code, a rate limit, or a temporary failure. The first says "check the code";
  // the others must not claim the code is invalid. No response text is ever shown.
  let failure: "invalid" | "rate" | "temporary" = "invalid";
  if (/^[A-Za-z0-9_-]{20,80}$/.test(token)) {
    try {
      profile = await ownerApi()<PublicQR>(`/public/qr/${token}`);
    } catch (error) {
      const status = (error as { status?: number } | null)?.status;
      failure = status === 429 ? "rate" : status === 400 || status === 404 || status === 410 || status === 422 ? "invalid" : "temporary";
    }
  }
  const isIce = profile?.tag_type === "ice";
  return (
    <main id="main-content" tabIndex={-1} className={`container public-scan${isIce ? " public-scan--ice" : ""}`}>
      <div className={`public-qr-header${isIce ? " public-qr-header--ice" : ""}`}>
        <Link className="public-scan-brand" href="/" prefetch={false} aria-label={ur ? "SafeReturn ہوم" : "SafeReturn home"}>
          <img src="/icon-96.png" alt="" width="28" height="28" decoding="async" />
          <span>SafeReturn</span>
        </Link>
        <form action={changeScanLanguage}>
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="language" value={ur ? "en" : "ur"} />
          <button className="language-button" lang={ur ? "en" : "ur"}>
            {t.language}
          </button>
        </form>
      </div>
      {!profile ? (
        <section className="public-scan-state" role="status" aria-live="polite">
          <h1>{failure === "temporary" ? t.temporary : failure === "rate" ? t.rate : t.unavailable}</h1>
          <p>{failure === "temporary" ? t.temporaryHelp : failure === "rate" ? t.rateHelp : t.unavailableHelp}</p>
          {failure !== "invalid" && <a className="button public-scan-retry" href={`/q/${token}`}>{t.retry}</a>}
          <p className="public-scan-urgent">{t.urgent}</p>
        </section>
      ) : profile.status !== "active" ? (
        <>
          <h1>{t[profile.status]}</h1>
          <p>
            {ur
              ? "اس صفحے پر مالک یا آرڈر کی نجی معلومات موجود نہیں ہیں۔"
              : "No owner or order information is shown on this page."}
          </p>
          <p className="public-scan-urgent">{t.urgent}</p>
          {profile.status === "unactivated" && (
            <>
              {customerOperationAvailable("GET", `/public/qr/${token}/activation-context`) && (
                <ScanForm token={token} ur={ur} />
              )}
              <Link className="button" href="/independent-qr" prefetch={false}>
                {t.activatePurchase}
              </Link>
            </>
          )}
        </>
      ) : profile.tag_type === "lost" ? (
        <>
          <p className="public-scan-kind"><CustomerIcon name="tag" />{t.lostKind}</p>
          <h1>{t.lost}</h1>
          {profile.lost_item?.label ||
          profile.lost_item?.description ||
          profile.lost_item?.reward_text ? (
            <section className="public-qr-card" aria-labelledby="qr-item">
              <h2 id="qr-item">
                {profile.lost_item.label ?? (ur ? "گمشدہ سامان" : "Lost item")}
              </h2>
              {profile.lost_item.description && (
                <p className="plain-text">{profile.lost_item.description}</p>
              )}
              {profile.lost_item.reward_text && (
                <p>
                  <strong>{ur ? "انعام:" : "Reward:"}</strong>{" "}
                  {profile.lost_item.reward_text}
                </p>
              )}
            </section>
          ) : (
            <p>{t.lostEmpty}</p>
          )}
          {profile.features?.finder_form_enabled && (
            <FinderMessageForm token={token} ur={ur} siteKey={siteKey} binding={binding("finder_message")} locationSharingAvailable={profile.features.location_sharing_available} />
          )}
          {profile.features?.whatsapp_contact_enabled && (
            <WhatsAppAction token={token} ur={ur} siteKey={siteKey} binding={binding("whatsapp")} />
          )}
        </>
      ) : (
        <>
          <h1 className="public-scan-title"><span className="public-ice-title-icon"><CustomerIcon name="medical" /></span>{ur ? t.ice : "Emergency Information"}</h1>
          {profile.ice && (profile.ice.display_name || profile.ice.blood_group || profile.ice.contacts.length > 0) ? (
            <section className="public-qr-card public-ice-card" aria-labelledby="qr-ice">
              <header className="public-ice-card-head">
                <span className="public-ice-badge"><CustomerIcon name="medical" />ICE · {ur ? "ہنگامی شناخت" : "EMERGENCY ID"}</span>
                <div className="public-ice-owner">
                  <span className="public-ice-avatar"><CustomerIcon name="account" /></span>
                  <h2 id="qr-ice">{profile.ice.display_name ?? (ur ? "ہنگامی پروفائل" : "Emergency profile")}</h2>
                </div>
              </header>
              {profile.ice.blood_group && (
                <p className="public-ice-blood"><span>{ur ? "بلڈ گروپ" : "Blood group"}</span><strong><bdi>{profile.ice.blood_group}</bdi></strong></p>
              )}
              {profile.ice.contacts.length > 0 && (
                <section className="public-ice-contacts" aria-labelledby="qr-ice-contacts">
                  <h3 id="qr-ice-contacts"><CustomerIcon name="contacts" />{ur ? "ہنگامی رابطے" : "Emergency Contacts"}</h3>
                  <ul className="public-ice-contact-list">
                    {profile.ice.contacts.map((contact) => (
                      <li key={contact.contact_id}>
                        <div className="public-ice-contact-person"><span>{contact.relationship_label}</span>{contact.display_name && <strong>— {contact.display_name}</strong>}</div>
                        {contact.reveal_available && (
                          <ContactReveal
                            token={token}
                            contactId={contact.contact_id}
                            siteKey={siteKey}
                            binding={binding("ice_reveal", contact.contact_id)}
                            ur={ur}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <p className="public-ice-disclaimer"><CustomerIcon name="info" /><span>{ur ? "یہ معلومات مالک کی فراہم کردہ ہیں؛ ان کی طبی تصدیق نہیں کی گئی۔" : profile.ice.owner_information_disclaimer || "Owner-provided information is not medically verified."}</span></p>
            </section>
          ) : (
            <p>{t.iceEmpty}</p>
          )}
        </>
      )}
      {isIce ? (
        <aside className="public-critical public-critical--ice" aria-label={ur ? "ہنگامی معلومات کی وضاحت" : "Emergency information notes"}>
          <div lang="en" dir="ltr"><p>{statusCopy.en.noPhone}</p><p>Emergency information is provided by the owner and is not medically verified. Contact numbers require a deliberate reveal.</p></div>
          <div lang="ur" dir="rtl"><p>{statusCopy.ur.noPhone}</p><p>ہنگامی معلومات مالک نے فراہم کی ہیں اور ان کی طبی تصدیق نہیں کی گئی۔ رابطہ نمبر دیکھنے کے لیے خود بٹن دبائیں۔</p></div>
        </aside>
      ) : (
        <aside className="public-critical" aria-label="English / اردو">
          <p lang="en" dir="ltr">Found this item? Share only the information you choose. A scan does not give ownership of this tag.</p>
          <p lang="ur" dir="rtl">کیا آپ کو یہ چیز ملی ہے؟ صرف اپنی منتخب کردہ معلومات شیئر کریں۔ اسکین کرنے سے اس ٹیگ کی ملکیت نہیں ملتی۔</p>
        </aside>
      )}
    </main>
  );
}
