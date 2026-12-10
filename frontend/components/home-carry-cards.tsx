"use client";

import { motionGroup, motionItem, motionProps } from "../lib/scroll-motion";

type CarryUseCase = {
  title: string;
  description: string;
  image: string;
};

export function HomeCarryCards({ items }: { items: readonly CarryUseCase[] }) {
  return (
    <div className="home-carry-grid" {...motionGroup()}>
      {items.map((useCase) => (
        <article className="home-carry-card" key={useCase.title} {...motionItem()} {...motionProps("up")}>
          <div className="home-carry-art">
            <img src={useCase.image} alt={`${useCase.title} with a SafeReturn QR sticker`} width="480" height="600" loading="lazy" />
          </div>
          <h3>{useCase.title}</h3>
          <p>{useCase.description}</p>
        </article>
      ))}
    </div>
  );
}
