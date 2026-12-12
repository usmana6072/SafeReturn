"use client";
import { useEffect, useRef, useState } from "react";
import { CustomerIcon } from "./customer-icon";

/**
 * Copies an identifier that is already displayed on the page (CP.03.09). It never receives a
 * token or credential: callers pass the short tag reference only. Feedback is announced politely
 * and reverts after a moment; if the clipboard is unavailable the text stays selectable.
 */
export function CopyId({ value, ur }: { value: string; ur: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setState("copied"); } catch { setState("failed"); }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2500);
  }
  const label = ur ? "ٹیگ آئی ڈی کاپی کریں" : "Copy tag ID";
  return <>
    <button type="button" className="qp-copy" onClick={copy} aria-label={label} title={label}><CustomerIcon name="copy"/></button>
    <span className="qp-copy-state" role="status">{state === "copied" ? (ur ? "کاپی ہو گیا" : "Copied") : state === "failed" ? (ur ? "منتخب کر کے کاپی کریں" : "Select and copy instead") : ""}</span>
  </>;
}
