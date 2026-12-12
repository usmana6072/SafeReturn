import type { IndependentQR } from "../lib/independent-qr";
import { kindName, statusOf, statusTone, statuses, type QRStatus } from "../lib/qr-presentation";
import { CustomerIcon } from "./customer-icon";
import "./qr-sticker.css";

/**
 * Shared sticker presentation (CP.02.07/08), used by the dashboard rows and the My QR Codes cards.
 * Server-safe: no state, no effects. Type is always conveyed by icon + words, status by dot + words,
 * so colour is only ever a reinforcement.
 */
// The original sticker artwork, untouched (also used by the homepage and the sign-in screens).
const art = { lost: "/images/homepage/products/lost-qr.webp", ice: "/images/homepage/products/ICE-QR.webp" } as const;
const dims = { lost: [848, 1264], ice: [847, 1264] } as const;

export function StickerArt({ type, size = "md" }: { type: IndependentQR["tag_type"]; size?: "sm" | "md" }) {
  const [width, height] = dims[type];
  return <span className={`qs-art qs-art--${type} qs-art--${size}`} aria-hidden="true">
    <img src={art[type]} width={width} height={height} alt="" loading="lazy" decoding="async"/></span>;
}

export function TypeLabel({ type, ur }: { type: IndependentQR["tag_type"]; ur: boolean }) {
  return <span className={`qs-type qs-type--${type}`}><CustomerIcon name={type === "ice" ? "medical" : "tag"}/><span>{kindName(type, ur)}</span></span>;
}

export function StatusBadge({ item, ur }: { item: IndependentQR; ur: boolean }) {
  return <StatusPill status={statusOf(item)} ur={ur}/>;
}
export function StatusPill({ status, ur }: { status: QRStatus; ur: boolean }) {
  return <span className={`qs-badge qs-badge--${statusTone(status)}`}>{statuses[status][ur ? 1 : 0]}</span>;
}
