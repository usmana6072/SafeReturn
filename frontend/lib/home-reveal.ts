// Repeatable viewport reveals for decorative homepage content.
//
// History: Phase 2 unobserved each element after its first entrance (nothing replayed without a
// reload). Phase 4 made reveals repeatable. Stabilization (P4.S01): whole blocks (cards, panels,
// tiles) stayed hidden until 6% inside the viewport and then took up to ~0.9s (stagger + delays +
// transition) to appear, so during fast scrolling the viewport filled with still-hidden blocks and
// could look almost empty; since reveals replay, it happened on every pass.
//
// Now:
// - ENTER at the viewport edge (no inner margin), with short transitions and a small stagger.
// - FAST scrolling, jumps (scrollbar drag, anchors, Home/End) and restored scroll positions reveal
//   instantly (transitions off for two frames), so a visitor never waits on a decorative fade; during
//   fast scrolling elements are revealed already in the 15% band before they reach the viewport.
// - LEAVE: an element is reset only when it is completely outside the viewport + 15% on each side,
//   i.e. off-screen; the band between ENTER and LEAVE is the hysteresis that prevents flicker.
//   On reset, data-from=above|below lets CSS reveal it from the side it re-enters.
// - One shared controller for the whole page (two IntersectionObservers, one focusin listener, one
//   read-only subscription to the shared rAF scroll scheduler), reference-counted by its users.
// Only attributes/CSS variables change: no React state, no keys, no remounts, so functional state
// (open FAQ rows, demo mode, inputs) is never touched. Reduced motion: nothing is ever hidden.
import { subscribeHomeScroll } from "./home-scroll";

export type RevealObserver = { observe: (element: Element) => void; disconnect: () => void };

const FAST_VIEWPORTS_PER_SECOND = 3;

type Shared = {
  enter: IntersectionObserver;
  leave: IntersectionObserver;
  owners: Map<Element, number>;
  users: number;
  teardown: () => void;
};
let shared: Shared | null = null;

function instantReveal(element: HTMLElement) {
  element.dataset.instant = "true";
  element.style.setProperty("--rd", "0ms");
  element.dataset.in = "true";
  requestAnimationFrame(() => requestAnimationFrame(() => { delete element.dataset.instant; }));
}

function createShared(): Shared {
  const created = performance.now();
  let lastY = window.scrollY, lastT = performance.now(), speed = 0, movedAt = 0;
  const unsubscribe = subscribeHomeScroll(() => {
    const now = performance.now(), y = window.scrollY;
    const dt = Math.max(now - lastT, 1);
    // viewports per second, lightly smoothed and capped (a jump counts as fast, then decays normally)
    const instant = Math.min(Math.abs(y - lastY) / window.innerHeight / (dt / 1000), 50);
    speed = Math.abs(y - lastY) > window.innerHeight * .9 ? 50 : speed * .4 + instant * .6;
    lastY = y; lastT = now; movedAt = now;
  });
  // Fast if recently moving quickly, or if the page has jumped since the last scroll frame was read
  // (observer callbacks can run before the scroll scene sees a scrollbar drag or anchor jump).
  const fast = () => (performance.now() - movedAt < 180 && speed > FAST_VIEWPORTS_PER_SECOND)
    || Math.abs(window.scrollY - lastY) > window.innerHeight * .5;
  const restoring = () => performance.now() - created < 250 && window.scrollY > 0;

  const enter = new IntersectionObserver(entries => {
    const visible = entries.filter(item => item.isIntersecting && (item.target as HTMLElement).dataset.in !== "true")
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
    const immediate = fast() || restoring();
    visible.forEach((entry, order) => {
      const element = entry.target as HTMLElement;
      if (immediate) { instantReveal(element); return; }
      element.style.setProperty("--rd", `${Math.min(order, 2) * 60}ms`);
      element.dataset.in = "true";
    });
  });

  const leave = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      // Fast scrolling: reveal while the element is still in the off-screen band, so it is already
      // visible when it arrives (an observer callback always lands at least a frame late).
      if (entry.isIntersecting) { if (element.dataset.in !== "true" && fast()) instantReveal(element); continue; }
      if (element.dataset.in !== "true") continue;
      element.dataset.from = entry.boundingClientRect.top < 0 ? "above" : "below";
      element.style.setProperty("--rd", "0ms");
      delete element.dataset.in;
    }
  }, { rootMargin: "15% 0px 15% 0px" });

  const owners = new Map<Element, number>();
  // Keyboard focus never waits on a decorative fade.
  const focus = (event: FocusEvent) => {
    for (const element of owners.keys()) {
      if (element.contains(event.target as Node) && (element as HTMLElement).dataset.in !== "true") instantReveal(element as HTMLElement);
    }
  };
  document.addEventListener("focusin", focus);

  return {
    enter, leave, owners, users: 0,
    teardown() { enter.disconnect(); leave.disconnect(); unsubscribe(); document.removeEventListener("focusin", focus); owners.clear(); },
  };
}

export function createRevealObserver(): RevealObserver | undefined {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
  shared ??= createShared();
  const state = shared;
  state.users++;
  const mine = new Set<Element>();
  return {
    observe(element) {
      if (mine.has(element)) return;
      mine.add(element);
      state.owners.set(element, (state.owners.get(element) ?? 0) + 1);
      // Elements that start above the viewport (reload mid-page, anchor links) first appear from above.
      if (element.getBoundingClientRect().bottom < 0) (element as HTMLElement).dataset.from = "above";
      state.enter.observe(element);
      state.leave.observe(element);
    },
    disconnect() {
      for (const element of mine) {
        const count = (state.owners.get(element) ?? 1) - 1;
        if (count > 0) { state.owners.set(element, count); continue; }
        state.owners.delete(element);
        state.enter.unobserve(element);
        state.leave.unobserve(element);
      }
      mine.clear();
      if (--state.users === 0) { state.teardown(); if (shared === state) shared = null; }
    },
  };
}
