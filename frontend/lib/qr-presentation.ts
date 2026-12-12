import type { IndependentQR } from "./independent-qr";
import { shortProductName } from "./seo";

/**
 * Presentation rules for a customer's QR stickers (CP.02.06–08). Pure and framework-free so the
 * dashboard (server) and My QR Codes (client) read the same definitions. Nothing here changes
 * what the backend allows; it only maps the existing `ownership_status` / `public_status` /
 * `can_activate` fields onto labels and groups.
 */
export const translate = (ur: boolean) => (en: string, translated: string) => ur ? translated : en;

export type QRStatus = "active" | "pending" | "ready" | "disabled" | "suspended" | "revoked";

export function statusOf(item: IndependentQR): QRStatus {
  if (item.ownership_status === "revoked" || item.public_status === "revoked") return "revoked";
  if (item.public_status === "admin_suspended") return "suspended";
  if (item.public_status === "owner_disabled") return "disabled";
  if (item.can_activate) return "ready";
  return item.ownership_status === "active" ? "active" : "pending";
}

export const statuses: Record<QRStatus, readonly [string, string]> = {
  active: ["Active", "فعال"], pending: ["Pending Activation", "فعال ہونے کا انتظار"],
  ready: ["Ready to Activate", "فعال کرنے کے لیے تیار"], disabled: ["Public Access Off", "عوامی رسائی بند"],
  suspended: ["Suspended", "معطل"], revoked: ["Revoked", "منسوخ"],
};

/**
 * "Needs attention" = something the customer can act on or should know about: a sticker that is
 * ready to activate, or one finders cannot use right now (public access off, or suspended).
 * Stickers still waiting for payment/print ("pending") are a normal state and revoked stickers are
 * final, so neither is flagged.
 */
export const needsAttention = (item: IndependentQR) => ["ready", "disabled", "suspended"].includes(statusOf(item));

/** Amber is reserved for states that really limit the sticker (public access off, suspended, revoked); "pending" is a normal wait. */
export const statusTone = (status: QRStatus) =>
  status === "active" ? "success" : status === "ready" ? "action" : status === "pending" ? "neutral" : "warning";

export const kindName = (type: IndependentQR["tag_type"], ur: boolean) => type === "ice"
  ? translate(ur)("Emergency / ICE", "ہنگامی معلومات") : translate(ur)("Lost & Found", "گمشدہ سامان");
/** Same wording as the homepage purpose cards (messages/*.json: lostLine, iceLine). */
export const kindLine = (type: IndependentQR["tag_type"], ur: boolean) => type === "ice"
  ? translate(ur)("Someone can access the emergency information you choose to share.", "کوئی بھی شخص وہ ہنگامی معلومات دیکھ سکتا ہے جو آپ شیئر کرنے کا انتخاب کریں۔")
  : translate(ur)("A finder can contact you about a misplaced belonging.", "گمشدہ چیز ملنے والا شخص آپ سے رابطہ کر سکتا ہے۔");
/** Fallback title for a sticker with no customer-assigned name. */
export const qrType = (item: IndependentQR, ur: boolean) => item.tag_type === "ice"
  ? translate(ur)("Emergency QR", "ہنگامی QR") : translate(ur)("Lost QR", "گمشدہ QR");
/** Title of a sticker: the customer-assigned name, else the product name without its marketing tail, else the type. */
export const stickerTitle = (item: IndependentQR, label: string | undefined | null, ur: boolean) =>
  (typeof label === "string" && label.trim()) || shortProductName(item.product_name_snapshot || "") || qrType(item, ur);
export const shortId = (item: IndependentQR) => item.qr_id.slice(-8).toUpperCase();

export type Filter = "all" | "attention" | "ready" | "active" | "lost" | "ice";
export const filterFromParam = (value: unknown): Filter =>
  typeof value === "string" && ["attention", "ready", "active", "lost", "ice"].includes(value) ? value as Filter : "all";
export function matchesFilter(item: IndependentQR, filter: Filter) {
  switch (filter) {
    case "attention": return needsAttention(item);
    case "ready": return statusOf(item) === "ready";
    case "active": return statusOf(item) === "active";
    case "lost": return item.tag_type === "lost";
    case "ice": return item.tag_type === "ice";
    default: return true;
  }
}
/** Dashboard ordering: things that need action first, then working stickers, then the rest. */
const rank: Record<QRStatus, number> = { ready: 0, disabled: 1, suspended: 2, active: 3, pending: 4, revoked: 5 };
export const byPriority = (a: IndependentQR, b: IndependentQR) => rank[statusOf(a)] - rank[statusOf(b)];

/** The management page loads a `Tag`, which carries only `public_status`; this maps it onto the same six display states. */
export function statusFromPublic(publicStatus: string): QRStatus {
  switch (publicStatus) {
    case "active": return "active";
    case "owner_disabled": return "disabled";
    case "admin_suspended": return "suspended";
    case "revoked": return "revoked";
    default: return "pending";
  }
}
