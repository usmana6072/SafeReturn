"use client";
import { PhoneOrIdentifierInput } from "./phone-or-identifier-input";

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useState, type FormEvent } from "react";
import { AdminCard, AdminPageHeader } from "./admin-ui";

type Instructions = { version: string; bank_name: string; account_title: string; account_number: string; raast_id: string; instructions_en: string; instructions_ur: string; approved_by: string; approved_at: string };
const fields = [
  ["bank_name", "Bank name", "بینک کا نام", 160],
  ["account_title", "Account title", "اکاؤنٹ کا عنوان", 160],
  ["account_number", "Account number", "اکاؤنٹ نمبر", 80],
  ["raast_id", "Raast ID", "راست آئی ڈی", 80],
  ["instructions_en", "Instructions in English", "انگریزی ہدایات", 2000],
  ["instructions_ur", "Instructions in Urdu", "اردو ہدایات", 2000],
] as const;

export function PaymentInstructionsAdmin({ ur }: { ur: boolean }) {
  const [active, setActive] = useState<Instructions | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  async function load() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/admin/payment-instructions-api", { cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 403 ? "FORBIDDEN" : "SERVICE_UNAVAILABLE");
      const value = await response.json() as Instructions | null;
      setActive(value);
      setValues(Object.fromEntries(fields.map(([key]) => [key, value?.[key] ?? ""])));
    } catch { setError(ur ? "ادائیگی کی ہدایات لوڈ نہیں ہو سکیں۔" : "Could not load payment instructions."); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);
  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setStatus("");
    const summary = fields.map(([key, en]) => `${en}: ${values[key] ?? ""}`).join("\n");
    if (!window.confirm(`${ur ? "نئی ادائیگی کی تفصیلات شائع کریں؟" : "Publish these payment instructions?"}\n\n${summary}`)) return;
    setSaving(true);
    try {
      const response = await fetch("/admin/payment-instructions-api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...values, confirm_publish: true }) });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error?.code === "FORBIDDEN" ? "FORBIDDEN" : body?.error?.code === "VALIDATION_ERROR" ? "VALIDATION_ERROR" : "SERVICE_UNAVAILABLE");
      }
      setActive(await response.json() as Instructions);
      setStatus(ur ? "نئی ہدایات شائع کر دی گئی ہیں۔" : "New instructions published.");
      await load();
    } catch (e) {
      const code = (e as Error).message;
      setError(code === "FORBIDDEN" ? (ur ? "آپ کو اس کارروائی کی اجازت نہیں۔" : "You are not authorized to manage payment instructions.") : code === "VALIDATION_ERROR" ? (ur ? "تمام معلومات درست طور پر پُر کریں۔" : "Check that all fields are valid.") : (ur ? "ہدایات شائع نہیں ہو سکیں۔" : "Could not publish payment instructions."));
    } finally { setSaving(false); }
  }
  return <><AdminPageHeader title={ur ? "ادائیگی کی ہدایات" : "Payment Instructions"} description={ur ? "چیک آؤٹ پر دکھائی جانے والی بینک اور راست معلومات۔" : "Bank and Raast details displayed to customers at checkout."}/>
    <AdminCard><section className="space-y-5 p-5">
      {busy && <SafeReturnLoader variant="section" ur={ur} message={ur ? "ادائیگی کی ہدایات لوڈ ہو رہی ہیں" : "Loading payment instructions…"}/>}
      {error && <p role="alert">{error}</p>}{status && <p role="status">{status}</p>}
      {!busy && <><h2>{ur ? "موجودہ فعال ہدایات" : "Current active instructions"}</h2>
        {active ? <div className="grid gap-2 sm:grid-cols-2"><p>Version: <bdi>{active.version}</bdi></p><p>Published: <bdi>{active.approved_at}</bdi></p>{fields.map(([key, en, urLabel]) => <p key={key}><strong>{ur ? urLabel : en}:</strong> <bdi>{active[key]}</bdi></p>)}</div> : <p>{ur ? "ابھی کوئی ہدایات شائع نہیں ہوئیں۔" : "No instructions have been published."}</p>}
        <h2>{ur ? "نیا ورژن شائع کریں" : "Publish a new version"}</h2>
        <p>{ur ? "اشاعت سے پہلے تمام معلومات کی تصدیق کریں۔ سابقہ ورژن آڈٹ کے لیے محفوظ رہیں گے۔" : "Review every field before publishing. Previous versions remain available in the audit history."}</p>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={publish}>{fields.map(([key, en, urLabel, max]) => key === "raast_id" ? <div key={key}>
          <label htmlFor="payment-raast-id">{ur ? urLabel : en}</label>
          <PhoneOrIdentifierInput id="payment-raast-id" ur={ur} value={values[key] ?? ""} disabled={saving}
            onChange={raast_id => setValues(current => ({ ...current, raast_id }))}
            identifierLabel={ur ? "راست آئی ڈی استعمال کریں" : "Use a Raast identifier"} />
        </div> : <label key={key} className={key.startsWith("instructions_") ? "sm:col-span-2" : ""}>{ur ? urLabel : en}<textarea required minLength={key === "account_number" ? 4 : 1} maxLength={max} rows={key.startsWith("instructions_") ? 4 : 2} autoComplete="off" value={values[key] ?? ""} onChange={e => setValues(current => ({ ...current, [key]: e.target.value }))}/></label>)}<button type="submit" disabled={saving || busy} className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50">{saving ? (ur ? "شائع ہو رہا ہے…" : "Publishing…") : (ur ? "تفصیلات کا جائزہ لے کر شائع کریں" : "Review and publish")}</button></form>
      </>}
    </section></AdminCard></>;
}
