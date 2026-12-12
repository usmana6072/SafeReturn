import Link from "next/link";
import { getLanguage } from "../lib/i18n";

export const metadata = { title: "Page not found | SafeReturn", robots: { index: false, follow: true } };

export default async function NotFound() {
  const ur = (await getLanguage()) === "ur";
  return (
    <main className="container" id="main" style={{ padding: "clamp(64px, 12vw, 140px) 0", minHeight: "60vh" }}>
      <p style={{ fontWeight: 700, color: "var(--teal)", margin: 0 }}>SafeReturn</p>
      <h1>{ur ? "یہ صفحہ نہیں ملا" : "We couldn’t find that page"}</h1>
      <p style={{ maxWidth: "34rem" }}>
        {ur
          ? "لنک پرانا ہو سکتا ہے یا صفحہ منتقل ہو گیا ہو۔ آپ ہوم پیج یا مصنوعات سے دوبارہ شروع کر سکتے ہیں۔"
          : "The link may be out of date, or the page may have moved. You can start again from the homepage or browse the products."}
      </p>
      <p style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 24 }}>
        <Link className="button" href="/">{ur ? "ہوم پیج" : "Back to homepage"}</Link>
        <Link className="button secondary" href="/shop">{ur ? "مصنوعات دیکھیں" : "Shop QR tags"}</Link>
        <Link className="button secondary" href="/help">{ur ? "مدد" : "Help"}</Link>
      </p>
    </main>
  );
}
