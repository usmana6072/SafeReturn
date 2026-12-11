"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { HomeIcon } from "./home-visual";
import { prefersReducedMotion, requestHomeFrame, subscribeHomeScroll } from "../lib/home-scroll";

const icons = ["tag", "cart", "package", "edit", "phone"] as const;
const LOST = "/images/homepage/products/lost-qr.webp";
const ICE = "/images/homepage/products/ICE-QR.webp";

/** Sticker template as a layer (decorative; the step copy carries the meaning). */
function Sticker({ src, className }: { src: string; className?: string }) {
  return <img className={`hs-sticker ${className ?? ""}`} src={src} alt="" width="848" height="1264" loading="lazy" decoding="async" />;
}
function Toggle({ on = true, i = 0 }: { on?: boolean; i?: number }) {
  return <span className="hs-toggle" data-on={on} style={{ "--i": i } as React.CSSProperties}><i /></span>;
}

/**
 * One illustrated scene per workflow step (same order as the five steps). Pure CSS/SVG plus the two
 * original sticker templates; no interface text, no invented data. `on` starts its animation.
 */
function HowScene({ index, on }: { index: number; on: boolean }) {
  return (
    <div className="how-scene" data-scene={index} data-on={on} aria-hidden="true">
      <i className="hs-glow" />
      {index === 0 && (
        <>
          <Sticker src={LOST} className="hs-a" />
          <Sticker src={ICE} className="hs-b" />
          <svg className="hs-select" viewBox="0 0 100 150" preserveAspectRatio="none"><path pathLength="1" d="M4 24 V4 H24 M76 4 H96 V24 M96 126 V146 H76 M24 146 H4 V126" /></svg>
          <span className="hs-sizes"><i /><i /><i /></span>
        </>
      )}
      {index === 1 && (
        <>
          <div className="hs-sheet">
            <i className="hs-line w60" /><i className="hs-line w80" /><i className="hs-line w45" />
            <b className="hs-rule" />
            <i className="hs-line w35 strong" />
            <svg className="hs-check" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" pathLength="1" /><path d="M14 25 L21 32 L34 17" pathLength="1" /></svg>
          </div>
          <Sticker src={LOST} className="hs-drop" />
        </>
      )}
      {index === 2 && (
        <>
          <div className="hs-item"><i className="hs-item-notch" /></div>
          <Sticker src={LOST} className="hs-stick" />
          <span className="hs-ripple" />
          <span className="hs-activate"><i className="hs-line w35" /><Toggle /></span>
        </>
      )}
      {index === 3 && (
        <>
          <Sticker src={LOST} className="hs-mini" />
          <svg className="hs-link" viewBox="0 0 100 100" preserveAspectRatio="none"><path pathLength="1" d="M0 50 C 40 50, 30 50, 100 50" /></svg>
          <div className="hs-panel">
            <span className="hs-avatar" /><i className="hs-line w60" />
            <div className="hs-row"><i className="hs-line w45" /><Toggle i={0} /></div>
            <div className="hs-row"><i className="hs-line w60" /><Toggle on={false} i={1} /></div>
            <div className="hs-row"><i className="hs-line w35" /><Toggle i={2} /></div>
          </div>
        </>
      )}
      {index === 4 && (
        <>
          <Sticker src={LOST} className="hs-target" />
          <span className="hs-scan"><b /></span>
          <svg className="hs-brackets" viewBox="0 0 100 100" preserveAspectRatio="none"><path pathLength="1" d="M0 22 V0 H22 M78 0 H100 V22 M100 78 V100 H78 M22 100 H0 V78" /></svg>
          <span className="hs-phone"><i /></span>
          <svg className="hs-path" viewBox="0 0 100 100" preserveAspectRatio="none"><path pathLength="1" d="M0 80 C 40 80, 50 20, 100 20" /></svg>
          <span className="hs-bubble"><i className="hs-line w80" /><i className="hs-line w45" /></span>
          <span className="hs-ping" />
        </>
      )}
    </div>
  );
}

/**
 * Continuous timeline. A reading line sits at 55% of the viewport height:
 * - the rail fill = how far that line has travelled from the first marker to the last;
 * - steps whose marker the line has passed are "done", the latest one is "current",
 *   the rest are "upcoming". Scrolling up reverses both.
 * Server render (and no-JS / reduced motion) shows every step completed.
 */
export function HomeHowSteps({ steps, head }: { steps: Array<{ title: string; text: string }>; head: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const [reached, setReached] = useState(steps.length);

  useEffect(() => {
    const root = wrap.current, rail = fill.current;
    if (!root || !rail || prefersReducedMotion()) return;
    const markers = Array.from(root.querySelectorAll<HTMLElement>(".home-step-icon"));
    if (!markers.length) return;
    let visible = false;
    // Re-run the scene when the list becomes visible: after a jump or resize no further scroll event may follow.
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) requestHomeFrame(); }, { rootMargin: "50% 0px" });
    io.observe(root);
    // Rail geometry: first marker centre → last marker centre, re-measured when the list resizes.
    const railBox = rail.parentElement as HTMLElement;
    const measure = () => {
      const base = root.getBoundingClientRect().top;
      const centre = (marker: HTMLElement) => { const box = marker.getBoundingClientRect(); return box.top + box.height / 2 - base; };
      const start = centre(markers[0]), end = centre(markers[markers.length - 1]);
      railBox.style.setProperty("--rail-start", `${start}px`);
      railBox.style.setProperty("--rail-length", `${Math.max(end - start, 0)}px`);
    };
    const resize = new ResizeObserver(() => { measure(); requestHomeFrame(); });
    resize.observe(root);
    measure();

    const scene = () => {
      if (!visible) return;
      const line = window.innerHeight * 0.55;
      const centers = markers.map(marker => {
        const box = marker.getBoundingClientRect();
        return box.top + box.height / 2;
      });
      const first = centers[0], last = centers[centers.length - 1];
      const progress = Math.min(Math.max((line - first) / Math.max(last - first, 1), 0), 1);
      const count = centers.filter(center => center <= line).length;
      return () => {
        rail.style.transform = `scaleY(${progress.toFixed(4)})`;
        setReached(count);
      };
    };
    const unsubscribe = subscribeHomeScroll(scene);
    // First frame after mount: IO may not have reported yet.
    visible = true;
    return () => {
      io.disconnect();
      resize.disconnect();
      unsubscribe();
      rail.style.transform = "";
      railBox.style.removeProperty("--rail-start");
      railBox.style.removeProperty("--rail-length");
    };
  }, []);

  const state = (index: number) => index < reached - 1 ? "done" : index === reached - 1 ? "current" : "upcoming";

  const scene = Math.min(Math.max(reached - 1, 0), steps.length - 1);

  return (
    <>
      <div className="home-how-side">
        {head}
        <div className="home-how-stage" data-scene={scene} aria-hidden="true">
          {steps.map((step, index) => <HowScene key={step.title} index={index % 5} on={index === scene} />)}
          <span className="home-how-dots">{steps.map((step, index) => <i key={step.title} data-on={index <= scene} />)}</span>
        </div>
      </div>
      <div className="home-steps-wrap" ref={wrap} data-progress={reached}>
        <span className="home-steps-rail" aria-hidden="true"><span ref={fill} /></span>
        <ol className="home-steps">
          {steps.map(({ title, text }, index) => (
            <li className="home-step" key={title} data-state={state(index)}>
              <span className="home-step-icon" aria-hidden="true">
                <HomeIcon name={icons[index % icons.length]} />
              </span>
              <span className="home-step-num" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <div className="home-step-copy">
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
              <div className="home-step-art" aria-hidden="true">
                <HowScene index={index % 5} on={state(index) !== "upcoming"} />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
