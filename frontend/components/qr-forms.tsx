"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { saveQR, prepareActivation, activatePair, beginScan, type QRState } from "../app/qr-actions";
import type { Profile, Contact, Contacts, Preferences } from "../lib/qr-contract";
import { translate } from "../lib/qr-presentation";
import { CustomerDialog } from "./customer-dialog";
import { Notice, noticeText } from "./qr-notice";
import { CustomerIcon } from "./customer-icon";
import { InternationalPhoneInput } from "./international-phone-input";
import { VisibilityTag, type Visibility } from "./qr-profile-parts";
import "./qr-profile.css";

const initial: QRState = { status: "idle" };
/* ---------- Unsaved-changes guard (CP.03.16): one page-level listener for every dirty form ---------- */
const dirtyForms = new Set<symbol>();
let dirtyMessage = "Leave without saving your changes?", listening = false;
function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeunload", event => { if (dirtyForms.size) { event.preventDefault(); event.returnValue = ""; } });
  document.addEventListener("click", event => {
    if (!dirtyForms.size) return;
    const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!link || link.target === "_blank" || link.getAttribute("href")?.startsWith("#")) return;
    if (!window.confirm(dirtyMessage)) { event.preventDefault(); event.stopPropagation(); }
  }, true);
}

/* ---------- Building blocks ---------- */
function Check({ name, children, checked = false, note }: { name: string; children: ReactNode; checked?: boolean; note?: ReactNode }) {
  const id = useId();
  return <div className="qp-check"><input id={id} type="checkbox" name={name} defaultChecked={checked} aria-describedby={note ? id + "-note" : undefined} />
    <div><label htmlFor={id}>{children}</label>{note && <small id={id + "-note"}>{note}</small>}</div></div>;
}
function Field({ name, label, value, max = 1000, multiline = false, required = false, phone = false, hint, vis, ur, rows = 3 }: {
  name: string; label: string; value?: string | null; max?: number; multiline?: boolean; required?: boolean; phone?: boolean;
  hint?: ReactNode; vis?: Visibility; ur: boolean; rows?: number;
}) {
  const id = useId(), hintId = id + "-hint";
  return <div className="qp-field">
    <div className="qp-label"><label htmlFor={id}>{label}{required && <span className="qp-req" aria-hidden="true"> *</span>}</label>{vis && <VisibilityTag kind={vis} ur={ur} />}</div>
    {multiline ? <textarea id={id} name={name} defaultValue={value ?? ""} maxLength={max} rows={rows} aria-describedby={hint ? hintId : undefined} />
      : phone ? <InternationalPhoneInput id={id} name={name} defaultValue={value ?? undefined} ur={ur}
        required={required} autoComplete="off" describedBy={hint ? hintId : undefined} />
      : <input id={id} name={name} defaultValue={value ?? ""} maxLength={max} required={required}
        type="text" autoComplete="off" aria-describedby={hint ? hintId : undefined} />}
    {hint && <p id={hintId} className="qp-hint">{hint}</p>}
  </div>;
}
function Group({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="qp-group"><legend>{title}</legend>{children}</fieldset>;
}
const consentNote = (ur: boolean, version: string) => <>{ur ? "رضامندی کا ریکارڈ" : "Consent record"}: <bdi dir="ltr">{version}</bdi></>;

function Editor({ qrId, kind, version, ur, children, onResult, formRef, hidden, noValidate, extra, onDiscard }: {
  qrId: string; kind: "lost" | "ice" | "preferences" | "contact" | "privacy"; version: number; ur: boolean; children: ReactNode;
  onResult?: (state: QRState) => void; formRef?: RefObject<HTMLFormElement | null>; hidden?: ReactNode; noValidate?: boolean; extra?: ReactNode; onDiscard?: () => void;
}) {
  const t = translate(ur);
  const [state, action, pending] = useActionState(saveQR.bind(null, qrId, kind), initial);
  const [dirty, setDirty] = useState(false), [resetKey, setResetKey] = useState(0);
  const notice = useRef<HTMLParagraphElement>(null), self = useRef(Symbol("qr-form"));
  useEffect(() => {
    listen(); dirtyMessage = t("Leave without saving your changes?", "غیر محفوظ تبدیلیاں چھوڑ دیں؟");
    const mark = self.current;
    if (dirty && !pending) dirtyForms.add(mark); else dirtyForms.delete(mark);
    return () => { dirtyForms.delete(mark); };
  }, [dirty, pending, ur]);
  useEffect(() => {
    if (state.status === "idle") return;
    // Bring the failure into view and announce it; entered values stay in the fields.
    if (state.status === "error") notice.current?.focus();
    onResult?.(state);
  }, [state]);
  return <form ref={formRef} className="qr-editor qp-form" action={action} noValidate={noValidate} onChange={() => setDirty(true)} onReset={event => event.preventDefault()}>
    <fieldset className="qr-fieldset qp-fieldset" disabled={pending}><input type="hidden" name="version" value={version} />{hidden}
      <div key={resetKey} className="qp-fields">{children}</div>
      {state.status === "error" && <p ref={notice} tabIndex={-1} role="alert" className="qp-notice">{noticeText(ur)[state.reason ?? "unavailable"]}</p>}
      <div className={"qp-actions" + (dirty ? " is-dirty" : "")}>
        <button className="qp-save" type="submit">{pending ? t("Saving…", "انتظار کریں…") : t("Save Changes", "تبدیلیاں محفوظ کریں")}</button>
        {dirty && !pending && <button type="button" className="qp-discard" onClick={() => { setResetKey(key => key + 1); setDirty(false); onDiscard?.(); }}>{t("Discard changes", "تبدیلیاں منسوخ کریں")}</button>}
        {extra}
        <span className="qp-state" role="status">{dirty && !pending ? t("Unsaved changes", "تبدیلیاں محفوظ نہیں ہوئیں") : ""}</span>
      </div>
    </fieldset>
  </form>;
}

export function PrivacyDisable({ qrId, scope, version, ur }: { qrId: string; scope: "ice" | "preferences"; version: number; ur: boolean }) {
  return <Editor qrId={qrId} kind="privacy" version={version} ur={ur}><input type="hidden" name="scope" value={scope} />
    <p>{ur ? "محفوظ نجی معلومات برقرار رکھتے ہوئے اشاعت بند کریں۔" : "Turn publication off while preserving saved private data."}</p></Editor>;
}

/** Lost & Found: item, recovery details and sharing. One form, one save; every field keeps its original name. */
export function ProfileEditor({ qrId, kind, profile: p, ur }: { qrId: string; kind: "lost" | "ice"; profile: Profile; ur: boolean }) {
  const t = translate(ur);
  return <section className="qp-section" aria-labelledby="qp-profile-h">
    <div className="qp-section-head"><h2 id="qp-profile-h">{kind === "lost" ? t("Item details", "چیز کی تفصیل") : t("Emergency profile", "ہنگامی پروفائل")}</h2></div>
    <Editor qrId={qrId} kind={kind} version={p.version} ur={ur}>
      {kind === "lost" ? <>
        <Group title={t("About the item", "چیز کے بارے میں")}>
          <Field ur={ur} vis="public" name="item_label" label={t("Item Name", "چیز کا نام")} value={p.item_label} max={120} hint={t("What a finder will see first, for example “Navy backpack”.", "فائنڈر کو سب سے پہلے یہی نظر آئے گا، مثلاً “نیلا بیگ”۔")} />
          <Field ur={ur} vis="public" name="description" label={t("Description", "تفصیل")} value={p.description} multiline hint={t("Helps a finder be sure it’s yours. Avoid home addresses.", "فائنڈر کو یقین دلانے میں مدد دیتی ہے کہ یہ آپ کی ہے۔ گھر کا پتہ نہ لکھیں۔")} />
        </Group>
        <Group title={t("Getting it back", "واپسی")}>
          <Field ur={ur} vis="public" name="reward_text" label={t("Reward (optional)", "انعام (اختیاری)")} value={p.reward_text} max={200} />
          <Field ur={ur} vis="private" name="return_instructions" label={t("Return instructions", "واپسی کی ہدایات")} value={p.return_instructions} multiline />
        </Group>
      </> : <>
        <Group title={t("About you", "آپ کے بارے میں")}>
          <Field ur={ur} vis="public" name="display_name" label={t("Display name or alias", "ظاہر ہونے والا نام")} value={p.display_name} max={120} hint={t("A first name or alias is enough.", "پہلا نام یا عرف کافی ہے۔")} />
          <div className="qp-field">
            <div className="qp-label"><label htmlFor="qp-blood">{t("Blood group", "بلڈ گروپ")}</label><VisibilityTag kind="public" ur={ur} /></div>
            <select id="qp-blood" name="blood_group" defaultValue={p.blood_group ?? ""}><option value="">{t("Not specified", "درج نہیں")}</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(g => <option key={g}>{g}</option>)}</select>
          </div>
        </Group>
        <Group title={t("Instructions and medical notes", "ہدایات اور طبی نوٹس")}>
          <Field ur={ur} vis="private" name="emergency_instructions" label={t("Emergency instructions", "ہنگامی ہدایات")} value={p.emergency_instructions} multiline />
          <p className="qp-hint">{p.medical_notes_redacted ? t("Saved medical notes are currently unavailable. Leaving this field blank preserves them.", "طبی نوٹس محفوظ ہیں لیکن ابھی پڑھے نہیں جا سکتے۔ خالی خانہ انہیں حذف نہیں کرے گا۔")
            : p.medical_notes ? t("Medical notes are saved. Leave blank to keep them unchanged.", "طبی نوٹس محفوظ ہیں۔ خالی چھوڑنے سے تبدیل نہیں ہوں گے۔") : t("Medical notes are optional and private by default.", "طبی نوٹس اختیاری اور ابتدا میں نجی ہیں۔")}</p>
          <Field ur={ur} name="medical_notes" label={t("Replace medical notes (optional)", "نئے طبی نوٹس (اختیاری)")} multiline />
          <Check name="clear_medical_notes">{t("Clear saved medical notes", "محفوظ طبی نوٹس حذف کریں")}</Check>
          <Check name="show_medical_notes" checked={p.show_medical_notes} note={t("The public scan page does not currently display medical notes, whatever this is set to.", "فی الحال عوامی اسکین صفحہ طبی نوٹس نہیں دکھاتا، چاہے یہ آن ہو یا آف۔")}>{t("Publish medical notes (requires a fresh sign-in within five minutes)", "طبی نوٹس عام کریں (تازہ لاگ اِن ضروری)")}</Check>
        </Group>
      </>}
      <Group title={t("Sharing", "شیئرنگ")}>
        {kind === "ice" && <Check name="consent" note={consentNote(ur, "ice-public-v1")}>{t("I explicitly consent to publishing the selected ICE information.", "میں منتخب ICE معلومات عام کرنے پر رضامند ہوں۔")}</Check>}
        <Check name="published" checked={p.published} note={t("Turning publication off keeps your private draft. Avoid home addresses and children’s school identifiers.", "اشاعت بند کرنے سے نجی مسودہ محفوظ رہتا ہے۔ ذاتی پتے یا بچوں کے اسکول کی معلومات نہ لکھیں۔")}>
          {t("Publish selected information for QR scanners", "منتخب معلومات QR اسکین کرنے والوں کے لیے شائع کریں")}</Check>
      </Group>
    </Editor>
  </section>;
}

/** One emergency contact. Removal asks for confirmation in a dialog, then submits the same fields the old two checkboxes did. */
export function ContactEditor({ qrId, version, contact: c, ur }: { qrId: string; version: number; contact?: Contact; ur: boolean }) {
  const t = translate(ur), formRef = useRef<HTMLFormElement>(null);
  const [ask, setAsk] = useState(false), [removing, setRemoving] = useState(false), trigger = useRef<HTMLButtonElement>(null);
  // The dialog unmounts when it closes, so give focus back to the button that opened it.
  const closeAsk = () => { setAsk(false); requestAnimationFrame(() => trigger.current?.focus()); };
  useEffect(() => { if (removing) formRef.current?.requestSubmit(); }, [removing]);
  return <>
    <Editor qrId={qrId} kind="contact" version={version} ur={ur} formRef={formRef} noValidate={removing} onResult={() => setRemoving(false)}
      hidden={removing ? <><input type="hidden" name="remove" value="on" /><input type="hidden" name="confirm_remove" value="on" /></> : null}
      extra={c ? <button ref={trigger} type="button" className="qp-remove" onClick={() => setAsk(true)}>{t("Remove contact", "رابطہ ہٹائیں")}</button> : null}>
      {c && <input type="hidden" name="contact_id" value={c.contact_id} />}
      <div className="qp-grid">
        <Field ur={ur} vis="public" name="relationship_label" label={t("Relationship", "رشتہ")} value={c?.relationship_label} max={60} required />
        <Field ur={ur} vis="public" name="display_name" label={t("Name (optional)", "نام (اختیاری)")} value={c?.display_name} max={120} />
      </div>
      <Field ur={ur} vis="reveal" name="phone" label={t("Phone number", "فون نمبر")} required={!c} phone
        hint={c && <>{t("Leave blank to keep the saved number.", "خالی چھوڑنے سے محفوظ نمبر برقرار رہے گا۔")}{c.phone_masked && <> <bdi dir="ltr">{c.phone_masked}</bdi></>}</>} />
      <div className="qp-field qp-field--short">
        <div className="qp-label"><label htmlFor={`order-${c?.contact_id ?? "new"}`}>{t("Display order", "ترتیب")}</label></div>
        <input id={`order-${c?.contact_id ?? "new"}`} type="number" min={0} max={100} name="display_order" defaultValue={c?.display_order ?? 0} aria-describedby={`order-${c?.contact_id ?? "new"}-hint`} />
        <p id={`order-${c?.contact_id ?? "new"}-hint`} className="qp-hint">{t("Lower numbers are listed first.", "کم نمبر پہلے دکھائے جاتے ہیں۔")}</p>
      </div>
      <Check name="consent" note={consentNote(ur, "ice-contact-v1")}>{t("I have permission to store this number and consent to its protected public reveal.", "مجھے اس نمبر کو محفوظ کرنے اور ظاہر کرنے کی اجازت ہے۔")}</Check>
      <Check name="published" checked={c?.published} note={t("Published contacts appear by name on the scan page. Their number stays hidden until revealed.", "شائع شدہ رابطے اسکین صفحے پر نام کے ساتھ نظر آتے ہیں۔ نمبر ظاہر کیے جانے تک چھپا رہتا ہے۔")}>{t("Publish this contact", "یہ رابطہ شائع کریں")}</Check>
    </Editor>
    {ask && c && <CustomerDialog title={t("Remove this contact?", "یہ رابطہ ہٹائیں؟")} ur={ur} busy={removing} onClose={closeAsk}>
      <p><bdi>{c.relationship_label}{c.display_name ? ` — ${c.display_name}` : ""}</bdi></p>
      <p>{t("This contact will no longer appear on your QR page.", "یہ رابطہ آپ کے QR صفحے پر نظر نہیں آئے گا۔")}</p>
      <div className="qp-dialog-actions">
        <button type="button" className="qp-discard" onClick={closeAsk}>{t("Keep contact", "رابطہ رکھیں")}</button>
        <button type="button" className="qp-danger" disabled={removing} onClick={() => { setAsk(false); setRemoving(true); }}>{t("Remove contact", "رابطہ ہٹائیں")}</button>
      </div>
    </CustomerDialog>}
  </>;
}

function ContactCard({ qrId, version, contact: c, ur, startOpen }: { qrId: string; version: number; contact?: Contact; ur: boolean; startOpen: boolean }) {
  const t = translate(ur), [open, setOpen] = useState(startOpen);
  const initialLetter = c ? Array.from((c.display_name || c.relationship_label).trim())[0]?.toLocaleUpperCase() : "";
  return <details className={"qp-contact" + (c ? "" : " qp-contact--new")} open={open} onToggle={event => setOpen((event.currentTarget as HTMLDetailsElement).open)}>
    <summary>
      <span className="qp-contact-tile" aria-hidden="true">{c ? initialLetter : <CustomerIcon name="contacts" />}</span>
      <span className="qp-contact-main"><strong><bdi>{c ? c.relationship_label : t("Add emergency contact", "نیا رابطہ")}</bdi></strong>
        {c && <span><bdi>{c.display_name ?? "—"}</bdi> · <bdi dir="ltr">{c.phone_masked ?? t("Number unavailable", "نمبر دستیاب نہیں")}</bdi></span>}</span>
      {c && <span className={"qp-pill" + (c.published ? " is-on" : "")}>{c.published ? t("Published", "شائع") : t("Not published", "شائع نہیں")}</span>}
      <CustomerIcon name="arrow" />
    </summary>
    <div className="qp-contact-body"><ContactEditor qrId={qrId} version={version} contact={c} ur={ur} /></div>
  </details>;
}

export const MAX_CONTACTS = 3;
export function ContactsSection({ qrId, contacts, ur }: { qrId: string; contacts: Contacts; ur: boolean }) {
  const t = translate(ur), list = contacts.contacts;
  return <section className="qp-section qp-section--contacts" aria-labelledby="qp-contacts-h">
    <div className="qp-section-head"><h2 id="qp-contacts-h">{t("Emergency contacts", "ہنگامی رابطے")}</h2><span className="qp-count" dir="ltr">{list.length} / {MAX_CONTACTS}</span></div>
    <p className="qp-section-desc">{t("People a responder can try to reach. Names show on the scan page; phone numbers appear only after a deliberate reveal.", "وہ لوگ جن سے مدد کرنے والا رابطہ کر سکتا ہے۔ نام اسکین صفحے پر نظر آتے ہیں؛ فون نمبر صرف ظاہر کرنے پر دکھائے جاتے ہیں۔")}</p>
    {list.length === 0 && <p className="qp-empty">{t("No emergency contacts added yet.", "ابھی کوئی ہنگامی رابطہ شامل نہیں کیا گیا۔")}</p>}
    <ul className="qp-contacts">
      {list.map(contact => <li key={`${contact.contact_id}-${contacts.version}`}><ContactCard qrId={qrId} version={contacts.version} contact={contact} ur={ur} startOpen={false} /></li>)}
      {list.length < MAX_CONTACTS && <li key={`new-${contacts.version}`}><ContactCard qrId={qrId} version={contacts.version} ur={ur} startOpen={list.length === 0} /></li>}
    </ul>
    {list.length >= MAX_CONTACTS && <p className="qp-hint">{t("You’ve added the maximum of 3 contacts.", "آپ نے زیادہ سے زیادہ 3 رابطے شامل کر لیے ہیں۔")}</p>}
  </section>;
}

export function PreferenceEditor({ qrId, preferences: p, ur }: { qrId: string; preferences: Preferences; ur: boolean }) {
  const t = translate(ur);
  return <section className="qp-section" aria-labelledby="qp-pref-h">
    <div className="qp-section-head"><h2 id="qp-pref-h">{t("WhatsApp contact", "واٹس ایپ رابطہ")}</h2></div>
    <p className="qp-section-desc">{t("Enabling this allows QR scanners to obtain your selected number. WhatsApp conversations are external and are not saved by SafeReturn.", "آن کرنے سے آپ کا نمبر QR اسکین کرنے والوں کو مل سکتا ہے۔ واٹس ایپ کی گفتگو SafeReturn میں محفوظ نہیں ہوتی۔")}</p>
    <Editor qrId={qrId} kind="preferences" version={p.version} ur={ur}>
      <Field ur={ur} vis="reveal" name="whatsapp_phone" label={t("WhatsApp number", "واٹس ایپ نمبر")} phone
        hint={p.whatsapp_phone_masked && <>{t("Leave blank to keep the saved number.", "خالی چھوڑنے سے محفوظ نمبر برقرار رہے گا۔")} <bdi dir="ltr">{p.whatsapp_phone_masked}</bdi></>} />
      <Check name="consent" note={consentNote(ur, "wa-public-v1")}>{t("I consent to public disclosure of the selected number.", "میں منتخب نمبر عام کرنے پر رضامند ہوں۔")}</Check>
      <Check name="whatsapp_enabled" checked={p.whatsapp_enabled}>{t("Enable WhatsApp preference", "واٹس ایپ فعال کریں")}</Check>
    </Editor>
  </section>;
}

/** Visible confirmation after a successful save. The redirect only happens once the server confirmed it. */
export function SavedNotice({ ur, section, action }: { ur: boolean; section?: string; action?: string }) {
  const t = translate(ur), [open, setOpen] = useState(true);
  useEffect(() => {
    // Drop the one-time flags so a refresh does not repeat the message.
    history.replaceState(history.state, "", location.pathname);
    const timer = setTimeout(() => setOpen(false), 7000);
    return () => clearTimeout(timer);
  }, []);
  if (!open) return null;
  const message = action === "removed" ? t("Contact removed.", "رابطہ ہٹا دیا گیا۔")
    : section === "contact" ? t("Contact saved.", "رابطہ محفوظ ہو گیا۔")
    : section === "preferences" ? t("WhatsApp preference saved.", "واٹس ایپ کی ترجیح محفوظ ہو گئی۔")
    : section === "privacy" ? t("Publication turned off. Your private data is kept.", "اشاعت بند ہو گئی۔ آپ کی نجی معلومات محفوظ ہیں۔")
    : section === "lost" || section === "ice" ? t("Profile saved.", "پروفائل محفوظ ہو گیا۔") : t("Changes saved.", "تبدیلیاں محفوظ ہو گئیں۔");
  return <div className="qp-saved" role="status"><CustomerIcon name="check" /><span>{message}</span>
    <button type="button" onClick={() => setOpen(false)} aria-label={t("Dismiss", "بند کریں")}>×</button></div>;
}

export function ActivationForm({ confirm, ur }: { confirm: boolean; ur: boolean }) {
  const [state, action, pending] = useActionState(confirm ? activatePair : prepareActivation, initial);
  return <form action={action} className="account-form">{confirm ? <>
    <p>{ur ? "اس کٹ کے دونوں Lost اور ICE QR آپ کے اکاؤنٹ کے ساتھ فعال ہوں گے۔ پروفائل ابتدا میں نجی رہیں گے۔" : "Both Lost and ICE QR tags in this kit will activate together for your account. Profile publication settings remain unchanged."}</p>
    <label className="check-field"><input type="checkbox" name="confirm" />{ur ? "میں پوری کٹ فعال کرنے کی تصدیق کرتا ہوں" : "I confirm activation of the complete pair"}</label>
  </> : <><p>{ur ? "خریداری کی اجازت چیک کریں، یا کٹ کے اندر موجود خفیہ کوڈ درج کریں۔" : "Check your purchase entitlement, or enter the concealed activation code supplied inside your kit."}</p>
    <label>{ur ? "خفیہ ایکٹیویشن کوڈ (اگر ضروری ہو)" : "Concealed activation code (if needed)"}<input type="password" name="activation_secret" autoComplete="off" maxLength={256} /></label></>}
    <Notice state={state} ur={ur} /><button className="button" disabled={pending}>{pending ? (ur ? "انتظار کریں…" : "Please wait…") : confirm ? (ur ? "دونوں QR فعال کریں" : "Activate both QR tags") : (ur ? "اجازت چیک کریں" : "Check eligibility")}</button>
  </form>;
}
