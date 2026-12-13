"use client";

import { SafeReturnLoader } from "./safereturn-loader";
import { useActionState, useId, useRef, useState } from "react";
import { submitFinderMessage } from "../app/q/[token]/finder-message";
import { ContactChallenge } from "./contact-challenge";

type FinderState = { status: "idle" | "accepted" | "unavailable" | "invalid_contact" | "limited" };

function parse(value: string): FinderState {
  try {
    return JSON.parse(value) as FinderState;
  } catch {
    return { status: "unavailable" };
  }
}

export function FinderMessageForm({
  token,
  ur,
  siteKey,
  binding,
  locationSharingAvailable,
}: {
  token: string;
  ur: boolean;
  siteKey: string;
  binding: string;
  locationSharingAvailable: boolean;
}) {
  const [raw, action, pending] = useActionState(
    async (previous: string, data: FormData) => {
      retryKey.current ??= crypto.randomUUID();
      data.set("idempotency_key", retryKey.current);
      let result: string;
      try {
        result = await submitFinderMessage(token, previous, data);
      } catch {
        result = JSON.stringify({ status: "unavailable" });
      }
      setProof("");
      setAttempt((value) => value + 1);
      return result;
    },
    JSON.stringify({ status: "idle" }),
  );
  const state = parse(raw);
  const [locationError, setLocationError] = useState(false);
  const [locationPending, setLocationPending] = useState(false);
  const [proof, setProof] = useState("");
  const [attempt, setAttempt] = useState(0);
  const retryKey = useRef<string | null>(null);
  const [fields, setFields] = useState({ finder_name: "", finder_email: "", finder_phone: "", preferred_contact: "", message: "" });
  const [contactConsent, setContactConsent] = useState(false);
  const locationHelpId = useId();
  function updateField(name: keyof typeof fields, value: string) {
    retryKey.current = null;
    setFields((current) => ({ ...current, [name]: value }));
  }
  const locationRequest = useRef(0);
  const [location, setLocation] = useState<GeolocationCoordinates | null>(null);
  const [locationConsent, setLocationConsent] = useState(false);

  function requestLocation(checked: boolean) {
    const attempt = ++locationRequest.current;
    setLocationConsent(checked);
    retryKey.current = null;
    setLocation(null);
    setLocationError(false);
    setLocationPending(false);
    if (!checked) return;
    if (!navigator.geolocation) {
      setLocationConsent(false);
      setLocationError(true);
      return;
    }
    const unavailable = () => {
      if (locationRequest.current !== attempt) return;
      setLocationPending(false);
      setLocationError(true);
      setLocationConsent(false);
      setLocation(null);
    };
    setLocationPending(true);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (locationRequest.current !== attempt) return;
          const { latitude, longitude } = position.coords;
          if (!Number.isFinite(latitude) || Math.abs(latitude) > 90
            || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
            unavailable();
            return;
          }
          setLocationPending(false);
          setLocationError(false);
          setLocation(position.coords);
        },
        unavailable,
        { enableHighAccuracy: false, maximumAge: 0, timeout: 10000 },
      );
    } catch {
      unavailable();
    }
  }

  if (state.status === "accepted") {
    return (
      <p role="status" className="form-notice">
        {ur
          ? "آپ کا پیغام مالک کے اِن باکس میں محفوظ ہو گیا ہے اور ای میل اطلاع قطار میں شامل ہے۔ شکریہ!"
          : "Your message is saved in the owner's inbox and an email notification is queued. Thank you!"}
      </p>
    );
  }

  return (
    <form
      action={action}
      onReset={(event) => event.preventDefault()}
      className="public-action finder-form"
      data-finder-message
      aria-busy={pending || locationPending}
    >
      <h2>
        {ur ? "مالک کو محفوظ پیغام بھیجیں" : "Send the owner a secure message"}
      </h2>
      <label>
        {ur ? "نام" : "Name"}
        <input
          name="finder_name"
          value={fields.finder_name}
          onChange={(event) => updateField("finder_name", event.target.value)}
          disabled={pending}
          maxLength={80}
          placeholder={ur ? "آپ کا نام (اختیاری)" : "Your name (optional)"}
        />
      </label>
      <label>
        {ur ? "ای میل" : "Email"}
        <input
          name="finder_email"
          value={fields.finder_email}
          onChange={(event) => updateField("finder_email", event.target.value)}
          disabled={pending}
          type="email"
          maxLength={254}
          placeholder={ur ? "ای میل" : "Email"}
        />
      </label>
      <label>
        {ur ? "فون نمبر" : "Phone"}
        <input
          name="finder_phone"
          value={fields.finder_phone}
          onChange={(event) => updateField("finder_phone", event.target.value)}
          disabled={pending}
          inputMode="tel"
          dir="ltr"
          maxLength={16}
          placeholder={ur ? "+923001234567" : "+923001234567"}
          pattern="\+[1-9][0-9]{7,14}"
          title={ur ? "ملکی کوڈ کے ساتھ فون نمبر درج کریں، مثلاً +923001234567" : "Include the country code, for example +923001234567"}
        />
      </label>
      <p className="form-help">{ur ? "ای میل یا ملکی کوڈ کے ساتھ فون نمبر ضرور درج کریں تاکہ مالک آپ سے رابطہ کر سکے۔" : "Enter an email or a phone number with country code so the owner can contact you."}</p>
      <label>
        {ur ? "رابطے کی ترجیح" : "Preferred contact"}
        <select name="preferred_contact" value={fields.preferred_contact} onChange={(event) => updateField("preferred_contact", event.target.value)} disabled={pending}>
          <option value="">
            {ur ? "رابطے کی ترجیح (اختیاری)" : "Preferred contact (optional)"}
          </option>
          <option value="email">{ur ? "ای میل" : "Email"}</option>
          <option value="phone">{ur ? "فون" : "Phone"}</option>
        </select>
      </label>
      <label>
        {ur ? "پیغام" : "Message"}
        <textarea
          name="message"
          value={fields.message}
          onChange={(event) => updateField("message", event.target.value)}
          disabled={pending}
          required
          minLength={10}
          maxLength={1000}
          placeholder={ur ? "پیغام" : "Message"}
        />
      </label>
      {locationSharingAvailable && <>
        <label>
          <input
            type="checkbox"
            name="location_consent"
            aria-describedby={locationHelpId}
            checked={locationConsent}
            disabled={pending}
            onChange={(event) => requestLocation(event.target.checked)}
          />
          {ur
            ? "ایک بار کا مقام بھی شیئر کریں (اختیاری)"
            : "Share my one-time location (optional)"}
        </label>
        <p id={locationHelpId} className="form-help">
          {ur
            ? "چیز واپس کرنے میں مدد کے لیے مقام صرف ایک بار اس کے مالک سے شیئر ہوگا۔ مقام شیئر کیے بغیر بھی پیغام بھیج سکتے ہیں۔"
            : "Your location is shared once with this item's owner to help return it. You can send a message without sharing location."}
        </p>
      </>}
      <input type="hidden" name="latitude" value={location?.latitude ?? ""} />
      <input type="hidden" name="longitude" value={location?.longitude ?? ""} />
      <input type="hidden" name="accuracy_m" value={location?.accuracy ?? ""} />
      <label>
        <input type="checkbox" name="contact_consent_accepted" required checked={contactConsent} disabled={pending} onChange={(event) => { retryKey.current = null; setContactConsent(event.target.checked); }} />
        {ur
          ? "میں اپنی رابطے کی معلومات اس چیز کے مالک کے ساتھ شیئر کرنے پر رضامند ہوں۔"
          : "I consent to sharing my contact details with this item's owner."}
      </label>
      {locationError && (
        <p role="status" className="form-notice">
          {ur
            ? "مقام دستیاب نہیں؛ مقام کے بغیر پیغام بھیج سکتے ہیں۔"
            : "Location is unavailable; you can submit without it."}
        </p>
      )}
      {locationPending && (
        <p role="status" className="form-help">
          {ur
            ? "مقام حاصل کیا جا رہا ہے؛ آپ ابھی پیغام بھیج سکتے ہیں۔ اگر مقام وقت پر دستیاب نہ ہوا تو پیغام مقام کے بغیر بھیج دیا جائے گا۔"
            : "Getting your location; you can send the message now. If it is not ready, the message will be sent without it."}
        </p>
      )}
      {state.status === "unavailable" && (
        <p role="alert" className="form-notice">
          {ur
            ? "پیغام ابھی نہیں بھیجا جا سکا۔"
            : "The message could not be submitted right now."}
        </p>
      )}
      {state.status === "limited" && <p role="alert" className="form-notice">{ur ? "کوششیں بہت زیادہ ہو گئی ہیں۔ پیغام نہیں بھیجا گیا۔ کچھ دیر بعد دوبارہ کوشش کریں۔" : "Too many attempts. Your message was not sent. Please wait a few minutes and try again."}</p>}
      {state.status === "invalid_contact" && <p role="alert" className="form-notice">{ur ? "درست ای میل یا ملکی کوڈ کے ساتھ فون نمبر درج کریں، پیغام اور رضامندی بھی چیک کریں۔" : "Enter a valid email or phone number with country code, and check your message and consent."}</p>}
      <button
        type="submit"
        className="button finder-send"
        aria-live="polite"
        disabled={pending || !proof}
        aria-busy={pending}
      >
        {pending
          ? <SafeReturnLoader variant="inline" ur={ur} message={ur ? "بھیجا جا رہا ہے" : "Sending…"}/>
          : ur
            ? "محفوظ پیغام بھیجیں"
            : "Send secure message"}
      </button>
      <input type="hidden" name="cf-turnstile-response" value={proof} />
      {siteKey && <ContactChallenge key={attempt} siteKey={siteKey} action="finder_message" binding={binding} ur={ur} onToken={setProof} />}
      {!siteKey && <p role="alert">{ur ? "تصدیق فی الحال دستیاب نہیں ہے۔" : "Verification is currently unavailable."}</p>}
    </form>
  );
}
