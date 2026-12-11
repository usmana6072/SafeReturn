import { Fragment, type CSSProperties } from "react";
import { cloudinarySrcSet, cloudinaryUrl } from "../lib/home-media";
import { HomeIcon } from "./home-visual";

type CarryUseCase = {
  title: string;
  description: string;
  image: string;
  alt: string;
  /** Which QR type the photographed sticker is (from its printed wording). */
  qr: "lost" | "ice";
  /** Localised QR type name shown on the photo. */
  tag: string;
  /** CSS object-positions that keep the sticker in view: wide tiles and the stacked mobile tile. */
  focus: string;
  focusMobile: string;
};

function Words({ text }: { text: string }) {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <>
      {words.map((word, index) => (
        <Fragment key={index}>
          <span className="home-word"><span style={{ "--i": index } as CSSProperties}>{word}</span></span>
          {index < words.length - 1 ? " " : null}
        </Fragment>
      ))}
    </>
  );
}

/**
 * "Made for the things you carry": an editorial 7 / 5 – 5 / 7 composition on wide screens
 * (equal row height, alternating wide and narrow tiles) and a single stack on phones. Each photo
 * names the QR type shown on its sticker. Motion is CSS-only; all content is readable without it.
 */
export function HomeCarryCards({
  items,
  title,
  text,
  titleId,
}: {
  items: readonly CarryUseCase[];
  title: string;
  text: string;
  titleId: string;
}) {
  return (
    <section className="home-carry-section" aria-labelledby={titleId}>
      <div className="home-container home-carry-body">
        <header className="home-head home-head-split home-reveal-side">
          <div>
            <h2 id={titleId}>{title}</h2>
          </div>
          <p>{text}</p>
        </header>
        <ul className="home-carry-grid">
          {items.map(useCase => (
            <li
              className="home-carry-card"
              key={useCase.image}
              style={{ "--focus": useCase.focus, "--focus-m": useCase.focusMobile } as CSSProperties}
            >
              <figure>
                <div className="home-carry-art">
                  <img
                    src={cloudinaryUrl(useCase.image, 720)}
                    srcSet={cloudinarySrcSet(useCase.image, [480, 720, 896])}
                    sizes="(min-width: 1240px) 700px, (min-width: 768px) 58vw, 100vw"
                    alt={useCase.alt}
                    width="896"
                    height="1200"
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <figcaption>
                  <span className="home-carry-tag" data-qr={useCase.qr}>
                    <HomeIcon name={useCase.qr === "ice" ? "medical" : "tag"} />
                    {useCase.tag}
                  </span>
                  <h3><Words text={useCase.title} /></h3>
                  <p>{useCase.description}</p>
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
