import type { QRState } from "../app/qr-actions";

// Shared by the QR forms and the tiny public activation form, so the public scan page does not pull in the whole profile editor.
export const noticeText = (ur: boolean) => ({
  stale: ur ? "معلومات بدل گئی ہیں۔ دوبارہ لوڈ کریں؛ آپ کی تبدیلی محفوظ نہیں ہوئی۔" : "This profile changed. Your changes were not saved. Reload before trying again.",
  denied: ur ? "اجازت نہیں ملی۔ ای میل کی تصدیق کریں یا دوبارہ لاگ اِن کریں۔" : "Action denied. Check email verification, sign in again for medical publication, or restart activation if it expired.",
  invalid: ur ? "معلومات اور اشاعت کی رضامندی چیک کریں۔" : "Check the fields and required publication consent.",
  limited: ur ? "کچھ دیر بعد دوبارہ کوشش کریں۔" : "Too many attempts. Please try again later.",
  unavailable: ur ? "سروس دستیاب نہیں۔ دوبارہ کوشش کریں۔" : "Service unavailable. Please retry. Your changes have not been confirmed.",
});
export function Notice({ state, ur }: { state: QRState; ur: boolean }) {
  if (state.status === "idle") return null;
  return <p role="alert" className="form-notice">{noticeText(ur)[state.reason ?? "unavailable"]}</p>;
}
