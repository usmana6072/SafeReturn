"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { HomeIcon } from "./home-visual";

type CarryUseCase = {
  title: string;
  description: string;
  image: string;
  icon: "laptop" | "backpack" | "helmet" | "car";
};

export function HomeCarryCards({ items }: { items: readonly CarryUseCase[] }) {
  const grid = useRef<HTMLDivElement>(null);
  const [revealReady, setRevealReady] = useState(false);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const element = grid.current;
    if (!element || !("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    setRevealReady(true);
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setRevealed(true);
      observer.disconnect();
    }, { threshold: 0.12 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="home-carry-grid"
      ref={grid}
      data-reveal-ready={revealReady ? "true" : undefined}
      data-revealed={revealed ? "true" : undefined}
    >
      {items.map((useCase, index) => (
        <article
          className="home-carry-card"
          key={useCase.title}
          style={{ "--home-carry-order": index } as CSSProperties}
        >
          <div className="home-carry-art">
            <img src={useCase.image} alt={`${useCase.title} with a SafeReturn QR sticker`} loading="lazy" />
            <span className="home-carry-icon"><HomeIcon name={useCase.icon} /></span>
          </div>
          <div className="home-carry-card-copy">
            <h3>{useCase.title}</h3>
            <p>{useCase.description}</p>
          </div>
        </article>
      ))}
    </div>
  );
}
