import React, { type ComponentProps, type ReactNode } from "react";
import { AdminIcon, type AdminIconName } from "./admin-icons";
import { adminMessages, adminStates, adminStatusLabels } from "../lib/admin-messages";
import styles from "./admin-workspace.module.css";

export type AdminBadgeVariant = "success" | "warning" | "danger" | "info" | "neutral";

export function AdminStatusBadge({ label, variant = "neutral", dot = true, className = "", ur = false }: {
  label?: string;
  variant?: AdminBadgeVariant;
  dot?: boolean;
  className?: string;
  ur?: boolean;
}) {
  const tone = Object.hasOwn(adminStatusLabels, variant) ? variant : "neutral";
  return <span className={`${styles.badge} ${styles[tone]} ${className}`}>
    {dot && <span className={styles.badgeDot} aria-hidden="true"/>}
    <span>{label || adminStatusLabels[tone][ur ? 1 : 0]}</span>
  </span>;
}

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive" | "icon";

export function AdminButton({ variant = "primary", loading = false, disabled, className = "", children, ...props }:
  ComponentProps<"button"> & { variant?: ButtonVariant; loading?: boolean }) {
  return <button type="button" {...props} disabled={disabled || loading} aria-busy={loading || undefined}
    className={`${styles.button} ${styles[variant]} ${className}`}>{children}</button>;
}

interface ContainerProps {
  children: ReactNode;
  className?: string;
}

export function AdminCard({ children, className = "" }: ContainerProps) {
  return <div className={`${styles.card} ${className}`}>{children}</div>;
}

export function AdminPageContainer({ children, className = "" }: ContainerProps) {
  return <div className={`${styles.page} ${className}`}>{children}</div>;
}

export function AdminDetailSection({ title, children, className = "" }: ContainerProps & { title: string }) {
  return <section className={`${styles.detailSection} ${className}`}><h2>{title}</h2>{children}</section>;
}

export interface AdminPageHeaderProps {
  title: string;
  description?: string;
  badge?: ReactNode;
  actions?: ReactNode;
}

export function AdminPageHeader({ title, description, badge, actions }: AdminPageHeaderProps) {
  return <header className={styles.pageHeader}>
    <div>
      <div className={styles.titleRow}><h1>{title}</h1>{badge}</div>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className={styles.pageActions}>{actions}</div>}
  </header>;
}

export interface AdminEmptyStateProps {
  kind?: keyof typeof adminStates;
  icon?: AdminIconName;
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  ur?: boolean;
  heading?: "h1" | "h2" | "h3";
}

export function AdminEmptyState({ kind = "noRecords", icon, title, description, action, className = "", ur = false,
  heading: Heading = "h3" }: AdminEmptyStateProps) {
  const [en, urLabel, stateIcon, tone] = adminStates[kind];
  return <section className={`${styles.state} ${styles[tone]} ${className}`} data-kind={kind}>
    <span className={styles.stateIcon}><AdminIcon name={icon ?? stateIcon}/></span>
    <Heading>{title ?? (ur ? urLabel : en)}</Heading>
    <p>{description ?? adminMessages[ur ? "ur" : "en"][kind]}</p>
    {action && <div className={styles.pageActions}>{action}</div>}
  </section>;
}

export function AdminLoading({ ur }: { ur: boolean }) {
  return <div className={styles.loading} role="status">
    <p>{adminMessages[ur ? "ur" : "en"].loading}</p>
    <div aria-hidden="true" className={styles.loadingTitle}/>
    <div aria-hidden="true" className={styles.loadingPanel}/>
  </div>;
}
