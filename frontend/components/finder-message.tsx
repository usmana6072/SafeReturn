"use client";

import { SafeReturnLoader } from "./safereturn-loader";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { submitFinderMessage } from "../app/q/[token]/finder-message";
import { ContactChallenge } from "./contact-challenge";
import { InternationalPhoneInput } from "./international-phone-input";

type FinderState = { status: "idle" | "accepted" | "unavailable" | "invalid_contact" | "invalid_location" | "limited" };
type LocationStatus = "idle" | "permission" | "retrieving" | "captured" | "removed"
  | "denied" | "unavailable" | "timeout" | "unsupported" | "insecure" | "blocked";

const locationCopy: Record<Exclude<LocationStatus, "idle" | "captured">, [string, string]> = {
  permission: ["Allow location access if your browser asks. You can send the message without it.", "اگر براؤزر پوچھے تو مقام کی اجازت دیں۔ آپ مقام کے بغیر بھی پیغام بھیج سکتے ہیں۔"],
  retrieving: ["Getting your location… You can send the message without it.", "آپ کا مقام حاصل کیا جا رہا ہے۔ آپ مقام کے بغیر بھی پیغام بھیج سکتے ہیں۔"],
  removed: ["Location removed from your message.", "آپ کا مقام پیغام سے ہٹا دیا گیا ہے۔"],
  denied: ["Location permission was denied. Check your browser settings or open this page in Chrome or Safari.", "مقام کی اجازت نہیں ملی۔ براؤزر کی ترتیبات دیکھیں یا یہ صفحہ کروم یا سفاری میں کھولیں۔"],
  unavailable: ["Your current location could not be determined. Check that location services are enabled and try again.", "آپ کا موجودہ مقام معلوم نہیں ہو سکا۔ دیکھیں کہ مقام کی سروس فعال ہے اور دوبارہ کوشش کریں۔"],
  timeout: ["Getting your location took too long. Try again or send your message without it.", "مقام حاصل کرنے میں زیادہ وقت لگا۔ دوبارہ کوشش کریں یا مقام کے بغیر پیغام بھیجیں۔"],
  unsupported: ["This browser cannot share your location. Try opening this page in Chrome or Safari.", "یہ براؤزر آپ کا مقام شیئر نہیں کر سکتا۔ صفحہ کروم یا سفاری میں کھول کر دیکھیں۔"],
  insecure: ["Location sharing requires the secure SafeReturn website. Open the HTTPS link in Chrome or Safari.", "مقام شیئر کرنے کے لیے محفوظ SafeReturn ویب سائٹ درکار ہے۔ HTTPS لنک کروم یا سفاری میں کھولیں۔"],
  blocked: ["Location access is blocked here. Try opening the SafeReturn link directly in Chrome or Safari.", "یہاں مقام تک رسائی بند ہے۔ SafeReturn کا لنک براہ راست کروم یا سفاری میں کھولیں۔"],
};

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
      if (locationPending) removeLocation();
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
  const [locationStatus, setLocationStatus] = useState<LocationStatus>("idle");
  const locationPending = locationStatus === "permission" || locationStatus === "retrieving";
  const [proof, setProof] = useState("");
  const [attempt, setAttempt] = useState(0);
  const retryKey = useRef<string | null>(null);
  const [fields, setFields] = useState({ finder_name: "", finder_email: "", finder_phone: "", preferred_contact: "", message: "" });
  const [contactConsent, setContactConsent] = useState(false);
  const locationHelpId = useId();
  const phoneId = useId();
  function updateField(name: keyof typeof fields, value: string) {
    retryKey.current = null;
    setFields((current) => ({ ...current, [name]: value }));
  }
  const locationRequest = useRef<AbortController | null>(null);
  const [location, setLocation] = useState<GeolocationPosition | null>(null);
  useEffect(() => () => locationRequest.current?.abort(), []);

  function removeLocation() {
    locationRequest.current?.abort();
    retryKey.current = null;
    setLocation(null);
    setLocationStatus("removed");
  }

  function requestLocation() {
    locationRequest.current?.abort();
    const request = new AbortController();
    locationRequest.current = request;
    retryKey.current = null;
    setLocation(null);

    if (!window.isSecureContext) return setLocationStatus("insecure");
    const policyDocument = document as Document & {
      permissionsPolicy?: { allowsFeature: (feature: string) => boolean };
      featurePolicy?: { allowsFeature: (feature: string) => boolean };
    };
    const policy = policyDocument.permissionsPolicy ?? policyDocument.featurePolicy;
    if (policy?.allowsFeature("geolocation") === false) return setLocationStatus("blocked");
    if (!navigator.geolocation) return setLocationStatus("unsupported");

    function finish(status: LocationStatus, position: GeolocationPosition | null = null) {
      if (request.signal.aborted) return;
      request.abort();
      setLocation(position);
      setLocationStatus(status);
    }

    setLocationStatus(navigator.permissions ? "permission" : "retrieving");
    // Permission state enriches the status only. Start the one-time request during the click.
    void Promise.resolve()
      .then(() => navigator.permissions?.query({ name: "geolocation" }))
      .then((permission) => {
        if (request.signal.aborted || !permission) return;
        const update = () => setLocationStatus(permission.state === "prompt" ? "permission" : "retrieving");
        update();
        permission.addEventListener?.("change", update, { signal: request.signal });
      }).catch(() => {
        if (!request.signal.aborted) setLocationStatus("retrieving");
      });
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          if (!Number.isFinite(latitude) || Math.abs(latitude) > 90
            || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
            return finish("unavailable");
          }
          finish("captured", position);
        },
        (error) => finish(error.code === 1 ? "denied" : error.code === 3 ? "timeout" : "unavailable"),
        { enableHighAccuracy: false, maximumAge: 0, timeout: 8000 },
      );
    } catch {
      finish("unavailable");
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

  const accuracy = location?.coords.accuracy;
  const accuracyM = accuracy !== undefined && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100000
    ? accuracy : null;
  const capturedAt = location && Number.isFinite(location.timestamp) ? new Date(location.timestamp) : null;

  return (
    <form
      action={action}
      onReset={(event) => event.preventDefault()}
      className="public-action finder-form"
      data-finder-message
      aria-busy={pending}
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
      <div>
        <label htmlFor={phoneId}>{ur ? "فون نمبر" : "Phone"}</label>
        <InternationalPhoneInput id={phoneId} name="finder_phone" ur={ur} value={fields.finder_phone}
          onChange={(phone) => updateField("finder_phone", phone)} disabled={pending}
          describedBy={`${phoneId}-help`} />
      </div>
      <p id={`${phoneId}-help`} className="form-help">{ur ? "ای میل یا فون نمبر درج کریں تاکہ مالک آپ سے رابطہ کر سکے۔" : "Enter an email or a phone number so the owner can contact you."}</p>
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
      {locationSharingAvailable && <section aria-labelledby={`${locationHelpId}-title`}>
        <h3 id={`${locationHelpId}-title`}>{ur ? "اپنا مقام شیئر کریں" : "Share your location"}</h3>
        <p id={locationHelpId} className="form-help">
          {ur
            ? "مقام شیئر کرنا اختیاری ہے۔ پیغام بھیجنے پر آپ کا مقام ایک بار اس چیز کے رجسٹرڈ مالک سے شیئر ہوگا۔"
            : "Location sharing is optional. When you send this message, your location will be shared once with this item's registered owner."}
        </p>
        <div className="finder-location-actions">
          <button type="button" className="button" aria-describedby={locationHelpId} disabled={pending || locationPending} onClick={requestLocation}>
            {location ? (ur ? "مقام دوبارہ حاصل کریں" : "Update location") : (ur ? "میرا موجودہ مقام استعمال کریں" : "Use my current location")}
          </button>
          {(location || locationPending) && (
            <button type="button" className="button" disabled={pending} onClick={removeLocation}>
              {locationPending ? (ur ? "منسوخ کریں" : "Cancel location request") : (ur ? "مقام ہٹائیں" : "Remove location")}
            </button>
          )}
        </div>
        <p role="status" className="form-help">
          {locationStatus === "captured" ? <>
            <span aria-hidden="true">✓ </span>{ur ? "مقام اس پیغام کے ساتھ منسلک ہے۔" : "Location attached to this message."}
            {accuracyM !== null && <> {ur ? "تخمینی درستگی" : "Approximate accuracy"} <bdi>{Math.round(accuracyM)} m</bdi>.</>}
          </> : locationStatus === "idle" ? null : locationCopy[locationStatus][ur ? 1 : 0]}
        </p>
      </section>}
      {location && locationSharingAvailable && <>
        <input type="hidden" name="location_consent" value="on" />
        <input type="hidden" name="latitude" value={location.coords.latitude} />
        <input type="hidden" name="longitude" value={location.coords.longitude} />
        {accuracyM !== null && <input type="hidden" name="accuracy_m" value={accuracyM} />}
        {capturedAt && Number.isFinite(capturedAt.getTime()) && <input type="hidden" name="captured_at" value={capturedAt.toISOString()} />}
      </>}
      <label>
        <input type="checkbox" name="contact_consent_accepted" required checked={contactConsent} disabled={pending} onChange={(event) => { retryKey.current = null; setContactConsent(event.target.checked); }} />
        {ur
          ? "میں اپنی رابطے کی معلومات اس چیز کے مالک کے ساتھ شیئر کرنے پر رضامند ہوں۔"
          : "I consent to sharing my contact details with this item's owner."}
      </label>
      {state.status === "unavailable" && (
        <p role="alert" className="form-notice">
          {ur
            ? "پیغام ابھی نہیں بھیجا جا سکا۔"
            : "The message could not be submitted right now."}
        </p>
      )}
      {state.status === "limited" && <p role="alert" className="form-notice">{ur ? "کوششیں بہت زیادہ ہو گئی ہیں۔ پیغام نہیں بھیجا گیا۔ کچھ دیر بعد دوبارہ کوشش کریں۔" : "Too many attempts. Your message was not sent. Please wait a few minutes and try again."}</p>}
      {state.status === "invalid_contact" && <p role="alert" className="form-notice">{ur ? "درست ای میل یا ملکی کوڈ کے ساتھ فون نمبر درج کریں، پیغام اور رضامندی بھی چیک کریں۔" : "Enter a valid email or phone number with country code, and check your message and consent."}</p>}
      {state.status === "invalid_location" && <p role="alert" className="form-notice">{ur ? "مقام درست نہیں ہے۔ مقام دوبارہ حاصل کریں یا اسے ہٹا کر پیغام بھیجیں۔" : "The shared location is invalid. Update or remove it and try again."}</p>}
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
