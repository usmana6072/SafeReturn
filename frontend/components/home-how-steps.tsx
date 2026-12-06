"use client";

import Image from "next/image";
import { motionGroup, motionItem, motionProps } from "../lib/scroll-motion";

const illustrations = [
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-1.jpg",
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-2.jpg",
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-3.jpg",
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378585/step-4.jpg",
  "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378659/step-5.jpg",
];

export function HomeHowSteps({ steps }: { steps: Array<{ title: string; text: string }> }) {
  return (
    <ol className="home-steps" {...motionGroup()}>
      {steps.map(({ title, text }, index) => (
        <li className="home-step-card" key={title} {...motionItem()}>
          <div className="home-step-card-content" {...motionProps("up")}>
            <div className="home-step-art">
              <Image
                src={illustrations[index]}
                alt={`${title} illustration`}
                width={927}
                height={1152}
                sizes="(max-width: 499px) calc(100vw - 64px), (max-width: 799px) 42vw, (max-width: 1050px) 27vw, 200px"
                loading="lazy"
                {...motionProps("scale", { delay: 80 })}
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
