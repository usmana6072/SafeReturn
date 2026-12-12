"use client";

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from "react";
import { AdminIcon } from "./admin-icons";
import { AdminButton } from "./admin-ui";
import { adminMessages } from "../lib/admin-messages";
import styles from "./admin-workspace.module.css";

export type ToastType = "success" | "error" | "warning" | "info";

export interface ToastMessage {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

const noop = () => {};
const ToastContext = createContext<ToastContextValue>({ showToast: noop, toasts: [], dismissToast: noop });
const tones = {
  success: ["check", "success"], error: ["alert-circle", "danger"],
  warning: ["alert-triangle", "warning"], info: ["info", "info"],
} as const;

export function AdminToastProvider({ children, ur = false }: { children: React.ReactNode; ur?: boolean }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const sequence = useRef(0);

  const dismissToast = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts(prev => prev.filter(toast => toast.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: ToastType = "success") => {
    const id = String(++sequence.current);
    setToasts(prev => [...prev.slice(-2), { id, message, type }]);
    timers.current.set(id, setTimeout(() => dismissToast(id), type === "error" ? 8000 : 5000));
  }, [dismissToast]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  return <ToastContext.Provider value={{ showToast, toasts, dismissToast }}>
    {children}
    <AdminToastContainer toasts={toasts} onDismiss={dismissToast} ur={ur}/>
  </ToastContext.Provider>;
}

export function useAdminToast() {
  return useContext(ToastContext);
}

export function AdminToastContainer({ toasts, onDismiss, ur = false }: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
  ur?: boolean;
}) {
  const t = adminMessages[ur ? "ur" : "en"];
  return <div className={styles.toastStack} role="region" aria-label={t.feedback}>
    <div className="sr-only" aria-live="polite" aria-atomic="true">{toasts.filter(toast => toast.type !== "error").at(-1)?.message}</div>
    <div className="sr-only" aria-live="assertive" aria-atomic="true">{toasts.filter(toast => toast.type === "error").at(-1)?.message}</div>
    {toasts.map(toast => {
      const [icon, tone] = tones[toast.type];
      return <div key={toast.id} className={`${styles.toast} ${styles[tone]}`}>
        <AdminIcon name={icon}/>
        <span className={styles.toastMessage}>{toast.message}</span>
        <AdminButton variant="icon" onClick={() => onDismiss(toast.id)} aria-label={t.dismiss}><AdminIcon name="x"/></AdminButton>
      </div>;
    })}
  </div>;
}
