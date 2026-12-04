"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

const DURATION = 620;
const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

function isPlainPrimaryClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function NavigationTransition({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const busy = useRef(false);
  const currentPath = useRef(pathname);
  const overlay = useRef<HTMLDivElement | null>(null);
  const cleanupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    currentPath.current = pathname;
    if (!busy.current || !overlay.current) return;

    overlay.current.style.opacity = "0";
    cleanupTimer.current = setTimeout(() => {
      overlay.current?.remove();
      overlay.current = null;
      busy.current = false;
    }, 180);
    return () => {
      if (cleanupTimer.current) clearTimeout(cleanupTimer.current);
    };
  }, [pathname]);

  const handleClick = useCallback((event: MouseEvent) => {
    if (!isPlainPrimaryClick(event) || busy.current) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest("a[href]");
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if (anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;

    const destination = new URL(anchor.href, window.location.href);
    if (destination.origin !== window.location.origin || destination.pathname === currentPath.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !anchor.animate) {
      return;
    }

    const rect = anchor.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // Preserve native and Next.js link behavior for clicks opened in another tab,
    // but route ordinary same-tab clicks through the shared transition layer.
    event.preventDefault();
    busy.current = true;

    const style = getComputedStyle(anchor);
    const background = style.backgroundColor === "rgba(0, 0, 0, 0)" || style.backgroundColor === "transparent"
      ? "var(--teal, #864431)"
      : style.backgroundColor;
    const layer = document.createElement("div");
    layer.className = "navigation-transition-layer";
    layer.setAttribute("aria-hidden", "true");
    layer.style.left = `${rect.left}px`;
    layer.style.top = `${rect.top}px`;
    layer.style.width = `${rect.width}px`;
    layer.style.height = `${rect.height}px`;
    layer.style.borderRadius = style.borderRadius;
    layer.style.backgroundColor = background;
    document.body.appendChild(layer);
    overlay.current = layer;

    const scaleX = window.innerWidth / rect.width;
    const scaleY = window.innerHeight / rect.height;
    layer.animate(
      [
        { transform: "translate3d(0, 0, 0) scale(1, 1)", borderRadius: style.borderRadius },
        {
          transform: `translate3d(${-rect.left}px, ${-rect.top}px, 0) scale(${scaleX}, ${scaleY})`,
          borderRadius: "0px",
        },
      ],
      { duration: DURATION, easing: EASING, fill: "forwards" },
    );

    window.setTimeout(() => {
      router.push(`${destination.pathname}${destination.search}${destination.hash}`);
    }, DURATION - 30);

    // Also release the guard if a route fails to commit or redirects without a
    // pathname update, so the page cannot remain covered indefinitely.
    window.setTimeout(() => {
      if (overlay.current !== layer) return;
      layer.style.opacity = "0";
      cleanupTimer.current = setTimeout(() => {
        layer.remove();
        overlay.current = null;
        busy.current = false;
      }, 180);
    }, 5000);
  }, [router]);

  useEffect(() => {
    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, [handleClick]);

  return children;
}
