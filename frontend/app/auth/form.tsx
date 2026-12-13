"use client";

import { SafeReturnLoader } from "../../components/safereturn-loader";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { submitIdentity, FormState, saveAccount } from "./actions";
import type { Account } from "../../lib/auth/server";
import { CustomerIcon } from "../../components/customer-icon";
import { AuthNotice } from "./notice";

const initial: FormState = { status: "idle" };
function messages(ur: boolean, signup: boolean) {
  return {
    invalid: ur ? "درست معلومات درج کریں۔" : "Check your details and try again.",
    mismatch: ur ? "پاس ورڈ ایک جیسے نہیں ہیں۔" : "Passwords do not match.",
    denied: signup
      ? (ur ? "اکاؤنٹ نہیں بنایا جا سکا۔ معلومات چیک کریں یا موجودہ اکاؤنٹ سے لاگ اِن کریں۔" : "Unable to create an account. Check your details or sign in to an existing account.")
      : (ur ? "سائن اِن نہیں ہو سکا۔ معلومات اور ای میل کی تصدیق چیک کریں۔" : "Unable to sign in. Check your details and email confirmation."),
    unavailable: ur ? "سروس دستیاب نہیں۔ دوبارہ کوشش کریں۔" : "Service unavailable. Please try again.",
    limited: ur ? "کچھ دیر بعد دوبارہ کوشش کریں۔" : "Too many attempts. Please try again later.",
    email_limited: ur ? "ای میل بھیجنے کی حد پوری ہو گئی ہے۔ کچھ دیر بعد دوبارہ کوشش کریں۔" : "Email sending limit reached. Please try again later.",
    stale: ur ? "اکاؤنٹ بدل گیا ہے۔ صفحہ دوبارہ کھولیں۔" : "Account changed. Reload before saving again.",
  };
}
function Notice({ state, ur, signup = false }: { state: FormState; ur: boolean; signup?: boolean }) {
  if (state.status === "idle") return null;
  if (state.status === "confirmation") return <AuthNotice tone="success">{ur ? "اپنی ای میل میں تصدیقی لنک کھولیں، پھر لاگ اِن کریں۔" : "Check your email for a confirmation link, then log in. If you already have an account, use Log in."}</AuthNotice>;
  return <AuthNotice tone="error">{messages(ur, signup)[state.reason ?? "unavailable"]}</AuthNotice>;
}

/**
 * Login and signup share the same identity form. Signup validates both password inputs before
 * the action runs and keeps both values out of client state.
 */
export function IdentityForm({ mode, ur, returnTo }: { mode: "login" | "signup"; ur: boolean; returnTo?: string }) {
  const signup = mode === "signup";
  const [state, action, pending] = useActionState(submitIdentity.bind(null, mode), initial);
  const [visible, setVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const password = useRef<HTMLInputElement>(null), confirmation = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const [confirmationError, setConfirmationError] = useState<"required" | "mismatch" | null>(null);
  const [email, setEmail] = useState(""), [name, setName] = useState(""), [length, setLength] = useState(0);
  const [editAgain, setEditAgain] = useState<FormState | null>(null);
  const sent = signup && state.status === "confirmation" && editAgain !== state;
  const switchHref = signup ? (returnTo ? `/login?returnTo=${encodeURIComponent(returnTo)}` : "/login") : (returnTo ? `/signup?returnTo=${encodeURIComponent(returnTo)}` : "/signup");
  const longEnough = length >= 12;
  const mismatch = messages(ur, true).mismatch;

  useEffect(() => {
    if (!pending) submitting.current = false;
  }, [pending, state]);

  function checkConfirmation(showEmpty = false) {
    const field = confirmation.current;
    if (!field) return true;
    const error = !field.value ? (showEmpty ? "required" : null)
      : field.value === password.current?.value ? null : "mismatch";
    field.setCustomValidity(error === "mismatch" ? mismatch : "");
    setConfirmationError(error);
    return !error && Boolean(field.value);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    if (!signup) return;
    if (pending || submitting.current) {
      event.preventDefault();
    } else if (!checkConfirmation(true)) {
      event.preventDefault();
      confirmation.current?.focus();
    } else {
      submitting.current = true;
    }
  }
  if (sent) return <div className="auth-sent">
    <span className="auth-sent-icon"><CustomerIcon name="check"/></span>
    <h2>{ur ? "اپنی ای میل چیک کریں" : "Check your email"}</h2>
    <Notice state={state} ur={ur} signup/>
    <div className="auth-sent-actions">
      <Link className="ui-btn ui-btn--primary ui-btn--block" href={switchHref}>{ur ? "لاگ اِن" : "Log in"}</Link>
      <Link className="ui-btn ui-btn--secondary ui-btn--block" href="/auth/verify-email">{ur ? "تصدیق میں مدد" : "Confirmation help"}</Link>
    </div>
    <button type="button" className="auth-text-button" onClick={() => setEditAgain(state)}>{ur ? "دوسری ای میل استعمال کریں" : "Use a different email"}</button>
  </div>;
  return <>
    <form action={action} onSubmit={submit} className="auth-form" aria-busy={pending}>
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      {signup && <div className="auth-field"><label htmlFor="auth-name">{ur ? "پورا نام" : "Full name"}</label>
        <input id="auth-name" name="display_name" autoComplete="name" required maxLength={120}
          value={name} onChange={e => setName(e.target.value)} /></div>}
      <div className="auth-field"><label htmlFor="auth-email">{ur ? "ای میل" : "Email address"}</label>
        <input id="auth-email" name="email" type="email" inputMode="email" autoComplete={signup ? "email" : "username"}
          autoCapitalize="none" spellCheck={false} required maxLength={254} dir="ltr"
          value={email} onChange={e => setEmail(e.target.value)} /></div>
      <div className="auth-field">
        <label htmlFor="auth-password">{ur ? "پاس ورڈ" : "Password"}</label>
        <span className="auth-password">
          <input ref={password} id="auth-password" name="password" type={visible ? "text" : "password"} required
            minLength={signup ? 12 : 1} maxLength={128} dir="ltr"
            autoComplete={signup ? "new-password" : "current-password"}
            aria-describedby={signup ? "auth-password-hint" : undefined}
            onChange={signup ? e => { setLength(e.target.value.length); checkConfirmation(); } : undefined} />
          <button type="button" aria-pressed={visible} aria-controls="auth-password" onClick={() => setVisible(!visible)}
            aria-label={signup ? (visible ? (ur ? "پاس ورڈ چھپائیں" : "Hide password") : (ur ? "پاس ورڈ دکھائیں" : "Show password")) : undefined}>
            {visible ? (ur ? "چھپائیں" : "Hide") : (ur ? "دکھائیں" : "Show")}</button>
        </span>
        {signup && <p id="auth-password-hint" className={`auth-hint${longEnough ? " is-met" : ""}`}>
          {longEnough && <CustomerIcon name="check"/>}
          {ur ? "کم از کم ۱۲ حروف۔ ای میل کی تصدیق ضروری ہے۔" : "Use at least 12 characters. Email confirmation is required."}</p>}
        {/* After the field (not in the label row) so keyboard focus runs email → password → Show → recovery → Log in. */}
        {!signup && <p className="auth-recovery"><Link className="auth-inline-link" href="/auth/forgot-password">{ur ? "پاس ورڈ بھول گئے؟" : "Forgot password?"}</Link></p>}
      </div>
      {signup && <div className="auth-field">
        <label htmlFor="auth-confirm-password">{ur ? "پاس ورڈ کی تصدیق کریں" : "Confirm Password"}</label>
        <span className="auth-password">
          <input ref={confirmation} id="auth-confirm-password" name="confirm_password" type={confirmVisible ? "text" : "password"}
            required autoComplete="new-password" maxLength={128} dir="ltr"
            placeholder={ur ? "پاس ورڈ دوبارہ درج کریں" : "Re-enter your password"}
            aria-invalid={Boolean(confirmationError)} aria-describedby={confirmationError ? "auth-confirm-password-error" : undefined}
            onChange={() => checkConfirmation()} onInvalid={() => checkConfirmation(true)}/>
          <button type="button" aria-pressed={confirmVisible} aria-controls="auth-confirm-password" onClick={() => setConfirmVisible(!confirmVisible)}
            aria-label={confirmVisible ? (ur ? "تصدیقی پاس ورڈ چھپائیں" : "Hide confirmation password") : (ur ? "تصدیقی پاس ورڈ دکھائیں" : "Show confirmation password")}>
            {confirmVisible ? (ur ? "چھپائیں" : "Hide") : (ur ? "دکھائیں" : "Show")}
          </button>
        </span>
        {confirmationError && <p className="auth-hint is-error" id="auth-confirm-password-error" role="alert">
          {confirmationError === "mismatch" ? mismatch : (ur ? "پاس ورڈ دوبارہ درج کریں۔" : "Please confirm your password.")}
        </p>}
      </div>}
      <Notice state={state} ur={ur} signup={signup} />
      <button className="ui-btn ui-btn--primary ui-btn--lg ui-btn--block auth-submit" type="submit" disabled={pending}>
        {pending && <span className="auth-spinner" aria-hidden="true" />}
        {pending ? <SafeReturnLoader variant="inline" ur={ur}/>
          : signup ? (ur ? "اکاؤنٹ بنائیں" : "Create account") : (ur ? "لاگ اِن" : "Log in")}
      </button>
    </form>
    {state.status === "confirmation" && <p><Link className="auth-inline-link" href="/auth/verify-email">{ur ? "تصدیق میں مدد" : "Confirmation help"}</Link></p>}
    <p className="auth-switch">{signup ? (ur ? "پہلے سے اکاؤنٹ ہے؟ " : "Already have an account? ")
      : (ur ? "نیا اکاؤنٹ؟ " : "New to SafeReturn? ")}
      <Link className="auth-inline-link" href={switchHref}>
        {signup ? (ur ? "لاگ اِن" : "Log in") : (ur ? "اکاؤنٹ بنائیں" : "Create an account")}</Link></p>
  </>;
}

export function AccountForm({ account, initialName, ur }: {
  account: Account; initialName: string; ur: boolean;
}) {
  const [state, action, pending] = useActionState(saveAccount, initial);
  return <form action={action} className="account-form">
    <input type="hidden" name="version" value={account.version} />
    <label>{ur ? "نام" : "Display name"}<input name="display_name" required maxLength={120}
      autoComplete="name" defaultValue={account.display_name ?? initialName} /></label>
    <label>{ur ? "زبان" : "Preferred language"}<select name="preferred_locale" defaultValue={account.preferred_locale}>
      <option value="en">English</option><option value="ur">اردو</option>
    </select></label>
    <Notice state={state} ur={ur} />
    <button className="button" type="submit" disabled={pending}>
      {pending ? <SafeReturnLoader variant="inline" ur={ur} message={ur ? "محفوظ ہو رہا ہے" : "Saving…"}/> : (ur ? "محفوظ کریں" : "Save changes")}</button>
  </form>;
}
