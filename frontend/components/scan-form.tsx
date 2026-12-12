"use client";

import { useActionState } from "react";
import { beginScan, type QRState } from "../app/qr-actions";
import { Notice } from "./qr-notice";

// Split out of qr-forms.tsx: the public scan page only needs this small form, not the profile editors.
const initial: QRState = { status: "idle" };
export function ScanForm({ token, ur }: { token: string; ur: boolean }) {
  const [state, action, pending] = useActionState(beginScan.bind(null, token), initial);
  return <form action={action}><Notice state={state} ur={ur} /><button className="button" disabled={pending}>{ur ? "QR فعال کریں" : "Activate QR"}</button></form>;
}
