"use client";

import React, { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { StaffSecurityState } from "../lib/auth/staff-contract";
import { adminNavigation, adminNavigationSearch, adminRouteItem } from "../lib/admin-navigation";
import { adminMessages } from "../lib/admin-messages";
import { AdminLanguageProvider } from "./admin-language";
import { trapAdminDialogTab } from "./admin-dialog-focus";
import { AdminSidebar } from "./admin-sidebar";
import { AdminHeader } from "./admin-header";
import { AdminToastProvider } from "./admin-toast";
import styles from "./admin-workspace.module.css";

const preferenceKey = "safereturn_admin_sidebar_collapsed";
const mobileQuery = "(max-width: 899px)";
const tabletQuery = "(max-width: 1100px)";

interface AdminRoleContextType {
  effectiveRole: string;
  authenticatedRoles: string[];
}

export const AdminRoleContext = createContext<AdminRoleContextType | null>(null);

export function useAdminRole(): AdminRoleContextType {
  return useContext(AdminRoleContext) ?? { effectiveRole: "Staff", authenticatedRoles: [] };
}

export function AdminRoleProvider({ security, children }: { security: StaffSecurityState; children: ReactNode }) {
  const assignedRoles = security.assignedRoles ?? security.roles;
  const effectiveRole = assignedRoles.includes("owner") ? "Owner" : assignedRoles.join(", ");
  return <AdminRoleContext.Provider value={{ effectiveRole, authenticatedRoles: security.roles }}>
    {children}
  </AdminRoleContext.Provider>;
}

interface AdminShellProps {
  security: StaffSecurityState;
  ur: boolean;
  children: ReactNode;
}

export function AdminShell({ security, ur, children }: AdminShellProps) {
  const path = usePathname();
  const t = adminMessages[ur ? "ur" : "en"];
  const [preference, setPreference] = useState<boolean | null>(null);
  const [tablet, setTablet] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(path);
  const drawerNavigation = useRef(false);
  const collapsed = preference ?? tablet;

  const items = adminNavigation(security);
  const active = adminRouteItem(path);
  const assignedRoles = security.assignedRoles ?? security.roles;

  useEffect(() => {
    const tabletMedia = matchMedia(tabletQuery);
    const mobileMedia = matchMedia(mobileQuery);
    const updateTablet = () => setTablet(tabletMedia.matches);
    const closeOnDesktop = () => {
      if (!mobileMedia.matches) dialog.current?.close();
    };
    try {
      const stored = localStorage.getItem(preferenceKey);
      if (stored === "true" || stored === "false") setPreference(stored === "true");
    } catch { /* The sidebar still works when browser storage is unavailable. */ }
    updateTablet();
    tabletMedia.addEventListener("change", updateTablet);
    mobileMedia.addEventListener("change", closeOnDesktop);
    return () => {
      tabletMedia.removeEventListener("change", updateTablet);
      mobileMedia.removeEventListener("change", closeOnDesktop);
    };
  }, []);

  useEffect(() => {
    if (previousPath.current === path) return;
    previousPath.current = path;
    if (dialog.current?.open) {
      drawerNavigation.current = true;
      dialog.current.close();
    }
    main.current?.scrollTo({ top: 0, behavior: "instant" });
    main.current?.focus({ preventScroll: true });
  }, [path]);

  function toggleSidebar() {
    const next = !collapsed;
    setPreference(next);
    try { localStorage.setItem(preferenceKey, String(next)); } catch { /* Preference remains in memory. */ }
  }

  function openMenu() {
    dialog.current?.showModal();
    setMenuOpen(true);
  }

  return (
    <AdminRoleProvider security={security}>
      <AdminLanguageProvider ur={ur}>
        <div className={`${styles.theme} ${styles.frame}`} lang={ur ? "ur" : "en"} dir={ur ? "rtl" : "ltr"}>
          <AdminToastProvider ur={ur}>
            <a className={styles.skipLink} href="#staff-content">{t.skip}</a>
            <div id="admin-desktop-navigation" className={styles.desktopSidebar} data-compact={preference === null ? "auto" : collapsed}>
              <AdminSidebar collapsed={collapsed} activePath={active?.path} currentPath={path} ur={ur} items={items}/>
            </div>
            <div className={styles.workspace}>
              <AdminHeader active={active} path={path} ur={ur} assignedRoles={assignedRoles} searchItems={adminNavigationSearch(security)}
                canLinkToParent={items.some(item => item.path === active?.path)}
                collapsed={collapsed} onToggleSidebar={toggleSidebar}
                menuOpen={menuOpen} onOpenMenu={openMenu} menuButton={menuButton}/>
              <main ref={main} id="staff-content" tabIndex={-1} className={styles.content}>{children}</main>
            </div>
            <dialog ref={dialog} id="admin-mobile-navigation" className={styles.drawer} aria-label={t.menu}
              onKeyDown={trapAdminDialogTab}
              onClose={() => {
                setMenuOpen(false);
                if (drawerNavigation.current) drawerNavigation.current = false;
                else if (matchMedia(mobileQuery).matches) menuButton.current?.focus();
                else document.getElementById("admin-toggle-sidebar")?.focus();
              }}
              onClick={event => {
                if (event.target === event.currentTarget) dialog.current?.close();
              }}>
              <AdminSidebar activePath={active?.path} currentPath={path} ur={ur} items={items}
                onNavigate={destination => {
                  drawerNavigation.current = destination !== path;
                  dialog.current?.close();
                }} onClose={() => dialog.current?.close()}/>
            </dialog>
          </AdminToastProvider>
        </div>
      </AdminLanguageProvider>
    </AdminRoleProvider>
  );
}
