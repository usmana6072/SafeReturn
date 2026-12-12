"use client";

import React, { type RefObject } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AdminIcon } from "./admin-icons";
import { AdminButton } from "./admin-ui";
import { AdminSearch } from "./admin-search";
import { adminLanguage } from "../app/admin/actions";
import { logout } from "../app/auth/actions";
import { adminDetailLabel, type AdminNavigationItem } from "../lib/admin-navigation";
import { adminMessages, adminRoleLabel } from "../lib/admin-messages";
import styles from "./admin-workspace.module.css";

interface AdminHeaderProps {
  active?: AdminNavigationItem;
  path: string;
  ur: boolean;
  assignedRoles: string[];
  searchItems: AdminNavigationItem[];
  canLinkToParent: boolean;
  collapsed: boolean;
  onToggleSidebar: () => void;
  menuOpen: boolean;
  onOpenMenu: () => void;
  menuButton: RefObject<HTMLButtonElement | null>;
}

export function AdminHeader({ active, path, ur, assignedRoles, searchItems, canLinkToParent, collapsed,
  onToggleSidebar, menuOpen, onOpenMenu, menuButton }: AdminHeaderProps) {
  const t = adminMessages[ur ? "ur" : "en"];
  const searchParams = useSearchParams();
  const edit = searchParams.get("edit") === "true";
  const query = searchParams.toString();
  const section = active?.section ?? "workspace";
  const label = active?.label[ur ? 1 : 0] ?? t.admin;
  const nested = active && active.path !== path;
  const current = nested ? adminDetailLabel(active.path, path, edit, ur) : label;
  const roles = assignedRoles.map(role => adminRoleLabel(role, ur)).join(ur ? "، " : ", ") || t.staff;
  const toggleLabel = collapsed ? t.expand : t.collapse;

  return (
    <header className={styles.header}>
      <div className={styles.headerStart}>
        <button type="button" id="admin-toggle-sidebar" className={`${styles.iconButton} ${styles.desktopToggle}`}
          onClick={onToggleSidebar} aria-controls="admin-desktop-navigation" aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel}>
          <AdminIcon name="panel-left" size={18}/>
        </button>
        <button type="button" ref={menuButton} className={`${styles.iconButton} ${styles.mobileToggle}`}
          onClick={onOpenMenu} aria-haspopup="dialog" aria-controls="admin-mobile-navigation" aria-expanded={menuOpen} aria-label={t.menu}>
          <AdminIcon name="menu" size={19}/>
        </button>
        <nav className={styles.breadcrumb} aria-label={t.breadcrumb}>
          <ol>
            <li className={styles.crumbAncestor}>{t[section]}<AdminIcon name="chevron-right" size={14}/></li>
            {nested && <li className={styles.crumbAncestor}>
              {canLinkToParent ? <Link href={active.path} prefetch={false}>{label}</Link> : <span>{label}</span>}
              <AdminIcon name="chevron-right" size={14}/>
            </li>}
            <li aria-current="page">{current}</li>
          </ol>
        </nav>
      </div>
      <div className={styles.headerActions}>
        <AdminSearch ur={ur} items={searchItems}/>
        <form action={adminLanguage}>
          <input type="hidden" name="language" value={ur ? "en" : "ur"}/>
          <input type="hidden" name="returnTo" value={query ? `${path}?${query}` : path}/>
          <AdminButton type="submit" variant="outline" lang={ur ? "en" : "ur"} dir={ur ? "ltr" : "rtl"}>
            {ur ? "English" : "اردو"}
          </AdminButton>
        </form>
        <Link href="/admin/security" prefetch={false} className={styles.account}
          title={`${t.roles} · ${roles}`} aria-label={`${t.account} · ${roles}`}>
          <span className={styles.accountIcon}><AdminIcon name="shield-check" size={17}/></span>
          <span className={styles.accountRole}>{roles}</span>
        </Link>
        <form action={logout}>
          <AdminButton type="submit" variant="ghost" aria-label={t.logout} title={t.logout}>
            <AdminIcon name="log-out" className={styles.directedIcon}/>
            <span className={styles.logoutLabel}>{t.logout}</span>
          </AdminButton>
        </form>
      </div>
    </header>
  );
}
