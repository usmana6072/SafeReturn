"use client";

import React, { useContext, useEffect, useId, useRef } from "react";
import { AdminIcon } from "./admin-icons";
import { AdminLanguageContext } from "./admin-language";
import { AdminButton } from "./admin-ui";
import { trapAdminDialogTab } from "./admin-dialog-focus";
import { adminMessages } from "../lib/admin-messages";
import styles from "./admin-workspace.module.css";

export interface AdminConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function AdminConfirmDialog({ isOpen, title, message, confirmLabel, cancelLabel, variant = "primary",
  loading = false, onConfirm, onCancel }: AdminConfirmDialogProps) {
  const ur = useContext(AdminLanguageContext);
  const t = adminMessages[ur ? "ur" : "en"];
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const submitted = useRef(false);

  useEffect(() => {
    const panel = dialog.current;
    if (!isOpen || !panel) return;
    const trigger = document.activeElement;
    panel.showModal();
    cancelButton.current?.focus();
    return () => {
      panel.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!loading) submitted.current = false;
    if (loading && isOpen) dialog.current?.focus();
  }, [loading, isOpen]);

  const danger = variant === "danger";

  return <dialog ref={dialog} className={styles.confirmation} aria-labelledby={id} aria-describedby={`${id}-message`}
    onKeyDown={trapAdminDialogTab}
    onCancel={event => {
      event.preventDefault();
      if (!loading && !submitted.current) onCancel();
    }}>
    <div className={styles.confirmPanel}>
      <div className={styles.confirmBody}>
        <span className={`${styles.stateIcon} ${danger ? styles.danger : styles.info}`}>
          <AdminIcon name={danger ? "alert-triangle" : "info"}/>
        </span>
        <div><h2 id={id}>{title}</h2><p id={`${id}-message`}>{message}</p></div>
      </div>
      <div className={styles.confirmActions}>
        <button type="button" ref={cancelButton} className={`${styles.button} ${styles.outline}`} onClick={onCancel} disabled={loading}>
          {cancelLabel ?? t.cancel}
        </button>
        <AdminButton variant={danger ? "destructive" : "primary"} loading={loading} onClick={() => {
          if (submitted.current) return;
          submitted.current = true;
          try { onConfirm(); }
          finally {
            // The caller owns the async transaction and sets loading; suppress repeat same-tick activations.
            queueMicrotask(() => { submitted.current = false; });
          }
        }}>{loading ? t.working : confirmLabel ?? t.confirm}</AdminButton>
      </div>
    </div>
  </dialog>;
}
