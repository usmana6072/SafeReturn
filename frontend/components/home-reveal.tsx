"use client";

import { useEffect } from "react";
import { createRevealObserver } from "../lib/home-reveal";

/**
 * Repeatable viewport reveals for decorative homepage content (Category B: headings, editorial
 * text, purpose cards, lifestyle tiles, workflow heading, privacy rows, demo wrapper, FAQ rows,
 * closing copy). They replay on every re-entry, from either direction (lib/home-reveal.ts).
 * Hidden states exist only in CSS for scripting-enabled, motion-allowed visitors.
 * Category A (hero entrance) plays once per page load; Category C (workflow progress, product
 * perspective, privacy diagram, closing stickers, chapter departures) is scroll-scrubbed.
 * The product list is not handled here: it streams in through Suspense and reveals itself from
 * inside its own client component, after it has hydrated (marking server HTML before React
 * hydrates it would cause a hydration mismatch).
 */
const SELECTOR = [
  ".home-reveal", ".home-reveal-side", ".home-purpose", ".home-carry-card", ".home-how-head",
  ".home-privacy-features li", ".home-faq-list details", ".home-closing-inner",
].join(", ");

export function HomeReveal() {
  useEffect(() => {
    const main = document.getElementById("main");
    const io = main ? createRevealObserver() : undefined;
    if (!io || !main) return;
    main.querySelectorAll(SELECTOR).forEach(element => io.observe(element));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    // On hybrid devices the primary input can be touch even while a mouse is in use.
    const selector = ".home-purpose, .home-carry-card";
    let active: HTMLElement | null = null;
    const clear = () => {
      active?.removeAttribute("data-card-hover");
      active = null;
    };
    const enter = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
      const next = event.pointerType === "mouse" || (event.pointerType === "pen" && event.buttons === 0) ? target : null;
      if (next === active) return;
      clear();
      active = next;
      active?.setAttribute("data-card-hover", "");
    };
    const leave = (event: PointerEvent) => {
      if (event.relatedTarget instanceof Node && active?.contains(event.relatedTarget)) return;
      clear();
    };

    main.addEventListener("pointerover", enter);
    main.addEventListener("pointerout", leave);
    main.addEventListener("pointercancel", clear);
    window.addEventListener("blur", clear);
    return () => {
      main.removeEventListener("pointerover", enter);
      main.removeEventListener("pointerout", leave);
      main.removeEventListener("pointercancel", clear);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, []);
  return null;
}
