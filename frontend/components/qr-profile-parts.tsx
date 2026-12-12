import type { Tag } from "../lib/qr-contract";
import { statusFromPublic, translate } from "../lib/qr-presentation";
import { CopyId } from "./copy-id";
import { CustomerIcon } from "./customer-icon";
import { StatusPill, StickerArt, TypeLabel } from "./qr-sticker";
import "./qr-profile.css";

/**
 * Visibility labels (CP.03.13). They describe what the scan page does with a field, taken from the
 * actual finder-side page (app/q/[token]/page.tsx): the server still decides what is returned when
 * someone scans, so these are explanations, not a client-side privacy policy.
 */
export type Visibility = "public" | "reveal" | "private";
export function VisibilityTag({ kind, ur }: { kind: Visibility; ur: boolean }) {
  const t = translate(ur);
  const label = kind === "public" ? t("Shown on scan page", "اسکین صفحے پر ظاہر")
    : kind === "reveal" ? t("Shown only after a reveal", "صرف ظاہر کرنے پر نظر آتا ہے") : t("Not shown on scan page", "اسکین صفحے پر ظاہر نہیں");
  return <span className={`qp-vis qp-vis--${kind}`}><CustomerIcon name={kind === "public" ? "info" : kind === "reveal" ? "pending" : "shield"}/>{label}</span>;
}

export function ProfileHeader({ tag, published, ur }: { tag: Tag; published: boolean; ur: boolean }) {
  const t = translate(ur);
  const title = tag.profile_label || (tag.tag_type === "ice" ? t("Emergency QR", "ہنگامی QR") : t("Lost QR", "گمشدہ QR"));
  const id = tag.qr_id.slice(-8).toUpperCase();
  return <header className="qp-header">
    <StickerArt type={tag.tag_type}/>
    <div className="qp-header-text">
      <h1><span className="qp-eyebrow">{t("Edit QR Profile", "QR پروفائل میں ترمیم")}</span><bdi className="qp-name">{title}</bdi></h1>
      <div className="qs-meta"><TypeLabel type={tag.tag_type} ur={ur}/><StatusPill status={statusFromPublic(tag.public_status)} ur={ur}/>
        <span className="qp-pub">{published ? t("Profile published", "پروفائل شائع ہے") : t("Profile not published", "پروفائل شائع نہیں")}</span></div>
      <p className="qp-id">{t("Tag", "ٹیگ")} <bdi dir="ltr">{id}</bdi><CopyId value={id} ur={ur}/></p>
    </div>
  </header>;
}

/** What a finder can see, per field. Static by design; see the plan for the proposed owner-side preview endpoint. */
export function FinderSummary({ kind, published, ur }: { kind: "lost" | "ice"; published: boolean; ur: boolean }) {
  const t = translate(ur);
  const rows: [string, Visibility | null, string][] = kind === "lost" ? [
    [t("Item name, description and reward", "چیز کا نام، تفصیل اور انعام"), "public", t("Shown on the scan page once published.", "شائع کرنے کے بعد اسکین صفحے پر نظر آتے ہیں۔")],
    [t("Messages from a finder", "فائنڈر کے پیغامات"), "reveal", t("A finder can send you a message from the scan page. It reaches your Finder Messages inbox.", "فائنڈر اسکین صفحے سے آپ کو پیغام بھیج سکتا ہے۔ وہ آپ کے فائنڈر پیغامات میں آتا ہے۔")],
    [t("WhatsApp number", "واٹس ایپ نمبر"), "reveal", t("Only if you turn WhatsApp on, and only when a finder chooses it.", "صرف اگر آپ واٹس ایپ آن کریں، اور جب فائنڈر اسے منتخب کرے۔")],
    [t("Return instructions", "واپسی کی ہدایات"), "private", t("Kept with your profile.", "آپ کے پروفائل کے ساتھ محفوظ رہتی ہیں۔")],
  ] : [
    [t("Name or alias and blood group", "نام یا عرف اور بلڈ گروپ"), "public", t("Shown on the scan page once published.", "شائع کرنے کے بعد اسکین صفحے پر نظر آتے ہیں۔")],
    [t("Contact names and relationships", "رابطوں کے نام اور رشتے"), "public", t("Only for contacts you publish.", "صرف ان رابطوں کے جو آپ شائع کریں۔")],
    [t("Contact phone numbers", "رابطوں کے فون نمبر"), "reveal", t("Hidden until the person scanning deliberately reveals one.", "جب تک اسکین کرنے والا خود ظاہر نہ کرے، چھپے رہتے ہیں۔")],
    [t("Emergency instructions", "ہنگامی ہدایات"), "private", t("Kept with your profile.", "آپ کے پروفائل کے ساتھ محفوظ رہتی ہیں۔")],
    [t("Medical notes", "طبی نوٹس"), "private", t("Kept with your profile. The scan page does not show medical notes.", "آپ کے پروفائل کے ساتھ محفوظ رہتے ہیں۔ اسکین صفحہ طبی نوٹس نہیں دکھاتا۔")],
  ];
  return <aside className={`qp-aside qp-aside--${kind}`} aria-labelledby="qp-finder-h">
    <h2 id="qp-finder-h">{t("What a finder sees", "فائنڈر کو کیا نظر آتا ہے")}</h2>
    <p className={`qp-aside-state${published ? " is-on" : ""}`}>{published ? t("Your profile is published.", "آپ کا پروفائل شائع ہے۔")
      : t("Not published yet. A finder sees nothing until you publish.", "ابھی شائع نہیں۔ شائع کرنے تک فائنڈر کو کچھ نظر نہیں آتا۔")}</p>
    <dl className="qp-aside-list">{rows.map(([name, vis, text]) => <div key={name}><dt>{name}{vis && <VisibilityTag kind={vis} ur={ur}/>}</dt><dd>{text}</dd></div>)}</dl>
    <p className="qp-aside-foot">{kind === "ice" ? t("Emergency information is provided by you and is not medically verified.", "ہنگامی معلومات آپ نے فراہم کی ہیں اور ان کی طبی تصدیق نہیں کی گئی۔")
      : t("The server decides what a scan returns; this lists what each field is for.", "اسکین پر کیا ظاہر ہوگا یہ سرور طے کرتا ہے؛ یہاں ہر خانے کا مقصد بتایا گیا ہے۔")}</p>
    {kind === "ice" && <p className="qp-aside-foot">{t("SafeReturn is not an emergency service. Contact local emergency services if someone is in immediate danger.", "SafeReturn ہنگامی سروس نہیں ہے۔ فوری خطرے میں مقامی ہنگامی خدمات سے رابطہ کریں۔")}</p>}
  </aside>;
}
