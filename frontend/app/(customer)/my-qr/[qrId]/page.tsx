import Link from "next/link";
import { notFound } from "next/navigation";
import { ownerApi, ownerSession } from "../../../../lib/qr-server";
import { Tag, Profile, Contacts, Preferences, uuid } from "../../../../lib/qr-contract";
import { ApiError } from "../../../../lib/api/transport";
import { getLanguage } from "../../../../lib/i18n";
import { Unavailable } from "../../../../components/customer";
import { QRProfileView } from "../../../../components/qr-profile-view";
import { customerOperationAvailable } from "../../../../lib/customer-capabilities";
export default async function Page({ params, searchParams }: { params: Promise<{qrId: string}>; searchParams: Promise<{saved?: string; s?: string; a?: string}> }) {
  const { qrId } = await params;
  if (!uuid(qrId)) notFound();
  const ur = await getLanguage() === "ur", session = await ownerSession(), api = ownerApi(session.token);
  if (!customerOperationAvailable("GET", `/me/qr/${qrId}`)) return <><h1>{ur ? "QR پروفائل" : "QR profile"}</h1><p className="alert">{ur ? "پروفائل کی ترمیم اور اشاعت فی الحال دستیاب نہیں۔ آپ کی نجی معلومات میں کوئی تبدیلی نہیں کی گئی۔" : "Profile editing and publication are currently unavailable. Your private information has not been changed."}</p><Link className="button secondary" href="/my-qr">{ur ? "میرے QR کوڈز" : "My QR codes"}</Link></>;
  let tag: Tag, profile: Profile | undefined, contacts: Contacts | undefined, prefs: Preferences | undefined;
  try {
    tag = await api<Tag>(`/me/qr/${qrId}`);
  } catch (error) { if (error instanceof ApiError && error.status === 404) notFound(); return <Unavailable ur={ur} />; }
  // These owner-authorized sections are independent; load them concurrently and
  // retain the privacy-disable controls when an encryption dependency is down.
  const [profileResult, optionsResult] = await Promise.allSettled([
    api<Profile>(`/me/qr/${qrId}/${tag.tag_type === "lost" ? "lost-profile" : "ice-profile"}`),
    tag.tag_type === "ice" ? api<Contacts>(`/me/qr/${qrId}/ice-contacts`) : api<Preferences>(`/me/qr/${qrId}/contact-preferences`),
  ]);
  if (profileResult.status === "fulfilled") profile = profileResult.value;
  if (optionsResult.status === "fulfilled") {
    if (tag.tag_type === "ice") contacts = optionsResult.value as Contacts;
    else prefs = optionsResult.value as Preferences;
  }
  const query = await searchParams;
  return <QRProfileView tag={tag} profile={profile} contacts={contacts} prefs={prefs} ur={ur}
    saved={query.saved === "1" ? { section: typeof query.s === "string" ? query.s : undefined, action: typeof query.a === "string" ? query.a : undefined } : null} />;
}
