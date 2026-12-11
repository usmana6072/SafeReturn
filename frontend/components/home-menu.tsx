"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { HomeIcon } from "./home-visual";
import { subscribeHomeScroll } from "../lib/home-scroll";

/**
 * Mobile menu + header state. Besides the menu it keeps two header attributes in sync:
 * - data-scrolled: glass background once the page has scrolled;
 * - data-theme: "dark" while a section marked data-header-theme="dark" lies under the header's
 *   midline, so the bar matches the surface behind it (a single line test, so no flicker).
 */
export function HomeMenu({ label, children }: { label: string; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const header = menu.current?.closest("header");
    const root = header?.closest<HTMLElement>(".home-page");
    if (!header || !root) return;

    const observer = new ResizeObserver(() => root.style.setProperty("--home-header-height", header.getBoundingClientRect().height + "px"));
    observer.observe(header);

    let darkSections: HTMLElement[] = [];
    const collect = () => { darkSections = Array.from(root.querySelectorAll<HTMLElement>("[data-header-theme=dark]")); };
    collect();
    const scene = () => {
      const scrolled = window.scrollY > 8 ? "true" : "false";
      const line = header.getBoundingClientRect().height / 2;
      const dark = darkSections.some(section => {
        const box = section.getBoundingClientRect();
        return box.top <= line && box.bottom > line;
      });
      const theme = dark ? "dark" : "light";
      if (header.dataset.scrolled === scrolled && header.dataset.theme === theme) return;
      return () => { header.dataset.scrolled = scrolled; header.dataset.theme = theme; };
    };
    const unsubscribe = subscribeHomeScroll(scene);
    // Streamed sections (Suspense) can arrive after mount.
    const mutations = new MutationObserver(collect);
    mutations.observe(root, { childList: true, subtree: true });

    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }
    }
    function outside(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      unsubscribe();
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
    };
  }, []);
  return (
    <details className="mobile-menu" ref={menu} onClick={event => { if ((event.target as Element).closest("a") && menu.current) menu.current.open = false; }}>
      <summary aria-label={label}><HomeIcon name="menu" /></summary>
      <nav aria-label={label}>{children}</nav>
    </details>
  );
}
