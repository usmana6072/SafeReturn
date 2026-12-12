import { AuthNotice } from "./notice";

/** Shown when authentication interrupts a purchase (CP.01.09 / scenario D). The cart is stored on this device. */
export function CheckoutReturnNote({ returnTo, ur }: { returnTo?: string; ur: boolean }) {
  if (!returnTo || !/^\/(portal\/)?checkout(\/|\?|$)/.test(returnTo)) return null;
  return <AuthNotice>{ur ? "اس کے بعد آپ چیک آؤٹ پر واپس جائیں گے۔ آپ کا کارٹ اسی ڈیوائس پر محفوظ ہے۔"
    : "You’ll return to checkout next. Your cart is kept on this device."}</AuthNotice>;
}
