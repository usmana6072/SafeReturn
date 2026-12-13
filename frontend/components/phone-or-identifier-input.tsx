"use client";

import { useRef, useState } from "react";
import { internationalPhonePattern, phoneDraft } from "../lib/phone-number";
import { InternationalPhoneInput } from "./international-phone-input";
import styles from "./international-phone-input.module.css";

export function PhoneOrIdentifierInput({
  id, name, ur, value, onChange, disabled, identifierPlaceholder, identifierLabel,
}: {
  id: string;
  name?: string;
  ur: boolean;
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  identifierPlaceholder?: string;
  identifierLabel: string;
}) {
  const [phone, setPhone] = useState(() => internationalPhonePattern.test(value ?? ""));
  const [internalValue, setInternalValue] = useState("");
  const displayed = value ?? internalValue;
  const lastIdentifier = useRef("");
  const lastPhone = useRef("");

  function change(next: string) {
    if (value === undefined) setInternalValue(next);
    onChange?.(next);
  }

  function switchMode() {
    if (phone) {
      lastPhone.current = displayed;
      change(lastIdentifier.current);
    } else {
      lastIdentifier.current = displayed;
      const canonical = displayed.trim().startsWith("+") ? phoneDraft(displayed).canonical : "";
      change(lastPhone.current || canonical);
    }
    setPhone(!phone);
  }

  return <div className={styles.alternatives}>
    {phone
      ? <InternationalPhoneInput id={id} name={name} value={displayed} onChange={change}
        ur={ur} required disabled={disabled} autoComplete="off" />
      : <input id={id} name={name} required minLength={4} maxLength={80} dir="ltr" autoComplete="off"
        value={displayed} onChange={(event) => change(event.currentTarget.value)}
        disabled={disabled} placeholder={identifierPlaceholder} />}
    <button type="button" className={styles.mode} onClick={switchMode} disabled={disabled} aria-controls={id}>
      {phone ? identifierLabel : ur ? "فون نمبر استعمال کریں" : "Use a phone number"}
    </button>
  </div>;
}
