"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { HomeIcon } from "./home-visual";

export type ScanDemoCopy = {
  title: string; intro: string; tabs: string; lostNote: string; iceNote: string; badge: string;
  lostHeading: string; lostLabel: string; lostText: string; lostReward: string; lostRewardText: string;
  message: string; messagePlaceholder: string; shareLocation: string; send: string;
  iceHeading: string; iceBadge: string; iceName: string; bloodGroup: string; bloodValue: string;
  contacts: string; relation: string; contactName: string; reveal: string; numberDemo: string; disclaimer: string;
  lostTab: string; iceTab: string;
};

/**
 * Isolated, purely presentational preview of the public scan page (/q/<token>) for the two QR
 * types. It mirrors what that page really shows (item details + finder message form; owner name,
 * blood group, emergency contacts with a deliberate number reveal) using clearly fictional data.
 * No network requests, no real QR identifiers, nothing is submitted.
 */
export function HomeScanDemo({ copy }: { copy: ScanDemoCopy }) {
  const [mode, setMode] = useState<"lost" | "ice">("lost");
  const [revealed, setRevealed] = useState(false);
  const id = useId();
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const order = ["lost", "ice"] as const;

  const choose = (next: "lost" | "ice") => { setMode(next); setRevealed(false); };
  const onKey = (event: KeyboardEvent, index: number) => {
    const dir = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    if (!dir && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : (index + (rtl && event.key.includes("Arrow") && ["ArrowRight", "ArrowLeft"].includes(event.key) ? -dir : dir) + 2) % 2;
    choose(order[next]);
    tabs.current[next]?.focus();
  };

  return (
    <div className="home-demo home-reveal">
      <div className="home-demo-copy">
        <h3 id={`${id}-title`}>{copy.title}</h3>
        <p>{copy.intro}</p>
        <div className="home-demo-tabs" role="tablist" aria-label={copy.tabs}>
          {order.map((key, index) => (
            <button
              key={key}
              ref={node => { tabs.current[index] = node; }}
              type="button"
              role="tab"
              id={`${id}-tab-${key}`}
              aria-selected={mode === key}
              aria-controls={`${id}-panel`}
              tabIndex={mode === key ? 0 : -1}
              data-qr={key}
              onClick={() => choose(key)}
              onKeyDown={event => onKey(event, index)}
            >
              <HomeIcon name={key === "ice" ? "medical" : "tag"} />
              {key === "ice" ? copy.iceTab : copy.lostTab}
            </button>
          ))}
        </div>
        <p className="home-demo-note" aria-live="polite">{mode === "lost" ? copy.lostNote : copy.iceNote}</p>
      </div>

      <div className="home-demo-stage" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${mode}`}>
        <p className="home-demo-badge"><HomeIcon name="info" />{copy.badge}</p>
        {mode === "lost" ? (
          <article className="home-demo-card" data-qr="lost" aria-label={copy.lostHeading}>
            <h4>{copy.lostHeading}</h4>
            <div className="home-demo-item">
              <strong>{copy.lostLabel}</strong>
              <p>{copy.lostText}</p>
              <p><b>{copy.lostReward}</b> {copy.lostRewardText}</p>
            </div>
            <div className="home-demo-form">
              <label>
                <span>{copy.message}</span>
                <textarea disabled rows={2} placeholder={copy.messagePlaceholder} />
              </label>
              <label className="home-demo-check"><input type="checkbox" disabled />{copy.shareLocation}</label>
              <button type="button" disabled>{copy.send}</button>
            </div>
          </article>
        ) : (
          <article className="home-demo-card" data-qr="ice" aria-label={copy.iceHeading}>
            <h4>{copy.iceHeading}</h4>
            <p className="home-demo-ice-badge"><HomeIcon name="medical" />{copy.iceBadge}</p>
            <div className="home-demo-item">
              <strong>{copy.iceName}</strong>
              <p className="home-demo-blood"><span>{copy.bloodGroup}</span> <b><bdi>{copy.bloodValue}</bdi></b></p>
            </div>
            <div className="home-demo-contacts">
              <h5>{copy.contacts}</h5>
              <div className="home-demo-contact">
                <span>{copy.relation} — <b>{copy.contactName}</b></span>
                {revealed ? (
                  <output className="home-demo-number" dir="ltr">{copy.numberDemo}</output>
                ) : (
                  <button type="button" onClick={() => setRevealed(true)}>{copy.reveal}</button>
                )}
              </div>
            </div>
            <p className="home-demo-disclaimer"><HomeIcon name="info" />{copy.disclaimer}</p>
          </article>
        )}
      </div>
    </div>
  );
}
