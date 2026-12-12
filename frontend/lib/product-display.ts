import type { CatalogProduct } from "./catalog";
import { shortProductName } from "./seo";

/**
 * Display-only helpers shared by the homepage catalog, the shop, the product page and the cart (CP.04.10–16).
 * Nothing here changes data: it never alters a price, a size value or an availability decision.
 */

/** "size- 25 ✖ 30" → "25 × 30". The numbers are never changed; a unit is shown only if the name itself has one. */
export function formatSizeLabel(name: string) {
  const match = name.match(/(\d+(?:[.,]\d+)?)\s*(?:[x×✕✖*]|by)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|in(?:ch(?:es)?)?)?/i);
  if (!match) return name.replace(/^\s*size\s*[-:–]?\s*/i, "").trim() || name;
  return `${match[1]} × ${match[2]}${match[3] ? " " + match[3].toLowerCase() : ""}`;
}

export const productTitle = shortProductName;

/**
 * Product classification from the catalog's own `qr_type` (never from the category name: the ICE product shares the
 * category "QR-lost" in the live data). Returns null for products with no QR type, which then show no classification.
 */
export function productKind(product: Pick<CatalogProduct, "qr_type">, ur: boolean) {
  if (product.qr_type === "lost") return { kind: "lost" as const, label: ur ? "گمشدہ سامان" : "Lost & Found", icon: "tag" as const };
  if (product.qr_type === "ice") return { kind: "ice" as const, label: ur ? "ہنگامی معلومات" : "Emergency / ICE", icon: "medical" as const };
  return null;
}

/** Whole-sentence plain text of a description's first paragraph, for one-line summaries; null when there is none. */
export function plainLead(html: string | null | undefined, max = 140) {
  if (!html) return null;
  const text = html.replace(/<\/?(?:strong|b|em|i|u|a|span)\b[^>]*>/gi, "").match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1]
    ?.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.length <= max) return text;
  const cut = text.slice(0, max), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > 40 ? cut.slice(0, end + 1) : null; // never a mid-sentence clamp
}

/** Drops a leading heading that only repeats the product's own title (the catalog HTML often starts with one). */
export function withoutRepeatedTitle(html: string | null | undefined, name: string) {
  if (!html) return html ?? "";
  const norm = (value: string) => value.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().toLowerCase();
  const heading = html.match(/^\s*<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/i);
  if (!heading) return html;
  const text = norm(heading[2]), full = norm(name), short = norm(shortProductName(name));
  return text === full || text === short ? html.slice(heading[0].length) : html;
}
