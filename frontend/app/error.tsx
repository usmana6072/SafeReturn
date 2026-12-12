"use client";

import Link from "next/link";

/**
 * Root error boundary. Deliberately generic and bilingual (it cannot read the language cookie on
 * the client without a flash): it never prints the error message, digest or stack, only offers
 * a retry and safe ways out. Admin keeps its own boundary in app/admin/error.tsx.
 */
export default function RootError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="container" id="main" style={{ padding: "clamp(64px, 12vw, 140px) 0", minHeight: "60vh" }} role="alert">
      <p style={{ fontWeight: 700, color: "var(--teal)", margin: 0 }}>SafeReturn</p>
      <h1>Something went wrong</h1>
      <p style={{ maxWidth: "34rem" }}>
        This page could not be loaded. Your cart and account are not affected. Please try again, or return to the homepage.
      </p>
      <div lang="ur" dir="rtl" style={{ maxWidth: "34rem" }}>
        <p>یہ صفحہ لوڈ نہیں ہو سکا۔ آپ کا کارٹ اور اکاؤنٹ محفوظ ہیں۔ براہ کرم دوبارہ کوشش کریں یا ہوم پیج پر واپس جائیں۔</p>
      </div>
      <p style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 24 }}>
        <button type="button" className="button" onClick={() => reset()}>Try again · دوبارہ کوشش کریں</button>
        <Link className="button secondary" href="/">Homepage · ہوم پیج</Link>
      </p>
    </main>
  );
}
