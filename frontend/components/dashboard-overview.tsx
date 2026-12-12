import Link from "next/link";
import type { ReactNode } from "react";
import type { DashboardData } from "../lib/customer-dashboard";
import type { IndependentQR } from "../lib/independent-qr";
import { commercePaths } from "../lib/commerce-context";
import { orderStatus } from "../lib/order-status";
import { byPriority, kindLine, kindName, shortId, statusOf, stickerTitle, translate } from "../lib/qr-presentation";
import { CustomerIcon, type CustomerIconName } from "./customer-icon";
import { DashboardRetry } from "./dashboard-retry";
import { StatusBadge, StickerArt, TypeLabel } from "./qr-sticker";
import "./dashboard.css";

type Language = { ur: boolean };
type PreviewNames = { names?: Record<string, ReactNode> };
const ROWS = 4;

/** The QR codes the dashboard lists: anything that needs action first, then working codes. Shared with the page so names are fetched only for these. */
export const dashboardStickers = (identities: DashboardData["identities"]) =>
  [...(identities?.items ?? [])].sort(byPriority).slice(0, ROWS);

function paymentStatus(value: string, ur: boolean) {
  const labels: Record<string, [string, string]> = {
    verified: ["Paid", "ادائیگی ہو گئی"], awaiting_transfer: ["Payment Pending", "ادائیگی کا انتظار"],
    under_review: ["Payment Under Review", "ادائیگی زیرِ جائزہ"],
  };
  return labels[value]?.[ur ? 1 : 0] ?? orderStatus(value, ur);
}
function fulfillmentStatus(value: string, ur: boolean) {
  const labels: Record<string, [string, string]> = {
    preparing: ["Preparing Your Order", "آپ کا آرڈر تیار ہو رہا ہے"], dispatched: ["Shipped", "روانہ ہو گیا"],
  };
  return labels[value]?.[ur ? 1 : 0] ?? orderStatus(value, ur);
}
const formatDate = (stamp: string, ur: boolean) =>
  new Intl.DateTimeFormat(ur ? "ur-PK" : "en-GB", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(new Date(stamp));
const shortOrder = (value: string) => value.length > 16 ? "…" + value.slice(-10) : value;

type Alert = { key: string; icon: CustomerIconName; tone: "info" | "warning"; text: ReactNode; href: string; cta: string; primary?: boolean };

function Attention({ ur, alerts }: Language & { alerts: Alert[] }) {
  const t = translate(ur);
  if (!alerts.length) return null;
  return <section aria-labelledby="dash-attention"><h2 id="dash-attention" className="dash-h">{t("Needs your attention", "آپ کی توجہ درکار ہے")}</h2>
    <ul className="dash-alerts">{alerts.map(alert => <li key={alert.key} className={`dash-alert dash-alert--${alert.tone}`}>
      <span className="dash-tile"><CustomerIcon name={alert.icon}/></span>
      <p className="dash-alert-text">{alert.text}</p>
      <Link className={`ui-btn ui-btn--sm ${alert.primary ? "ui-btn--primary" : "ui-btn--secondary"}`} href={alert.href} prefetch={false}>{alert.cta}</Link>
    </li>)}</ul></section>;
}

function Summary({ ur, items }: Language & { items: IndependentQR[] }) {
  const t = translate(ur);
  const cells = [
    { key: "active", label: t("Active", "فعال"), count: items.filter(i => statusOf(i) === "active").length, href: "/my-qr?show=active", always: true },
    { key: "lost", label: kindName("lost", ur), count: items.filter(i => i.tag_type === "lost").length, href: "/my-qr?show=lost", icon: "tag" as const },
    { key: "ice", label: kindName("ice", ur), count: items.filter(i => i.tag_type === "ice").length, href: "/my-qr?show=ice", icon: "medical" as const },
  ].filter(cell => cell.always || cell.count > 0);
  return <ul className="dash-stats" aria-label={t("QR code summary", "QR کوڈز کا خلاصہ")}>{cells.map(cell => {
    const className = `dash-stat${cell.key === "lost" || cell.key === "ice" ? ` dash-stat--${cell.key}` : ""}`;
    const body = <><strong>{cell.count}</strong><span>{cell.icon && <CustomerIcon name={cell.icon}/>}{cell.label}</span></>;
    // A shortcut to an empty list is noise, so a zero is shown as plain text.
    return <li key={cell.key}>{cell.count ? <Link className={className} href={cell.href} prefetch={false}>{body}</Link> : <div className={className + " is-zero"}>{body}</div>}</li>;
  })}</ul>;
}

function StickerRow({ qr, name, ur }: Language & { qr: IndependentQR; name?: ReactNode }) {
  const t = translate(ur), status = statusOf(qr);
  const href = qr.ownership_status === "active" ? `/my-qr/${qr.qr_id}` : status === "ready" ? "/my-qr?show=ready" : "/my-qr";
  return <li><Link className="dash-row" href={href} prefetch={false}>
    <StickerArt type={qr.tag_type} size="sm"/>
    <span className="dash-row-text"><strong>{name ?? <bdi>{stickerTitle(qr, undefined, ur)}</bdi>}</strong>
      <span className="dash-row-meta"><TypeLabel type={qr.tag_type} ur={ur}/><StatusBadge item={qr} ur={ur}/></span>
      <span className="dash-row-id">{t("Tag", "ٹیگ")} <bdi>{shortId(qr)}</bdi></span></span>
    {status === "ready" ? <span className="dash-row-cta">{t("Activate", "فعال کریں")}</span> : <CustomerIcon name="arrow"/>}
  </Link></li>;
}

function FirstSteps({ ur }: Language) {
  const t = translate(ur);
  return <section className="dash-panel dash-first" aria-labelledby="dash-first">
    <h2 id="dash-first" className="dash-h">{t("Protect what matters", "اپنی اہم چیزوں کی حفاظت کریں")}</h2>
    <p>{t("Order a QR tag to get started. Choose the type that fits:", "شروع کرنے کے لیے QR ٹیگ آرڈر کریں۔ اپنی ضرورت کے مطابق قسم منتخب کریں:")}</p>
    <ul className="dash-kinds">{(["lost", "ice"] as const).map(type => <li key={type} className={`dash-kind dash-kind--${type}`}>
      <span className="dash-tile"><CustomerIcon name={type === "ice" ? "medical" : "tag"}/></span>
      <span><strong>{kindName(type, ur)}</strong><span>{kindLine(type, ur)}</span></span></li>)}</ul>
    <Link className="ui-btn ui-btn--primary" href={commercePaths("portal").shop} prefetch={false}>{t("Shop QR Tags", "QR ٹیگز خریدیں")}</Link>
  </section>;
}

function Stickers({ ur, identities, names, hasOrders }: Language & PreviewNames & Pick<DashboardData, "identities"> & { hasOrders: boolean }) {
  const t = translate(ur);
  const shown = dashboardStickers(identities);
  return <section className="dash-panel" aria-labelledby="dash-qr">
    <div className="dash-panel-head"><h2 id="dash-qr" className="dash-h">{t("My QR Codes", "میرے QR کوڈز")}{identities && identities.items.length > 0 && <span className="dash-count" dir="ltr">{identities.items.length}{identities.next_cursor ? "+" : ""}</span>}</h2>
      {identities && identities.items.length > ROWS && <Link className="dash-more" href="/my-qr" prefetch={false}>{t("View All", "سب دیکھیں")}<CustomerIcon name="arrow"/></Link>}</div>
    {!identities ? <DashboardRetry ur={ur}/> : shown.length ? <ul className="dash-rows">{shown.map(qr => <StickerRow key={qr.qr_id} qr={qr} name={names?.[qr.qr_id]} ur={ur}/>)}</ul>
      : <div className="dash-empty"><p><strong>{t("No QR Codes Yet", "ابھی کوئی QR کوڈ نہیں")}</strong></p>
        <p>{t("Your QR codes will appear here once they’re assigned to your order.", "آپ کے آرڈر کے لیے QR کوڈز مختص ہونے پر یہاں دکھائی دیں گے۔")}</p>
        <Link className="ui-btn ui-btn--secondary ui-btn--sm" href={hasOrders ? "/orders" : commercePaths("portal").shop} prefetch={false}>{hasOrders ? t("View Orders", "آرڈرز دیکھیں") : t("Shop QR Tags", "QR ٹیگز خریدیں")}</Link></div>}
    {identities && !identities.activation_released && shown.length > 0 && <p className="dash-note">{t("Activation is currently unavailable.", "فعال کرنے کی سہولت فی الحال دستیاب نہیں۔")}</p>}
    {identities?.next_cursor && <p className="dash-note">{t("Counts cover the first 100 QR codes.", "تعداد پہلے ۱۰۰ QR کوڈز کی ہے۔")}</p>}
    {identities && shown.length > 0 && <div className="dash-foot"><Link className="ui-btn ui-btn--tertiary ui-btn--sm" href="/my-qr" prefetch={false}>{t("Manage All QR Codes", "تمام QR کوڈز کا انتظام")}<CustomerIcon name="arrow"/></Link>
      <Link className="ui-btn ui-btn--tertiary ui-btn--sm" href={commercePaths("portal").shop} prefetch={false}>{t("Order More QR Tags", "مزید QR ٹیگز آرڈر کریں")}</Link></div>}
  </section>;
}

function Orders({ ur, orders }: Language & Pick<DashboardData, "orders">) {
  const t = translate(ur);
  if (orders && !orders.items.length) return null;
  return <section className="dash-panel" aria-labelledby="dash-orders">
    <div className="dash-panel-head"><h2 id="dash-orders" className="dash-h">{t("Recent Orders", "حالیہ آرڈرز")}</h2></div>
    {!orders ? <DashboardRetry ur={ur}/> : <ul className="dash-rows">{orders.items.slice(0, 3).map(order => <li key={order.id}>
      <Link className="dash-order" href={`/orders/${order.id}`} prefetch={false}>
        <span className="dash-order-top"><span><strong><bdi>{shortOrder(order.order_number)}</bdi></strong><time dateTime={order.created_at}>{formatDate(order.created_at, ur)}</time></span>
          <strong className="dash-amount"><bdi>{order.currency_code} {order.total_pkr}</bdi></strong></span>
        <span className="dash-order-status">
          <span className={`qs-badge qs-badge--${order.payment_status === "verified" ? "success" : order.payment_status === "awaiting_transfer" ? "warning" : "neutral"}`}>
            <span className="sr-only">{t("Payment", "ادائیگی")} · </span>{paymentStatus(order.payment_status, ur)}</span>
          <span className="qs-badge qs-badge--neutral"><span className="sr-only">{t("Fulfillment", "ترسیل")} · </span>{fulfillmentStatus(order.fulfillment_status, ur)}</span>
        </span></Link></li>)}</ul>}
    {orders && <div className="dash-foot"><Link className="ui-btn ui-btn--tertiary ui-btn--sm" href="/orders" prefetch={false}>{t("View All Orders", "تمام آرڈرز دیکھیں")}<CustomerIcon name="arrow"/></Link></div>}
  </section>;
}

export function DashboardOverview({ ur, data, names }: Language & PreviewNames & { data: DashboardData }) {
  const { firstName, identities, orders, inbox } = data;
  const t = translate(ur);
  const items = identities?.items ?? [];
  const portal = commercePaths("portal");

  const unread = inbox?.items.length ?? 0, unreadLabel = `${unread}${inbox?.more ? "+" : ""}`;
  const ready = items.filter(i => statusOf(i) === "ready").length;
  const unavailable = items.filter(i => ["disabled", "suspended"].includes(statusOf(i))).length;
  const unpaid = (orders?.items ?? []).filter(o => o.payment_status === "awaiting_transfer");
  // Actionable state only. Every row is derived from data the dashboard already reads; nothing here is invented.
  const alerts: Alert[] = [];
  if (unread) alerts.push({ key: "messages", icon: "inbox", tone: "info", href: "/inbox?status=new", cta: t("View", "دیکھیں"),
    text: ur ? `${unreadLabel} نئے فائنڈر پیغامات` : `${unreadLabel} new finder message${unread === 1 && !inbox?.more ? "" : "s"}` });
  if (ready) alerts.push({ key: "ready", icon: "qr", tone: "info", primary: true, href: "/my-qr?show=ready", cta: t("Activate", "فعال کریں"),
    text: ur ? `${ready} QR کوڈ فعال کرنے کے لیے تیار ${ready === 1 ? "ہے" : "ہیں"}` : ready === 1 ? "1 QR code is ready to activate" : `${ready} QR codes are ready to activate` });
  if (unpaid.length) alerts.push({ key: "payment", icon: "orders", tone: "info",
    href: unpaid.length === 1 ? portal.payment(unpaid[0].id) : "/orders", cta: unpaid.length === 1 ? t("Payment Details", "ادائیگی کی تفصیلات") : t("View Orders", "آرڈرز دیکھیں"),
    text: unpaid.length === 1 ? <>{t("Order ", "آرڈر ")}<bdi>{shortOrder(unpaid[0].order_number)}</bdi>{t(" is waiting for payment", " ادائیگی کا منتظر ہے")}</>
      : ur ? `${unpaid.length} آرڈرز ادائیگی کے منتظر ہیں` : `${unpaid.length} orders are waiting for payment` });
  if (unavailable) alerts.push({ key: "access", icon: "shield", tone: "warning", href: "/my-qr?show=attention", cta: t("Review", "جائزہ لیں"),
    text: ur ? `${unavailable} QR کوڈ فی الحال فائنڈرز کے لیے دستیاب نہیں` : unavailable === 1 ? "1 QR code isn’t available to finders right now" : `${unavailable} QR codes aren’t available to finders right now` });

  const allLoaded = !!identities && !!orders && !!inbox;
  const fresh = allLoaded && !items.length && !orders.items.length && !inbox.items.length;
  const calm = allLoaded && items.length > 0 && !alerts.length;
  const showOrders = !orders || orders.items.length > 0;

  return <div className="dashboard">
    <header className="dash-welcome">
      <h1>{firstName ? <>{t("Welcome back, ", "خوش آمدید، ")}<bdi>{firstName}</bdi></> : t("Welcome back", "خوش آمدید")}</h1>
      {calm && <p className="dash-lead">{t("Nothing needs your attention right now.", "فی الحال آپ کی توجہ کے لیے کوئی کام نہیں۔")}</p>}
    </header>
    {fresh ? <FirstSteps ur={ur}/> : <>
      <Attention ur={ur} alerts={alerts}/>
      {items.length > 0 && <Summary ur={ur} items={items}/>}
      <div className={showOrders ? "dash-grid" : "dash-grid dash-grid--single"}>
        <Stickers ur={ur} identities={identities} names={names} hasOrders={!!orders?.items.length}/>
        <Orders ur={ur} orders={orders}/>
      </div>
    </>}
  </div>;
}
