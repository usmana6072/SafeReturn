"use client";

import { HomeIcon } from "./home-visual";
import { motionGroup, motionItem, motionProps } from "../lib/scroll-motion";

type CarryUseCase = {
  title: string;
  description: string;
  image: string;
  icon: "laptop" | "backpack" | "helmet" | "car";
};

export function HomeCarryCards({ items }: { items: readonly CarryUseCase[] }) {
  return (
    <div
      className="home-carry-grid"
      {...motionGroup()}
    >
      {items.map((useCase) => (
        <article
          className="home-carry-card"
          key={useCase.title}
          {...motionItem()}
          {...motionProps("up")}
        >
          <div className="home-carry-art">
            <img src={useCase.image} alt={`${useCase.title} with a SafeReturn QR sticker`} loading="lazy" {...motionProps("scale", { delay: 80 })} />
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
