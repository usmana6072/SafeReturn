"use client";

import React, { useState, type MouseEvent, type FocusEvent } from "react";
import Link from "next/link";
import { AdminIcon } from "./admin-icons";
import { ADMIN_SECTIONS, type AdminNavigationItem } from "../lib/admin-navigation";
import { adminMessages } from "../lib/admin-messages";
import styles from "./admin-workspace.module.css";

interface AdminSidebarProps {
  collapsed?: boolean;
  activePath?: string;
  currentPath: string;
  ur: boolean;
  items: AdminNavigationItem[];
  onNavigate?: (path: string) => void;
  onClose?: () => void;
}

export function AdminSidebar({ collapsed, activePath, currentPath, ur, items, onNavigate, onClose }: AdminSidebarProps) {
  const t = adminMessages[ur ? "ur" : "en"];
  const [tooltip, setTooltip] = useState<{ label: string; top: number } | null>(null);

  function showTooltip(event: MouseEvent<HTMLAnchorElement> | FocusEvent<HTMLAnchorElement>, label: string) {
    if (!collapsed) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTooltip({ label, top: rect.top + rect.height / 2 });
  }

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brandBar}>
        <Link href="/admin" prefetch={false} className={styles.brand} aria-label={`SafeReturn · ${t.admin}`} onNavigate={() => onNavigate?.("/admin")}>
          <img src="/icon-192.png" alt="" width={34} height={34} className={styles.brandLogo}/>
          <span className={styles.brandText}><strong lang="en" dir="ltr">SafeReturn</strong><small>{t.admin}</small></span>
        </Link>
        {onClose && <button type="button" autoFocus onClick={onClose} className={styles.drawerClose} aria-label={t.closeMenu}>
          <AdminIcon name="x"/>
        </button>}
      </div>
      <nav aria-label={t.navigation} className={styles.navigation} onScroll={() => setTooltip(null)}>
        {ADMIN_SECTIONS.map(section => {
          const group = items.filter(item => item.section === section);
          if (!group.length) return null;
          return (
            <div key={section} className={styles.navGroup} role="group" aria-label={t[section]}>
              <p className={styles.navHeading} aria-hidden="true">{t[section]}</p>
              <ul>
                {group.map(item => {
                  const label = item.label[ur ? 1 : 0];
                  return <li key={item.path}>
                    <Link href={item.path} prefetch={false} className={styles.navItem}
                      aria-current={item.path === activePath ? (item.path === currentPath ? "page" : "location") : undefined}
                      aria-label={label} onNavigate={() => onNavigate?.(item.path)}
                      onFocus={event => showTooltip(event, label)} onBlur={() => setTooltip(null)}
                      onMouseEnter={event => showTooltip(event, label)} onMouseLeave={() => setTooltip(null)}
                      onKeyDown={event => { if (event.key === "Escape") setTooltip(null); }}>
                      <AdminIcon name={item.icon} className={styles.navIcon}/>
                      <span className={styles.navLabel}>{label}</span>
                    </Link>
                  </li>;
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      {collapsed && tooltip && <span aria-hidden="true" className={styles.tooltip} style={{ top: tooltip.top }}>{tooltip.label}</span>}
    </aside>
  );
}
