"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { AdminNavigationItem } from "../lib/admin-navigation";
import { AdminIcon } from "./admin-icons";
import { AdminButton } from "./admin-ui";
import { trapAdminDialogTab } from "./admin-dialog-focus";
import management from "./admin-management.module.css";
import styles from "./admin-search.module.css";

export function AdminSearch({ ur, items }: { ur: boolean; items: AdminNavigationItem[] }) {
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const heading = useId();
  const name = ur ? "انتظامی حصے تلاش کریں" : "Search administration";
  const normalized = query.trim().normalize("NFKC").toLowerCase();
  const matches = items.filter(item => item.label.some(label => label.normalize("NFKC").toLowerCase().includes(normalized)) ||
    item.path.slice(7).replaceAll("-", " ").includes(normalized));

  const open = useCallback(() => {
    const dialog = panel.current;
    if (!dialog || dialog.open || document.querySelector("dialog[open]")) return;
    const focused = document.activeElement;
    previousFocus.current = focused instanceof HTMLElement && focused !== document.body ? focused : button.current;
    setQuery("");
    dialog.showModal();
    input.current?.focus();
  }, []);

  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);

  function keyboard(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      panel.current?.close();
      return;
    }
    if (event.key === "Tab") {
      trapAdminDialogTab(event);
      return;
    }
    const links = Array.from(results.current?.querySelectorAll("a") ?? []);
    const current = links.findIndex(link => link === document.activeElement);
    if (event.key === "Enter" && event.target === input.current && links.length) {
      event.preventDefault();
      links[0].click();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && links.length) {
      event.preventDefault();
      if (event.key === "ArrowUp" && current === 0) input.current?.focus();
      else links[event.key === "ArrowDown" ? (current + 1) % links.length : current < 0 ? links.length - 1 : current - 1].focus();
    }
  }

  return <>
    <button ref={button} type="button" onClick={open} className={styles.trigger}
      aria-label={name} title={name} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
      <AdminIcon name="search" size={18}/>
    </button>
    <dialog ref={panel} aria-labelledby={heading} className={styles.dialog} onKeyDown={keyboard}
      onClose={() => { (previousFocus.current?.isConnected ? previousFocus.current : button.current)?.focus(); }}>
      <div className={styles.top}>
        <h2 id={heading}>{name}</h2>
        <AdminButton variant="ghost" onClick={() => panel.current?.close()}>{ur ? "بند کریں" : "Close"}</AdminButton>
      </div>
      <label className={management.field}>{ur ? "حصے کا نام" : "Module name"}
        <input ref={input} type="search" value={query} maxLength={80} autoComplete="off" onChange={event => setQuery(event.target.value)}/>
      </label>
      {query && <AdminButton variant="ghost" onClick={() => { setQuery(""); input.current?.focus(); }}>{ur ? "تلاش صاف کریں" : "Clear search"}</AdminButton>}
      {matches.length ? <nav aria-label={ur ? "تلاش کے نتائج" : "Search results"}>
        <ul ref={results} className={styles.results}>{matches.map(item => <li key={item.path}>
          <Link href={item.path} prefetch={false} onClick={() => panel.current?.close()}>
            <AdminIcon name={item.icon} size={15}/>{item.label[ur ? 1 : 0]}
          </Link>
        </li>)}</ul></nav> : <p className={styles.empty} role="status">{ur ? "کوئی مماثل حصہ نہیں" : "No matching modules"}</p>}
    </dialog>
  </>;
}
