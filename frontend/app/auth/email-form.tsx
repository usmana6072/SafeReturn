"use client";

import { useActionState } from "react";
import { useState } from "react";
import { requestEmail, resetPassword, type FormState } from "./actions";

export function EmailForm({ mode, ur }: { mode: "resend" | "recovery" | "reset"; ur: boolean }) {
  const action = mode === "reset" ? resetPassword : requestEmail.bind(null, mode);
  const [state, submit, pending] = useActionState(action, { status: "idle" } as FormState);
  const [visible, setVisible] = useState(false);
  return <form action={submit} className="account-form">
    <label>{mode === "reset" ? (ur ? "نیا پاس ورڈ" : "New password") : (ur ? "ای میل" : "Email address")}
      <input name={mode === "reset" ? "password" : "email"} type={mode === "reset" ? (visible ? "text" : "password") : "email"}
        required autoComplete={mode === "reset" ? "new-password" : "email"}
        minLength={mode === "reset" ? 12 : undefined} maxLength={mode === "reset" ? 128 : 254} /></label>
    {mode === "reset" && <>
      <label>{ur ? "نئے پاس ورڈ کی تصدیق" : "Confirm new password"}
        <input name="confirm_password" type={visible ? "text" : "password"} required minLength={12} maxLength={128} autoComplete="new-password" /></label>
      <button type="button" className="button secondary" aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? (ur ? "پاس ورڈ چھپائیں" : "Hide password") : (ur ? "پاس ورڈ دکھائیں" : "Show password")}</button>
      <p className="form-help">{ur ? "کم از کم ۱۲ حروف استعمال کریں۔" : "Use at least 12 characters."}</p>
    </>}
    {state.status === "confirmation" && <p role="status">{ur ? "اگر مناسب اکاؤنٹ موجود ہے تو لنک ای میل کر دیا جائے گا۔ اسی براؤزر میں کھولیں۔"
      : "If an eligible account exists, a link will be emailed. Open it in this browser."}</p>}
    {state.status === "error" && <p role="status">{state.reason === "mismatch"
      ? (ur ? "پاس ورڈ ایک جیسے نہیں ہیں۔" : "The passwords do not match.")
      : state.reason === "invalid" && mode === "reset"
        ? (ur ? "کم از کم ۱۲ حروف کا پاس ورڈ درج کریں۔" : "Choose a password with at least 12 characters.")
        : (ur ? "درخواست مکمل نہیں ہوئی۔ معلومات یا لنک چیک کریں اور دوبارہ کوشش کریں۔"
          : "Unable to complete the request. Check your details or recovery link, then try again.")}</p>}
    <button className="button" disabled={pending}>{pending ? (ur ? "انتظار کریں…" : "Please wait…")
      : mode === "reset" ? (ur ? "پاس ورڈ محفوظ کریں" : "Save new password")
        : mode === "resend" ? (ur ? "تصدیقی لنک دوبارہ بھیجیں" : "Resend confirmation") : (ur ? "ری سیٹ لنک بھیجیں" : "Send reset link")}</button>
  </form>;
}
