"use client";

import { useEffect } from "react";

const TARGET_SELECTOR = "[data-motion]";

export function ScrollMotionRoot() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;

    const motionPage = document.querySelector<HTMLElement>(".home-page");
    const motionStyles = motionPage ? window.getComputedStyle(motionPage) : null;
    const threshold = Number.parseFloat(motionStyles?.getPropertyValue("--motion-threshold") ?? "") || 0.12;
    const defaultStagger = Number.parseFloat(motionStyles?.getPropertyValue("--motion-stagger") ?? "") || 90;
    const observed = new WeakSet<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        if (entry.isIntersecting) {
          element.dataset.motionVisible = "true";
          if (element.dataset.motionOnce !== "false") observer.unobserve(element);
        } else if (element.dataset.motionOnce === "false") {
          delete element.dataset.motionVisible;
        }
      }
    }, { threshold });

    function prepare(element: Element) {
      if (observed.has(element)) return;
      observed.add(element);

      const target = element as HTMLElement;
      const group = target.closest<HTMLElement>("[data-motion-stagger]");
      const groupItems = group ? Array.from(group.children).filter(child => child.hasAttribute("data-motion-item")) : [];
      const item = target.closest("[data-motion-item]");
      const index = item ? groupItems.indexOf(item) : -1;
      const groupStagger = Number(group?.dataset.motionStagger);
      const stagger = group && Number.isFinite(groupStagger) ? groupStagger : defaultStagger;
      const delay = Math.max(0, Number(target.dataset.motionDelay) || 0) + (index < 0 ? 0 : Math.min(index * stagger, 360));
      const duration = Number(target.dataset.motionDuration);
      target.style.setProperty("--motion-delay", `${delay}ms`);
      if (duration > 0) target.style.setProperty("--motion-duration", `${duration}ms`);
      target.dataset.motionReady = "true";
      observer.observe(target);
    }

    function scan(node: ParentNode) {
      if (node instanceof Element && node.matches(TARGET_SELECTOR)) prepare(node);
      node.querySelectorAll(TARGET_SELECTOR).forEach(prepare);
    }

    // Tag elements only after React has hydrated them (P2-15): doing it earlier changes
    // server-rendered attributes of streamed Suspense content and triggers a hydration warning.
    let timer: number | undefined;
    const pending = new Set<Element>();
    function flush() {
      timer = undefined;
      pending.forEach(node => { if (node.isConnected) scan(node); });
      pending.clear();
    }
    function schedule(node: Element) {
      pending.add(node);
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(flush, 300);
    }
    if (document.readyState === "complete") schedule(document.documentElement);
    else window.addEventListener("load", () => schedule(document.documentElement), { once: true });
    const mutations = new MutationObserver(records => {
      for (const record of records) record.addedNodes.forEach(node => {
        if (node instanceof Element) schedule(node);
      });
    });
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      mutations.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  return null;
}
