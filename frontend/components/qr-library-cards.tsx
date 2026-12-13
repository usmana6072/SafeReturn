import { SafeReturnLoader } from "./safereturn-loader";
import Link from "next/link";
import type { IndependentQR } from "../lib/independent-qr";
import { customerOperationAvailable } from "../lib/customer-capabilities";
import { shortId, statusOf, stickerTitle, translate } from "../lib/qr-presentation";
import { CustomerIcon } from "./customer-icon";
import { StatusBadge, StickerArt, TypeLabel } from "./qr-sticker";
import "./qr-library.css";

// Presentation helpers moved to lib/qr-presentation.ts so the dashboard shares them; re-exported for existing imports.
export { qrType, statusOf, statuses, translate } from "../lib/qr-presentation";
export type FinderHints = Record<string, { count: number; partial: boolean }>;
export type QRAction = "menu" | "activation" | "status" | "product" | "access" | "history";
export const canEdit = (item: IndependentQR) => item.ownership_status === "active" && customerOperationAvailable("GET", "/me/qr/" + item.qr_id);

/** Mirrors the real layout: toolbar chips, then a grid of horizontal cards (art + three text lines + action row). */
export function QRLibrarySkeleton({ ur }: { ur: boolean }) {
  return <div className="qr-library lib-skeleton"><SafeReturnLoader variant="section" ur={ur} message={ur ? "QR کوڈز لوڈ ہو رہے ہیں" : "Loading your QR codes"}/>
    <div className="lib-skeleton-head" aria-hidden="true"><i className="lib-skeleton-line ui-skeleton"/></div>
    <div className="lib-skeleton-chips" aria-hidden="true"><i className="ui-skeleton"/><i className="ui-skeleton"/><i className="ui-skeleton"/></div>
    <div className="lib-grid" aria-hidden="true">{[0, 1, 2].map(n => <div className="lib-skeleton-card" key={n}>
      <i className="ui-skeleton"/><div><i className="ui-skeleton"/><i className="ui-skeleton"/><i className="ui-skeleton"/></div><b className="ui-skeleton"/></div>)}</div></div>;
}

export function QRCard({ item, name, ur, hint, busy, released, act }: {
  item: IndependentQR; name?: string; ur: boolean; hint?: FinderHints[string]; busy: boolean; released: boolean;
  act: (action: QRAction, item: IndependentQR) => void;
}) {
  const t = translate(ur), status = statusOf(item);
  // A customer-assigned name wins; otherwise the product name without its marketing tail (full title: "View Linked Product").
  const title = stickerTitle(item, name, ur);
  const edit = canEdit(item), enable = status === "disabled" && item.ownership_status === "active" && released;
  let action: QRAction = "status", label = t("View Activation Status", "فعال ہونے کی حالت دیکھیں");
  if (enable) { action = "access"; label = t("Enable Public Access", "عوامی رسائی بحال کریں"); }
  else if (status === "ready") { action = "activation"; label = t("Activate QR", "QR فعال کریں"); }
  else if (status !== "pending") label = t("View QR Details", "QR کی تفصیلات دیکھیں");
  // Filled only when the customer has something to do; "Manage" on a healthy sticker stays quiet.
  const loud = status === "ready" || enable;
  return <article className={`qs-card qs-card--${item.tag_type} is-${status}`} aria-labelledby={"tag-" + item.qr_id}>
    <div className="qs-card-main">
      <StickerArt type={item.tag_type}/>
      <div className="qs-card-text">
        <h2 id={"tag-" + item.qr_id}><bdi>{title}</bdi></h2>
        <div className="qs-meta"><TypeLabel type={item.tag_type} ur={ur}/><StatusBadge item={item} ur={ur}/></div>
        <p className="qs-ref">{t("Tag", "ٹیگ")} <bdi>{shortId(item)}</bdi></p>
        {status === "disabled" && !released && <p className="qs-line">{t("Restoring access is currently unavailable.", "رسائی بحال کرنے کی سہولت فی الحال دستیاب نہیں۔")}</p>}
        {hint && <Link className="qs-finder" prefetch={false} href={`/inbox?qr_id=${item.qr_id}&status=new`}>
          <CustomerIcon name="inbox"/>{hint.partial ? t("New finder message", "نیا فائنڈر پیغام") :
            ur ? `${hint.count} نئے فائنڈر پیغامات` : `${hint.count} new finder message${hint.count === 1 ? "" : "s"}`}
        </Link>}
      </div>
    </div>
    <div className="qs-card-actions">
      {edit && !enable ? <Link className="lib-secondary qs-action" prefetch={false} href={`/my-qr/${item.qr_id}`}>{t("Manage QR", "QR کا انتظام")}<CustomerIcon name="arrow"/></Link>
        : <button type="button" className={(loud ? "lib-primary" : "lib-secondary") + " qs-action"} disabled={busy} onClick={() => act(action, item)}>
          {label}<CustomerIcon name="arrow"/></button>}
      <button className="lib-round" type="button" aria-haspopup="dialog" aria-label={t("More actions for ", "مزید اقدامات، ") + title}
        disabled={busy} onClick={() => act("menu", item)}><CustomerIcon name="more"/></button>
    </div>
  </article>;
}
