"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";

const illustrations = [
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-1.jpg",
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-2.jpg",
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-3.jpg",
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378585/step-4.jpg",
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378659/step-5.jpg",
];

export function HomeHowSteps({ steps }: { steps: Array<{ title: string; text: string }> }) {
  const list = useRef<HTMLOListElement>(null);
  const [revealReady, setRevealReady] = useState(false);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const element = list.current;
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
    <ol
      className="home-steps"
      ref={list}
      data-reveal-ready={revealReady ? "true" : undefined}
      data-revealed={revealed ? "true" : undefined}
    >
      {steps.map(({ title, text }, index) => (
        <li className="home-step-card" key={title}>
          <div
            className="home-step-card-content"
            style={{ "--home-step-order": index } as CSSProperties}
          >
            <div className="home-step-art">
              <Image
                src={illustrations[index]}
                alt={`${title} illustration`}
                width={927}
                height={1152}
                sizes="(max-width: 499px) calc(100vw - 64px), (max-width: 799px) 42vw, (max-width: 1050px) 27vw, 200px"
                loading="lazy"
              />
            </div>
            <span className="home-step-number" aria-label={`Step ${index + 1}`}>
              {String(index + 1).padStart(2, "0")}
            </span>
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
