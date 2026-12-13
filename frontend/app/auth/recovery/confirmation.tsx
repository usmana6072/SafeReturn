"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { confirmRecovery, type FormState } from "../actions";
import { AuthNotice } from "../notice";

export function RecoveryConfirmation({ ur }: { ur: boolean }) {
  const token = useRef("");
  const [ready, setReady] = useState(false);
  const [state, submit, pending] = useActionState(async (previous: FormState, form: FormData) => {
    form.set("token_hash", token.current);
    return confirmRecovery(previous, form);
  }, { status: "idle" });

  useEffect(() => {
    // Fragments stay out of HTTP URLs. Retain the token only for this page's submission.
    if (window.location.hash) {
      const values = new URLSearchParams(window.location.hash.slice(1)).getAll("token_hash");
      token.current = values.length === 1 && /^[A-Za-z0-9_-]{32,128}$/.test(values[0]) ? values[0] : "";
      window.history.replaceState(null, "", window.location.pathname);
    }
    setReady(true);
  }, []);

  const invalid = ready && (!token.current || state.reason === "invalid");
  const unavailable = state.reason === "unavailable" || state.reason === "denied";
  return <form action={submit} className="auth-form" aria-busy={pending}>
    {invalid ? <AuthNotice tone="error">{ur
      ? "یہ ری سیٹ لنک درست نہیں، ختم ہو گیا ہے یا پہلے استعمال ہو چکا ہے۔"
      : "This recovery link is invalid, expired, or already used."}</AuthNotice>
      : unavailable ? <AuthNotice tone="error">{ur ? "اس وقت لنک کی تصدیق نہیں ہو سکی۔ دوبارہ کوشش کریں۔" : "We couldn't verify this link right now. Please try again."}</AuthNotice>
        : state.reason === "limited" && <AuthNotice tone="error">{ur ? "کوششیں بہت زیادہ ہیں۔ کچھ دیر بعد دوبارہ کوشش کریں۔" : "Too many attempts. Wait a few minutes and try again."}</AuthNotice>}
    {invalid ? <Link className="ui-btn ui-btn--primary ui-btn--lg ui-btn--block" href="/auth/forgot-password">
      {ur ? "نیا لنک حاصل کریں" : "Request a new link"}
    </Link> : <button className="ui-btn ui-btn--primary ui-btn--lg ui-btn--block" disabled={!ready || pending}>
      {pending ? (ur ? "تصدیق ہو رہی ہے…" : "Verifying…") : (ur ? "جاری رکھیں" : "Continue to reset password")}
    </button>}
  </form>;
}
