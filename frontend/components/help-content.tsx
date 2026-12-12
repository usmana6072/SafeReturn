import Link from "next/link";
import { CustomerIcon } from "./customer-icon";
import "./help.css";

/**
 * Support content shared by the public /help page and the portal /portal/help page (CP.03.05).
 * The words are identical; only the surrounding layout (and therefore the back link) differs, chosen by the route.
 */
export function HelpContent({ ur, context }: { ur: boolean; context: "public" | "portal" }) {
  const t = (en: string, translated: string) => ur ? translated : en;
  const back = context === "portal" ? { href: "/dashboard", label: t("Dashboard", "ڈیش بورڈ") } : { href: "/", label: t("Home", "ہوم") };
  return <div className="help-page" dir={ur ? "rtl" : "ltr"} lang={ur ? "ur" : "en"}>
    <Link className="help-back" href={back.href}><CustomerIcon name="arrow" />{back.label}</Link>
    <h1>{t("Help", "مدد")}</h1>
    <section>
      <h2>{t("How does a QR code work?", "QR کوڈ کیسے کام کرتا ہے؟")}</h2>
      <p>{t("A finder can contact you through your published Lost or ICE page. Private information is only revealed through an authorized action.", "فائنڈر آپ کے شائع شدہ Lost یا ICE صفحے سے رابطہ کر سکتا ہے۔ نجی معلومات صرف مجاز کارروائی کے بعد ظاہر ہوتی ہیں۔")}</p>
    </section>
    <section>
      <h2>{t("Where do messages appear?", "پیغام کہاں ملے گا؟")}</h2>
      <p><Link className="help-link" href="/inbox">{t("Open your finder inbox", "فائنڈر اِن باکس کھولیں")}</Link></p>
    </section>
    <section>
      <h2>{t("Privacy and message deletion", "رازداری اور پیغام حذف کرنا")}</h2>
      <p>{t("Sharing location is optional. Deleting a message removes it from the inbox; records may remain for retention or legal obligations. An erasure period has not yet been approved.", "مقام دینا اختیاری ہے۔ پیغام حذف کرنے سے وہ اِن باکس سے ہٹ جاتا ہے؛ قانونی یا تحفظ کی ضروریات کے تحت ریکارڈ برقرار رہ سکتا ہے۔ حذف کرنے کی مدت ابھی منظور نہیں ہوئی۔")}</p>
    </section>
    <section>
      <h2>{t("In an emergency", "ہنگامی صورت حال")}</h2>
      <p>{t("SafeReturn is not an emergency service. Contact local emergency services if someone is in immediate danger.", "SafeReturn ہنگامی سروس نہیں ہے۔ فوری خطرے میں مقامی ہنگامی خدمات سے رابطہ کریں۔")}</p>
    </section>
    <section>
      <h2>{t("Account help", "اکاؤنٹ کی مدد")}</h2>
      <p><Link className="help-link" href="/account">{t("Open account settings", "اکاؤنٹ کی ترتیبات دیکھیں")}</Link></p>
    </section>
  </div>;
}
