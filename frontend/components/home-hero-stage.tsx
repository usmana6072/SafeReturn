"use client";

import { useEffect, useRef } from "react";
import { HomeIcon } from "./home-visual";
import { prefersReducedMotion, subscribeHomeScroll } from "../lib/home-scroll";

const LOST_SRC = "/images/homepage/products/lost-qr.webp";
const ICE_SRC = "/images/homepage/products/ICE-QR.webp";

// Deterministic (no Math.random) so server and client markup match.
const PARTICLES = Array.from({ length: 22 }, (_, i) => ({
  x: (i * 37 + 11) % 100,
  y: (i * 53 + 7) % 100,
  s: 2 + ((i * 7) % 5),
  d: 5 + ((i * 3) % 7),
  l: -((i * 1.3) % 9),
  z: (i % 4) + 1,
}));

/**
 * Hero scene: the two original sticker templates as independent, depth-separated layers over an
 * ambient CSS/SVG environment (aurora light, perspective floor, light trails, particles).
 * JS only writes three CSS variables on the scene element — --px/--py (pointer, -1…1) and --sp
 * (hero scroll-out progress, 0…1) — so React never re-renders and all motion is transform/opacity.
 */
export function HomeHeroStage({ alt, lost, ice, caption }: { alt: string; lost: string; ice: string; caption: string }) {
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = scene.current;
    const area = element?.closest<HTMLElement>(".home-hero");
    if (!element || !area || prefersReducedMotion()) return;

    let last = -1;
    const unscroll = subscribeHomeScroll(() => {
      const box = area.getBoundingClientRect();
      const progress = Math.max(0, Math.min(1, -box.top / (box.height * 0.85)));
      if (progress === last) return;
      last = progress;
      return () => element.style.setProperty("--sp", progress.toFixed(3));
    });

    let cleanup = () => {};
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      let frame = 0, x = 0, y = 0;
      const apply = () => {
        frame = 0;
        element.style.setProperty("--px", x.toFixed(3));
        element.style.setProperty("--py", y.toFixed(3));
      };
      const queue = () => { if (!frame) frame = requestAnimationFrame(apply); };
      const move = (event: PointerEvent) => {
        const box = element.getBoundingClientRect();
        x = Math.max(-1, Math.min(1, (event.clientX - (box.left + box.width / 2)) / box.width));
        y = Math.max(-1, Math.min(1, (event.clientY - (box.top + box.height / 2)) / box.height));
        queue();
      };
      const leave = () => { x = 0; y = 0; queue(); };
      area.addEventListener("pointermove", move, { passive: true });
      area.addEventListener("pointerleave", leave);
      cleanup = () => {
        area.removeEventListener("pointermove", move);
        area.removeEventListener("pointerleave", leave);
        if (frame) cancelAnimationFrame(frame);
      };
    }
    return () => { unscroll(); cleanup(); };
  }, []);

  return (
    <div className="home-scene" ref={scene} role="group" aria-label={alt}>
      <div className="scene-bg" aria-hidden="true">
        <i className="scene-aurora a1" />
        <i className="scene-aurora a2" />
        <i className="scene-aurora a3" />
        <i className="scene-floor" />
        <svg className="scene-trails" viewBox="0 0 400 480" preserveAspectRatio="none">
          <defs>
            <linearGradient id="trail-warm" x1="0" x2="1">
              <stop offset="0" stopColor="#ffb98a" stopOpacity="0" />
              <stop offset=".6" stopColor="#ffd9b8" stopOpacity=".95" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="trail-cool" x1="0" x2="1">
              <stop offset="0" stopColor="#4fd1c5" stopOpacity="0" />
              <stop offset=".6" stopColor="#9ff3e8" stopOpacity=".9" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className="t1" pathLength="1" d="M-20 410 C 90 330, 150 420, 250 250 S 360 120, 430 60" stroke="url(#trail-warm)" />
          <path className="t2" pathLength="1" d="M-20 150 C 100 210, 170 90, 270 200 S 350 330, 430 400" stroke="url(#trail-cool)" />
          <path className="t3" pathLength="1" d="M60 500 C 120 380, 240 380, 300 260 S 380 60, 410 -20" stroke="url(#trail-warm)" />
        </svg>
        {PARTICLES.map((p, i) => (
          <b
            key={i}
            className={`scene-dot z${p.z}`}
            style={{ left: `${p.x}%`, top: `${p.y}%`, width: p.s, height: p.s, animationDuration: `${p.d}s`, animationDelay: `${p.l}s` }}
          />
        ))}
        <i className="scene-vignette" />
      </div>

      <div className="scene-rig">
        <svg className="scene-rings" viewBox="0 0 400 400" aria-hidden="true">
          <circle className="r1" cx="200" cy="200" r="178" />
          <circle className="r2" cx="200" cy="200" r="132" />
          <circle className="r3" cx="200" cy="200" r="86" />
        </svg>

        <div className="scene-item is-lost">
          <div className="scene-float">
            <div className="scene-card">
              <img src={LOST_SRC} alt={lost} width="848" height="1264" fetchPriority="high" decoding="async" />
              <span className="scene-sheen" aria-hidden="true" />
              <span className="scene-scan" aria-hidden="true"><b /></span>
            </div>
            <span className="scene-shadow" aria-hidden="true" />
          </div>
        </div>

        <div className="scene-item is-ice">
          <div className="scene-float">
            <div className="scene-card">
              <img src={ICE_SRC} alt={ice} width="847" height="1264" fetchPriority="high" decoding="async" />
              <span className="scene-sheen" aria-hidden="true" />
              <span className="scene-pulse" aria-hidden="true" />
            </div>
            <span className="scene-shadow" aria-hidden="true" />
          </div>
        </div>

        <div className="scene-chip" aria-hidden="true">
          <span className="home-stage-pill home-stage-lost"><HomeIcon name="tag" />{lost}</span>
          <span className="home-stage-pill home-stage-ice"><HomeIcon name="medical" />{ice}</span>
        </div>
      </div>
      <p className="scene-caption">{caption}</p>
    </div>
  );
}
