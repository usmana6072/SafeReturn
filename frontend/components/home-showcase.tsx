"use client";

import { Fragment, useEffect, useRef, type CSSProperties } from "react";
import type { CatalogProduct } from "../lib/catalog";
import { canOrder, checkoutUnavailableMessage } from "../lib/checkout-availability";
import { cloudinarySrcSet, cloudinaryUrl } from "../lib/home-media";
import { createRevealObserver } from "../lib/home-reveal";
import { HomeIcon } from "./home-visual";

// Promotional sticker templates, matched to products by the API's qr_type (never by position).
// Products of any other type keep their catalog image.
const PROMO = {
  lost: { src: "/images/homepage/products/lost-qr.webp", width: 848, height: 1264 },
  ice: { src: "/images/homepage/products/ICE-QR.webp", width: 847, height: 1264 },
} as const;
function promoFor(product: CatalogProduct) {
  return product.qr_type === "lost" || product.qr_type === "ice" ? PROMO[product.qr_type] : undefined;
}


function productTitle(name: string) {
  return name.split(/\s[–—-]\s/)[0].replace(/^SafeReturn\s+/i, "").trim() || name;
}
/**
 * Display-only formatting of an API variant name: "size- 25 ✖ 30" → "25 × 30".
 * The numbers are never changed; a unit is shown only when the name itself contains one.
 * Names that are not "A x B" are shown as received (minus a leading "size" label).
 */
export function formatSizeLabel(name: string) {
  const match = name.match(/(\d+(?:[.,]\d+)?)\s*(?:[x×✕✖*]|by)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in(?:ch(?:es)?)?)?/i);
  if (!match) return name.replace(/^\s*size\s*[-:–]?\s*/i, "").trim() || name;
  return `${match[1]} × ${match[2]}${match[3] ? " " + match[3].toLowerCase() : ""}`;
}
function cents(value: string) {
  return BigInt(value.replace(".", ""));
}
function primaryImage(product: CatalogProduct) {
  return product.images.find(image => image.is_primary) ?? product.images[0];
}
function Fallback({ product }: { product: CatalogProduct }) {
  return (
    <span className="home-product-fallback">
      <HomeIcon name={product.qr_type === "ice" ? "medical" : "tag"} />
      <bdi>SafeReturn</bdi>
    </span>
  );
}
/** Title split into masked words so it can rise into view (text content unchanged). */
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
 * Product collection built only from the live catalog API response. Every product is presented at
 * once as its own editorial panel (lit visual + information), so products can be compared directly.
 * Motion (masked reveals, scroll-linked perspective, drifting light, floating stickers) lives in CSS;
 * the only script is a pointer-driven tilt on devices with a fine pointer. Nothing in the motion
 * controls what is shown, ordered or readable.
 */
export function HomeShowcase({
  products,
  unavailable,
  language,
  emptyText,
}: {
  products: CatalogProduct[];
  unavailable: boolean;
  language: "en" | "ur";
  emptyText?: string;
}) {
  const ur = language === "ur";
  const list = useRef<HTMLOListElement>(null);

  // Repeatable reveal of each product panel; observed after hydration so the streamed markup is never mutated early
  useEffect(() => {
    const io = createRevealObserver();
    list.current?.querySelectorAll(".pp").forEach(item => io?.observe(item));
    return () => io?.disconnect();
  }, [products.length]);

  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const hover = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    let activeVisual: HTMLElement | null = null;
    let frame = 0;
    const reset = () => {
      cancelAnimationFrame(frame);
      activeVisual?.style.removeProperty("--mx");
      activeVisual?.style.removeProperty("--my");
      activeVisual = null;
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const visual = (event.target as Element).closest<HTMLElement>(".pp-visual:has(.pp-tilt)");
      if (!visual) return;
      if (activeVisual !== visual) reset();
      activeVisual = visual;
      const box = visual.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, (event.clientX - box.left) / box.width * 2 - 1));
      const y = Math.max(-1, Math.min(1, (event.clientY - box.top) / box.height * 2 - 1));
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        visual.style.setProperty("--mx", x.toFixed(3));
        visual.style.setProperty("--my", y.toFixed(3));
      });
    };
    const leave = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !activeVisual?.contains(event.target as Node)) return;
      if (event.relatedTarget instanceof Node && activeVisual.contains(event.relatedTarget)) return;
      reset();
    };
    const detach = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerout", leave);
      reset();
    };
    const sync = () => {
      if (hover.matches) {
        element.addEventListener("pointermove", move, { passive: true });
        element.addEventListener("pointerout", leave);
      } else {
        detach();
      }
    };
    sync();
    hover.addEventListener("change", sync);
    return () => {
      hover.removeEventListener("change", sync);
      detach();
    };
  }, [products.length]);

  if (!products.length) {
    return (
      <div className="empty-state" role="status">
        <p>
          {unavailable
            ? ur ? "مصنوعات ابھی لوڈ نہیں ہو سکیں۔ براہ کرم دوبارہ کوشش کریں۔" : "Products could not be loaded. Please try again."
            : emptyText ?? (ur ? "فی الحال کوئی نمایاں مصنوعات دستیاب نہیں۔" : "No featured products are available yet.")}
        </p>
        <a href="/shop">{ur ? "تمام مصنوعات" : "All products"}</a>
      </div>
    );
  }

  return (
    <div className="home-showcase" data-count={products.length}>
      <ol className="pp-list" ref={list} aria-label={ur ? "نمایاں مصنوعات" : "Featured products"}>
        {products.map(product => {
          const image = primaryImage(product);
          const promo = promoFor(product);
          const detail = `/shop/${encodeURIComponent(product.variants[0].sku)}`;
          const single = product.commerce_model === "single_qr";
          const cheapest = product.variants.reduce((low, variant) => cents(variant.unit_price_pkr) < cents(low.unit_price_pkr) ? variant : low);
          const price = single ? product.price_per_copy : cheapest.unit_price_pkr;
          const priceNote = single ? (ur ? "فی کاپی" : "per copy") : (ur ? "سے شروع" : "from");
          const ordering = canOrder(product);
          const title = productTitle(product.name);
          return (
            <li className="pp" id={product.qr_type ? `product-${product.qr_type}` : undefined} key={product.product_id} data-type={product.qr_type ?? "other"} data-promo={promo ? "true" : undefined}>
              <div className="pp-visual">
                <div className="pp-backdrop" aria-hidden="true">
                  <i className="pp-glow" />
                  <i className="pp-glow pp-glow-2" />
                  <i className="pp-floor" />
                  <svg className="pp-rings" viewBox="0 0 400 400"><circle cx="200" cy="200" r="190" /><circle cx="200" cy="200" r="138" /></svg>
                </div>
                <div className="pp-stage">
                  {promo ? (
                    <div className="pp-rig" aria-hidden="true">
                      <div className="pp-tilt">
                        <div className="pp-float">
                          <span className="pp-echo"><img src={promo.src} alt="" width={promo.width} height={promo.height} loading="lazy" decoding="async" /></span>
                          <span className="pp-sticker">
                            <img src={promo.src} alt="" width={promo.width} height={promo.height} loading="lazy" decoding="async" />
                            <i className="pp-sheen" />
                          </span>
                        </div>
                        <i className="pp-shadow" />
                      </div>
                    </div>
                  ) : image ? (
                    <img
                      className="pp-photo"
                      src={cloudinaryUrl(image.url, 960)}
                      srcSet={cloudinarySrcSet(image.url, [480, 720, 960, 1280])}
                      sizes="(min-width: 960px) 46vw, 100vw"
                      alt={image.alt_text}
                      width="1200"
                      height="896"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <Fallback product={product} />
                  )}
                </div>
              </div>
              <h3 className="pp-title" dir="auto"><a className="home-product-link" href={detail}><Words text={title} /></a></h3>
              <div className="pp-foot">
                <p className="home-product-price">
                  <strong><bdi>PKR {price}</bdi></strong>
                  <span>{priceNote}</span>
                </p>
                <div className="pp-actions">
                  <a className="home-button home-primary is-compact" href={detail}>
                    <span>{ur ? "مصنوعہ دیکھیں" : "View product"}</span>
                    <HomeIcon name="arrow" />
                  </a>
                  {ordering ? (
                    <a className="home-button home-ghost is-compact" href={detail + "#order"}>{ur ? "آرڈر کریں" : "Order"}</a>
                  ) : (
                    <button type="button" className="home-button home-ghost is-compact" disabled>{ur ? "آرڈر کریں" : "Order"}</button>
                  )}
                </div>
                {!ordering && <p className="home-product-availability">{checkoutUnavailableMessage(product, language)}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
