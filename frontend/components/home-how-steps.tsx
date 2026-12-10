"use client";

import { HomeIcon } from "./home-visual";
import { motionGroup, motionItem, motionProps } from "../lib/scroll-motion";

const icons = ["tag", "cart", "package", "edit", "phone"] as const;

export function HomeHowSteps({ steps }: { steps: Array<{ title: string; text: string }> }) {
  return (
    <ol className="home-steps" {...motionGroup()}>
      {steps.map(({ title, text }, index) => (
        <li className="home-step" key={title} {...motionItem()} {...motionProps("up")}>
          <span className="home-step-icon" aria-hidden="true">
            <HomeIcon name={icons[index % icons.length]} />
          </span>
          <div className="home-step-copy">
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
