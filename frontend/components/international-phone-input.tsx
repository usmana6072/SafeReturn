"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { CountryCode } from "libphonenumber-js";
import { phoneCountries, phoneDigits, phoneDraft, savedPhoneDraft } from "../lib/phone-number";
import type { PhoneDraft } from "../lib/phone-number";
import styles from "./international-phone-input.module.css";

type PhoneInputProps = {
  id?: string;
  name?: string;
  ur: boolean;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  onBlur?: () => void;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  autoComplete?: string;
  describedBy?: string;
  invalid?: boolean;
};

export function InternationalPhoneInput({
  id, name, ur, value, defaultValue = "", onChange, onBlur, required, disabled, readOnly,
  autoComplete = "tel", describedBy, invalid,
}: PhoneInputProps) {
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [draft, setDraft] = useState(() => savedPhoneDraft(value ?? defaultValue));
  const [previousValue, setPreviousValue] = useState(value);
  const [touched, setTouched] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState(false);

  if (previousValue !== value) {
    setPreviousValue(value);
    setDraft(savedPhoneDraft(value ?? defaultValue));
    setTouched(false);
  }

  const locale = ur ? "ur" : "en";
  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    const english = new Intl.DisplayNames(["en"], { type: "region" });
    return phoneCountries.map((country) => ({
      ...country,
      label: names.of(country.iso) ?? country.iso,
      english: english.of(country.iso) ?? country.iso,
    })).sort((left, right) => left.label.localeCompare(right.label, locale));
  }, [locale]);
  const selected = countries.find((country) => country.iso === draft.country && country.code === draft.code);
  const term = phoneDigits(query).trim().toLocaleLowerCase(locale);
  const results = countries.filter((country) =>
    /^\+?\d+$/.test(term) ? country.code.startsWith(term.replace("+", "")) :
      [country.label, country.english, country.iso].some((text) => text.toLocaleLowerCase(locale).includes(term)));
  const countryLabel = ur ? "ملک منتخب کریں" : "Select country";
  const codeLabel = ur ? "ملک کا کوڈ" : "Country code";
  const searchLabel = ur ? "ملک تلاش کریں" : "Search country";
  const dialogId = `${uid}-country`;
  const listId = `${uid}-countries`;
  const errorId = `${uid}-error`;

  function validation(current: PhoneDraft) {
    if (disabled || readOnly) return "";
    if (!current.text && required) return ur ? "فون نمبر درج کریں۔" : "Enter a phone number.";
    if (current.text && !current.canonical) return ur ? "درست فون نمبر درج کریں۔" : "Enter a valid phone number.";
    return "";
  }

  const error = validation(draft);
  useEffect(() => { input.current?.setCustomValidity(error); }, [error]);

  const canonical = draft.canonical;
  useEffect(() => {
    const form = input.current?.form;
    const fieldName = name;
    if (!form || !fieldName) return;
    const normalize = (event: FormDataEvent) => {
      if (event.formData.has(fieldName) && (canonical || !error)) event.formData.set(fieldName, canonical);
    };
    function reset(event: Event) {
      queueMicrotask(() => {
        if (!event.defaultPrevented && value === undefined) {
          setDraft(savedPhoneDraft(defaultValue));
          setTouched(false);
        }
      });
    }
    form.addEventListener("formdata", normalize);
    form.addEventListener("reset", reset);
    return () => {
      form.removeEventListener("formdata", normalize);
      form.removeEventListener("reset", reset);
    };
  }, [canonical, defaultValue, error, name, value]);

  function change(next: PhoneDraft) {
    setDraft(next);
    input.current?.setCustomValidity(validation(next));
    if (value !== undefined) setPreviousValue(next.canonical);
    onChange?.(next.canonical);
  }

  function open() {
    setQuery("");
    setActive(Math.max(0, countries.findIndex((country) => country.iso === selected?.iso)));
    dialog.current?.showModal();
    setExpanded(true);
    search.current?.focus();
  }

  function select(country: CountryCode) {
    if (country !== draft.country || !selected) {
      const text = draft.canonical && /^[+]|^00/.test(phoneDigits(draft.text).trim())
        ? draft.canonical.slice(draft.code.length + 1)
        : draft.text;
      change(phoneDraft(text, country, true));
    }
    dialog.current?.close();
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (results.length) setActive((active + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (results[active]) select(results[active].iso);
    }
  }

  useEffect(() => {
    if (expanded) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, expanded, query]);

  return (
    <div className={styles.field} aria-disabled={disabled || undefined}>
      <div className={styles.control} dir="ltr">
        <button ref={trigger} type="button" className={styles.trigger}
          aria-haspopup="dialog" aria-expanded={expanded} aria-controls={dialogId}
          aria-label={`${countryLabel}, ${selected?.label ?? codeLabel} +${draft.code}`}
          onClick={open} disabled={disabled || readOnly}>
          {selected && <span aria-hidden="true" className={styles.flag}>{selected.flag}</span>}
          <bdi>+{draft.code}</bdi><span aria-hidden="true" className={styles.chevron} />
        </button>
        <input
          ref={input} id={id ?? uid} name={name} type="tel" inputMode="tel" autoComplete={autoComplete}
          className={styles.number} value={draft.text} maxLength={64} required={required}
          disabled={disabled} readOnly={readOnly}
          aria-invalid={invalid || (touched && Boolean(error)) || undefined}
          aria-describedby={[describedBy, touched && error && !invalid ? errorId : undefined].filter(Boolean).join(" ") || undefined}
          onChange={(event) => {
            const pasted = (event.nativeEvent as InputEvent).inputType === "insertFromPaste";
            change(phoneDraft(event.currentTarget.value, draft.country, pasted));
          }}
          onBlur={() => {
            setTouched(true);
            if (canonical && draft.text) {
              const formatted = phoneDraft(draft.text, draft.country, true);
              if (formatted.canonical === canonical) setDraft(formatted);
            }
            onBlur?.();
          }}
          onInvalid={() => setTouched(true)}
        />
      </div>
      {touched && error && !invalid && <p className={styles.error} id={errorId} role="alert">{error}</p>}
      <dialog ref={dialog} id={dialogId} className={styles.dialog} dir={ur ? "rtl" : "ltr"}
        aria-labelledby={`${dialogId}-title`}
        onCancel={(event) => event.stopPropagation()}
        onClose={(event) => { event.stopPropagation(); setExpanded(false); trigger.current?.focus(); }}>
        <div className={styles.heading}>
          <h2 id={`${dialogId}-title`}>{countryLabel}</h2>
          <button type="button" className={styles.close} onClick={() => dialog.current?.close()}
            aria-label={ur ? "بند کریں" : "Close"}>×</button>
        </div>
        <input ref={search} className={styles.search} type="search" role="combobox"
          aria-label={searchLabel} placeholder={searchLabel} autoComplete="off"
          aria-controls={listId} aria-expanded={expanded} aria-autocomplete="list"
          aria-activedescendant={expanded && results[active] ? `${listId}-${results[active].iso}` : undefined}
          value={query} onChange={(event) => { setQuery(event.currentTarget.value); setActive(0); }}
          onKeyDown={navigate} />
        {results.length === 0 && <p role="status">{ur ? "کوئی ملک نہیں ملا۔" : "No countries found."}</p>}
        <ul ref={list} id={listId} role="listbox" aria-label={countryLabel} className={styles.list}>
          {expanded && results.map((country, index) => (
            <li key={country.iso} id={`${listId}-${country.iso}`} role="option"
              aria-selected={country.iso === selected?.iso} data-active={index === active}
              onClick={() => select(country.iso)}>
              <span aria-hidden="true" className={styles.flag}>{country.flag}</span>
              <span>{country.label}</span><bdi>+{country.code}</bdi>
            </li>
          ))}
        </ul>
      </dialog>
    </div>
  );
}
