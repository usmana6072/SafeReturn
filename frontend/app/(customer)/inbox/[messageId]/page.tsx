import { finderMapHref } from "../../../../lib/finder-inbox";
import { ApiError } from "../../../../lib/api/transport";
import { changeMessage } from "../../../inbox-actions";
import Link from "next/link";
import { ownerApi, ownerSession } from "../../../../lib/qr-server";
import { getLanguage } from "../../../../lib/i18n";
import { Unavailable } from "../../../../components/customer";
import { CustomerSubmit } from "../../../../components/customer-submit";

type Message = {
  tag_type: string;
  finder_name: string | null;
  finder_email: string | null;
  finder_phone: string | null;
  preferred_contact: "email" | "phone" | null;
  message: string;
  status: string;
  submitted_at: string;
  location: { latitude: number; longitude: number; accuracy_m: number | string | null; captured_at?: string | null; maps_url: string } | null;
};

export default async function FinderMessagePage({ params, searchParams }: { params: Promise<{ messageId: string }>; searchParams: Promise<{ result?: string }> }) {
  const ur = await getLanguage() === "ur";
  const session = await ownerSession();
  const { messageId } = await params;
  const result = (await searchParams).result;
  let message: Message;
  try { message = await ownerApi(session.token)<Message>(`/me/finder-messages/${encodeURIComponent(messageId)}`); }
  catch (error) { return <><h1>{ur ? "فائنڈر پیغام" : "Finder message"}</h1>
    {error instanceof ApiError && error.status === 404 ? <p role="status">{ur ? "یہ پیغام دستیاب نہیں ہے۔" : "This message is no longer available."}</p> : <Unavailable ur={ur} />}
    <Link className="text-link" href="/inbox">{ur ? "واپس اِن باکس" : "Back to inbox"}</Link></>; }
  const map = finderMapHref(message.location);
  const capturedAt = message.location?.captured_at;
  const rawAccuracy = message.location?.accuracy_m;
  const accuracy = rawAccuracy == null ? NaN : Number(rawAccuracy);
  return <>
    <p><Link className="text-link" href="/inbox">{ur ? "واپس اِن باکس" : "Back to inbox"}</Link></p>
    <h1>{ur ? "فائنڈر پیغام" : "Finder message"}</h1>
    {result && <p role="status">{result === "saved" ? (ur ? "محفوظ ہو گیا۔" : "Changes saved.") : (ur ? "تبدیلی محفوظ نہیں ہوئی۔ دوبارہ کوشش کریں۔" : "Changes could not be saved. Confirm deletion if requested and try again.")}</p>}
    <article className="qr-card">
      <p className="eyebrow"><bdi>{message.tag_type}</bdi></p>
      <h2>{message.finder_name || (ur ? "نامعلوم فائنڈر" : "Anonymous finder")}</h2>
      <p style={{ whiteSpace: "pre-wrap" }}>{message.message}</p>
      {message.finder_email && <p>{ur ? "ای میل" : "Email"}: <bdi>{message.finder_email}</bdi></p>}
      {message.finder_phone && <p>{ur ? "فون" : "Phone"}: <bdi>{message.finder_phone}</bdi></p>}
      {message.preferred_contact && <p>{ur ? "رابطے کی ترجیح" : "Preferred contact"}: {message.preferred_contact === "email" ? (ur ? "ای میل" : "Email") : (ur ? "فون" : "Phone")}</p>}
      <p><bdi>{new Date(message.submitted_at).toLocaleString(ur ? "ur-PK" : "en-PK")}</bdi></p>
      {map && <section>
        <h3>{ur ? "بھیجنے والے کا فراہم کردہ مقام" : "Finder-shared location"}</h3>
        {capturedAt && !Number.isNaN(Date.parse(capturedAt)) && <p><time dateTime={capturedAt}>
          {new Date(capturedAt).toLocaleString(ur ? "ur-PK" : "en-PK", { timeZone: "Asia/Karachi" })}
        </time></p>}
        {Number.isFinite(accuracy) && accuracy >= 0 && <p>{ur ? "تخمینی درستگی" : "Approximate accuracy"} <bdi>{Math.round(accuracy)} m</bdi></p>}
        <a className="text-link" href={map} target="_blank" rel="noopener noreferrer">
          {ur ? "نقشے میں مقام دیکھیں" : "View consented location on map"}
        </a>
      </section>}
      <p>{ur ? "حالت" : "Status"}: <bdi>{message.status}</bdi></p>
      <form action={changeMessage.bind(null, messageId)}>
        <label htmlFor="message-status">{ur ? "پیغام کی حالت" : "Message status"}</label>
        <select id="message-status" name="status" defaultValue={message.status === "new" ? "viewed" : message.status}>
          <option value="viewed">{ur ? "دیکھا گیا" : "Viewed"}</option>
          <option value="archived">{ur ? "محفوظ شدہ" : "Archived"}</option>
          <option value="flagged">{ur ? "رپورٹ کیا گیا" : "Flagged"}</option>
        </select><CustomerSubmit ur={ur}>{ur ? "محفوظ کریں" : "Save status"}</CustomerSubmit>
      </form>
      <form action={changeMessage.bind(null, messageId)}>
        <input type="hidden" name="status" value="deleted" />
        <p>{ur ? "پیغام اِن باکس سے ہٹ جائے گا۔ قانونی اور تحفظ کی پالیسی کے تحت ریکارڈ برقرار رہ سکتا ہے۔" : "Deletion removes this message from your inbox. Records may remain under retention or legal obligations."}</p>
        <label><input type="checkbox" name="confirm" required /> {ur ? "میں یہ پیغام حذف کرنا چاہتا ہوں۔" : "I want to delete this message."}</label>
        <CustomerSubmit ur={ur} secondary>{ur ? "پیغام حذف کریں" : "Delete message"}</CustomerSubmit>
      </form>
    </article>
  </>;
}
