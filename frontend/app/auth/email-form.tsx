"use client";

import { SafeReturnLoader } from "../../components/safereturn-loader";
import { useActionState, useState } from "react";
import { requestEmail, resetPassword, type FormState } from "./actions";
import { AuthNotice } from "./notice";

export function EmailForm({ mode, ur }: { mode: "resend" | "recovery" | "reset"; ur: boolean }) {
  const action = mode === "reset" ? resetPassword : requestEmail.bind(null, mode);
  const [state, submit, pending] = useActionState(action, { status: "idle" } as FormState);
  const [visible, setVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [password, setPassword] = useState(""), [confirm, setConfirm] = useState("");
  const reset = mode === "reset";
  const mismatch = reset && confirm.length > 0 && confirm !== password;
  return <form action={submit} className="auth-form" aria-busy={pending}>
    {reset ? <>
      <div className="auth-field"><label htmlFor="auth-new-password">{ur ? "نیا پاس ورڈ" : "New password"}</label>
        <span className="auth-password">
          <input id="auth-new-password" name="password" type={visible ? "text" : "password"} required autoComplete="new-password"
            minLength={12} maxLength={128} dir="ltr" aria-describedby="auth-reset-hint" onChange={e => setPassword(e.target.value)} />
          <button type="button" aria-label={ur ? "نیا پاس ورڈ دکھائیں" : "Show new password"} aria-pressed={visible} aria-controls="auth-new-password" onClick={() => setVisible(!visible)}>
            {visible ? (ur ? "چھپائیں" : "Hide") : (ur ? "دکھائیں" : "Show")}</button>
        </span>
        <p id="auth-reset-hint" className="auth-hint">{ur ? "کم از کم ۱۲ حروف استعمال کریں۔" : "Use at least 12 characters."}</p></div>
      <div className="auth-field"><label htmlFor="auth-confirm-password">{ur ? "نئے پاس ورڈ کی تصدیق" : "Confirm new password"}</label>
        <span className="auth-password">
          <input id="auth-confirm-password" name="confirm_password" type={confirmVisible ? "text" : "password"} required minLength={12} maxLength={128}
            autoComplete="new-password" dir="ltr" aria-invalid={mismatch || undefined} aria-describedby="auth-match-hint" onChange={e => setConfirm(e.target.value)} />
          <button type="button" aria-label={ur ? "تصدیقی پاس ورڈ دکھائیں" : "Show confirmation password"} aria-pressed={confirmVisible} aria-controls="auth-confirm-password" onClick={() => setConfirmVisible(!confirmVisible)}>
            {confirmVisible ? (ur ? "چھپائیں" : "Hide") : (ur ? "دکھائیں" : "Show")}</button>
        </span>
        <p id="auth-match-hint" className={`auth-hint${confirm && !mismatch ? " is-met" : ""}${mismatch ? " is-error" : ""}`} aria-live="polite">
          {!confirm ? "" : mismatch ? (ur ? "پاس ورڈ ابھی ایک جیسے نہیں ہیں۔" : "The passwords do not match yet.") : (ur ? "پاس ورڈ ایک جیسے ہیں۔" : "Passwords match.")}</p></div>
    </> : <div className="auth-field"><label htmlFor="auth-email">{ur ? "ای میل" : "Email address"}</label>
      <input id="auth-email" name="email" type="email" inputMode="email" required autoComplete="email" autoCapitalize="none"
        spellCheck={false} maxLength={254} dir="ltr" /></div>}
    {state.status === "confirmation" && <AuthNotice tone="success">{mode === "recovery"
      ? (ur ? "اگر مناسب اکاؤنٹ موجود ہے تو پاس ورڈ ری سیٹ کرنے کا لنک ای میل کر دیا جائے گا۔" : "If an eligible account exists, a password reset link will be emailed.")
      : (ur ? "اگر مناسب اکاؤنٹ موجود ہے تو لنک ای میل کر دیا جائے گا۔ اسی براؤزر میں کھولیں۔" : "If an eligible account exists, a link will be emailed. Open it in this browser.")}</AuthNotice>}
    {state.status === "error" && <AuthNotice tone="error">{state.reason === "mismatch"
      ? (ur ? "پاس ورڈ ایک جیسے نہیں ہیں۔" : "The passwords do not match.")
      : state.reason === "invalid" && reset
        ? (ur ? "کم از کم ۱۲ حروف کا پاس ورڈ درج کریں۔" : "Choose a password with at least 12 characters.")
        : (ur ? "درخواست مکمل نہیں ہوئی۔ معلومات یا لنک چیک کریں اور دوبارہ کوشش کریں۔"
          : "Unable to complete the request. Check your details or recovery link, then try again.")}</AuthNotice>}
    <button className="ui-btn ui-btn--primary ui-btn--lg ui-btn--block auth-submit" disabled={pending || mismatch}>
      {pending && <span className="auth-spinner" aria-hidden="true" />}
      {pending ? <SafeReturnLoader variant="inline" ur={ur}/>
        : reset ? (ur ? "پاس ورڈ محفوظ کریں" : "Save new password")
          : mode === "resend" ? (ur ? "تصدیقی لنک دوبارہ بھیجیں" : "Resend confirmation") : (ur ? "ری سیٹ لنک بھیجیں" : "Send reset link")}</button>
  </form>;
}
