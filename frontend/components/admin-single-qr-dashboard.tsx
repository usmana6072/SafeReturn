"use client";

import { SafeReturnLoader } from "./safereturn-loader";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AdminButton, AdminCard, AdminPageHeader, AdminStatusBadge } from "./admin-ui";
import { AdminIcon, type AdminIconName } from "./admin-icons";
import { dashboardCopy, type DashboardCopy } from "../lib/admin-dashboard-messages";
import { directoryCount } from "../lib/admin-user-directory-client";
import {
  dashboardPeriods, parseSingleQrDashboard, type BoundedCount, type DashboardPeriod, type SingleQrDashboardData,
} from "../lib/admin-single-qr-dashboard";
import styles from "./admin-single-qr-dashboard.module.css";

type Scope = SingleQrDashboardData["unavailable"][number];
type Load = { period: DashboardPeriod; refresh: number; data?: SingleQrDashboardData; error?: "disabled" | "failed" | "restricted" };
type Metric = { label: string; value: string; icon: AdminIconName; note: string; href?: string; unavailable?: boolean };
type Queue = { label: string; count?: BoundedCount | null; href?: string; failed?: boolean };

const localizedStates: Record<string, keyof DashboardCopy> = {
  placed: "order_placed", processing: "processing", fulfilled: "fulfilled", cancelled: "cancelled",
  awaiting_transfer: "awaiting_transfer", proof_submitted: "proof_submitted", under_review: "under_review",
  verified: "verified", rejected: "rejected", refunded: "refunded",
  unallocated: "unallocated", allocated: "allocated", packed: "packed", exception: "exception",
  dispatched: "shipment_dispatched", delivered: "shipment_delivered",
};

function formats(ur: boolean) {
  const locale = ur ? "ur-PK" : "en-PK";
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Karachi", month: "short", day: "numeric" });
  const hour = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Karachi", hour: "numeric", minute: "2-digit" });
  const full = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" });
  const decimals = new Intl.NumberFormat(locale, { useGrouping: false, minimumIntegerDigits: 2 });
  const separator = new Intl.NumberFormat(locale).formatToParts(1.5).find(part => part.type === "decimal")?.value ?? ".";
  return {
    number: (value: number) => number.format(value),
    bounded: (value: BoundedCount) => number.format(value.value) + (value.is_exact ? "" : "+"),
    money: (value: string) => {
      const [whole, part] = value.split(".");
      return "PKR " + number.format(BigInt(whole)) + separator + decimals.format(Number(part));
    },
    date: (value: string) => date.format(new Date(value)),
    hour: (value: string) => hour.format(new Date(value)),
    full: (value: string) => full.format(new Date(value)),
  };
}

function MetricGrid({ metrics, secondary = false }: { metrics: Metric[]; secondary?: boolean }) {
  if (!metrics.length) return null;
  return <div className={styles.metricGrid} data-secondary={secondary}>{metrics.map(metric => <AdminCard key={metric.label} className={styles.metric}>
    <div className={styles.metricTop}><h2>{metric.label}</h2><span className={styles.metricIcon}><AdminIcon name={metric.icon}/></span></div>
    <strong className={styles.metricValue} data-unavailable={metric.unavailable}><bdi>{metric.value}</bdi></strong>
    {metric.href ? <Link href={metric.href} prefetch={false} className={styles.metricLink}>{metric.note}
      <AdminIcon name="chevron-right" className={styles.arrow}/></Link> : <small>{metric.note}</small>}
  </AdminCard>)}</div>;
}

function Activity({ data, copy, format }: {
  data: SingleQrDashboardData; copy: DashboardCopy; format: ReturnType<typeof formats>;
}) {
  const [choice, setChoice] = useState<"orders" | "payments">("orders");
  const financial = Boolean(data.finance && (!data.sales || choice === "payments"));
  const series = financial ? data.finance?.collections.map(({ bucket, amount }) => ({ bucket, value: amount })) :
    data.sales?.activity.map(({ bucket, count }) => ({ bucket, value: String(count) }));
  const measure = financial ? copy.collections : copy.orderCount;
  const display = financial ? format.money : (value: string) => format.number(Number(value));
  const tick = data.bucket_unit === "hour" ? format.hour : format.date;
  const max = Math.max(0, ...(series ?? []).map(point => Number(point.value)));
  return <AdminCard className={styles.analyticsCard}>
    <div className={styles.panelHead}>
      <div><h2>{copy.performance}</h2><p>{measure}</p></div>
      {data.sales && data.finance && <div className={styles.switcher} role="group" aria-label={copy.performance}>
        <button type="button" aria-pressed={!financial} onClick={() => setChoice("orders")}>{copy.orderCount}</button>
        <button type="button" aria-pressed={financial} onClick={() => setChoice("payments")}>{copy.collections}</button>
      </div>}
    </div>
    {!series ? <p className={styles.chartEmpty}>{copy.unavailable}</p> : max === 0 ? <p className={styles.chartEmpty}>{copy.chartEmpty}</p> : <>
      <div aria-hidden="true" className={styles.chart} dir="ltr">
        <div className={styles.axis}><span>{financial ? format.money(series.find(point => Number(point.value) === max)!.value) : format.number(max)}</span><span>0</span></div>
        <div className={styles.plot}>
          <div className={styles.bars}>{series.map(point => <div key={point.bucket}
            title={tick(point.bucket) + " · " + display(point.value)} className={styles.bar}
            style={{ height: (Number(point.value) / max * 100) + "%" }}/>)}</div>
          <div className={styles.ticks}><span>{tick(series[0].bucket)}</span>{series.length > 2 && <span>{tick(series[Math.floor(series.length / 2)].bucket)}</span>}
            {series.length > 1 && <span>{tick(series[series.length - 1].bucket)}</span>}</div>
        </div>
      </div>
      <details className={styles.chartDetails}><summary>{copy.chartData}</summary>
        <div className={styles.tableRegion} role="region" aria-label={copy.chartData} tabIndex={0}>
          <table className={styles.table}><thead><tr><th scope="col">{copy.bucket}</th><th scope="col">{measure}</th></tr></thead>
            <tbody>{series.map(point => <tr key={point.bucket}><td><time dateTime={point.bucket}>{format.full(point.bucket)}</time></td><td><bdi>{display(point.value)}</bdi></td></tr>)}</tbody></table>
        </div>
      </details>
    </>}
  </AdminCard>;
}

function Breakdown({ breakdown, copy, format }: {
  breakdown?: NonNullable<SingleQrDashboardData["sales"]>["breakdown"]; copy: DashboardCopy; format: ReturnType<typeof formats>;
}) {
  const [unit, setUnit] = useState<"identities" | "copies">("identities");
  const lost = breakdown?.find(row => row.purpose === "lost")?.[unit] ?? 0;
  const ice = breakdown?.find(row => row.purpose === "ice")?.[unit] ?? 0;
  const total = lost + ice;
  const percentage = total ? lost / total * 100 : 0;
  return <AdminCard className={styles.analyticsCard}>
    <div className={styles.panelHead}><div><h2>{copy.breakdown}</h2><p>{copy.paidCohort}</p></div></div>
    <div className={styles.switcher} role="group" aria-label={copy.breakdown}>
      <button type="button" aria-pressed={unit === "identities"} onClick={() => setUnit("identities")}>{copy.identities}</button>
      <button type="button" aria-pressed={unit === "copies"} onClick={() => setUnit("copies")}>{copy.copies}</button>
    </div>
    {!breakdown || !total ? <p className={styles.chartEmpty}>{breakdown ? copy.chartEmpty : copy.unavailable}</p> : <div className={styles.distribution}>
      <div className={styles.donut} style={{ background: `conic-gradient(var(--admin-primary) ${percentage}%, var(--dashboard-espresso) 0)` }}>
        <div><strong><bdi>{format.number(total)}</bdi></strong><small>{copy.total}</small></div>
      </div>
      <dl className={styles.legend}>
        {[[copy.lost, lost], [copy.ice, ice]].map(([label, value]) => <div key={label}><dt>{label}</dt>
          <dd><bdi>{format.number(Number(value))} · {format.number(Math.round(Number(value) / total * 100))}%</bdi></dd></div>)}
      </dl>
    </div>}
  </AdminCard>;
}

function RecentOrders({ data, copy, format }: { data: SingleQrDashboardData; copy: DashboardCopy; format: ReturnType<typeof formats> }) {
  return <AdminCard className={styles.analyticsCard}>
    <div className={styles.panelHead}><div><h2>{copy.recent}</h2><p>{copy.recentHint}</p></div>
      <Link href="/admin/orders" prefetch={false} className={styles.textAction}>{copy.allOrders}</Link></div>
    {!data.recent?.items.length ? <p>{data.recent ? copy.recentEmpty : copy.unavailable}</p> :
      <div className={styles.tableRegion} role="region" tabIndex={0} aria-label={copy.recent}>
        <table className={styles.table}>
          <thead><tr>{[copy.order, copy.placed, copy.amount, copy.payment, copy.status, copy.fulfillment].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{data.recent.items.map(order => <tr key={order.order_id}>
            <th scope="row"><Link prefetch={false} href={"/admin/orders/" + order.order_id}><bdi>{order.order_number}</bdi></Link></th>
            <td><time dateTime={order.placed_at}>{format.full(order.placed_at)}</time></td>
            <td><bdi>{format.money(order.total_amount)}</bdi></td>
            <td><AdminStatusBadge label={copy[localizedStates[order.payment_status]]}
              variant={order.payment_status === "verified" ? "success" : order.payment_status === "rejected" ? "danger" : "warning"}/></td>
            <td>{copy[localizedStates[order.order_status]]}</td>
            <td>{copy[localizedStates[order.fulfillment_status]]}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </AdminCard>;
}

function Attention({ queues, copy, format }: { queues: Queue[]; copy: DashboardCopy; format: ReturnType<typeof formats> }) {
  const active = queues.filter(queue => queue.count == null || queue.count.value > 0);
  return <AdminCard className={styles.analyticsCard}>
    <div className={styles.panelHead}><div><h2>{copy.attention}</h2><p>{copy.current}</p></div></div>
    {!active.length ? <p>{copy.clear}</p> : <ul className={styles.queues}>
      {active.map(queue => <li key={queue.label}><span>{queue.label}</span><AdminStatusBadge
        label={queue.count ? format.bounded(queue.count) : copy.unavailable}
        variant={queue.count ? (queue.failed ? "danger" : "warning") : "neutral"} dot={false}/>
        {queue.href && <Link href={queue.href} prefetch={false} className={styles.textAction}>{copy.module}</Link>}</li>)}
    </ul>}
  </AdminCard>;
}

export function SingleQrDashboard({ ur, scopes, canReadDirectory }: { ur: boolean; scopes: Scope[]; canReadDirectory: boolean }) {
  const search = useSearchParams();
  const period = dashboardPeriods.find(value => search.get("period") === value) ?? "30d";
  const [refresh, setRefresh] = useState(0);
  const [load, setLoad] = useState<Load>();
  const [directory, setDirectory] = useState<{ refresh: number; count?: BoundedCount }>();
  const copy = dashboardCopy[ur ? "ur" : "en"];
  const format = formats(ur);
  const data = load?.period === period ? load.data : undefined;
  const loading = scopes.length > 0 && (load?.period !== period || load?.refresh !== refresh);
  const error = !loading && load?.period === period ? load.error : undefined;

  useEffect(() => {
    if (!scopes.length) return;
    const abort = new AbortController();
    fetch("/admin/dashboard/single-qr?period=" + period, { cache: "no-store", signal: AbortSignal.any([abort.signal, AbortSignal.timeout(25000)]) })
      .then(async response => {
        if (!response.ok) {
          const error = response.status === 401 || response.status === 403 ? "restricted" :
            response.status === 404 || response.status === 503 ? "disabled" : "failed";
          if (!abort.signal.aborted) setLoad(previous => ({ period, refresh, error,
            data: error !== "restricted" && previous?.period === period ? previous.data : undefined }));
          return;
        }
        const data = parseSingleQrDashboard(await response.json(), period, scopes);
        if (!abort.signal.aborted) setLoad({ period, refresh, data });
      })
      .catch(() => {
        if (!abort.signal.aborted) setLoad(previous => ({ period, refresh, error: "failed",
          data: previous?.period === period ? previous.data : undefined }));
      });
    return () => abort.abort();
  }, [period, refresh, scopes]);

  useEffect(() => {
    if (!canReadDirectory) return;
    const abort = new AbortController();
    directoryCount({ user_id: null, email_verified: null, provider_access: null }, abort.signal)
      .then(data => { if (!abort.signal.aborted) setDirectory({ refresh, count: data.count }); })
      .catch(() => { if (!abort.signal.aborted) setDirectory({ refresh }); });
    return () => abort.abort();
  }, [canReadDirectory, refresh]);

  function changePeriod(value: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("period", value);
    window.history.replaceState(null, "", url);
  }

  const primary: Metric[] = [], secondary: Metric[] = [], queues: Queue[] = [];
  const current = copy.current, historical = copy.selectedPeriod;
  const metric = (label: string, value: BoundedCount | null | undefined, icon: AdminIconName, href?: string): Metric =>
    ({ label, value: value ? format.bounded(value) : copy.unavailable, icon, note: current, href, unavailable: !value });
  const finance = data?.finance, production = data?.production;
  if (data && scopes.includes("sales")) primary.push({ label: copy.orderCount, value: data.sales ?
    format.number(data.sales.orders) : copy.unavailable, icon: "shopping-cart", note: historical, href: "/admin/orders", unavailable: !data.sales });
  if (data && scopes.includes("finance")) {
    primary.push({ label: copy.collections, value: finance ? format.money(finance.verified_amount) : copy.unavailable, icon: "credit-card", note: historical, unavailable: !finance });
    primary.push(metric(copy.paymentReview, finance?.awaiting_review, "credit-card", "/admin/payments"));
    queues.push({ label: copy.paymentReview, count: finance?.awaiting_review, href: "/admin/payments" });
  }
  if (data && scopes.includes("production")) {
    primary.push(metric(copy.dispatch, production?.eligible_for_dispatch, "truck"));
    if (primary.length < 4) primary.push(metric(copy.activePrints, production?.active_prints, "printer", "/admin/print-jobs"));
    else secondary.push(metric(copy.activePrints, production?.active_prints, "printer", "/admin/print-jobs"));
    secondary.push(metric(copy.delivered, production?.delivered, "check-circle-2"), metric(copy.dispatched, production?.dispatched, "truck"));
    queues.push({ label: copy.failedPrints, count: production?.failed_prints, href: "/admin/print-jobs", failed: true },
      { label: copy.pendingQA, count: production?.awaiting_qa, href: "/admin/print-jobs" },
      { label: copy.dispatch, count: production?.eligible_for_dispatch });
    if (production?.awaiting_generation) queues.push({ label: ur ? "پی ڈی ایف تیاری کا انتظار" : "Awaiting PDF generation",
      count: production.awaiting_generation, href: "/admin/print-jobs" });
    if (production?.generation_blocked) queues.push({ label: ur ? "پی ڈی ایف تیاری میں رکاوٹ" : "PDF generation blocked",
      count: production.generation_blocked, href: "/admin/print-jobs" });
  }
  if (data?.sales) {
    secondary.push({ label: copy.identities, value: format.number(data.sales.breakdown.reduce((total, row) => total + row.identities, 0)), icon: "qr-code", note: copy.paidCohort });
    secondary.push({ label: copy.copies, value: format.number(data.sales.breakdown.reduce((total, row) => total + row.copies, 0)), icon: "package", note: copy.paidCohort });
  }
  if (canReadDirectory) secondary.push(metric(copy.registrations, directory?.refresh === refresh ? directory.count : undefined, "users", "/admin/users"));

  return <div className={styles.dashboard}>
    <AdminPageHeader title={copy.title} description={copy.subtitle} actions={<>
      {scopes.length > 0 && <label className={styles.period}>{copy.period}
        <select value={period} onChange={event => changePeriod(event.target.value)}>
          {dashboardPeriods.map(period => <option key={period} value={period}>{copy[period]}</option>)}
        </select>
      </label>}
      {(scopes.length > 0 || canReadDirectory) && <AdminButton variant="outline" onClick={() => setRefresh(value => value + 1)}
        loading={loading && Boolean(data)}><AdminIcon name="refresh-cw"/>{loading && data ? copy.refreshing : copy.refresh}</AdminButton>}
    </>}/>
    {Boolean(scopes.length) && <div className={styles.reporting} role="status">
      <span>{copy.zone}</span>{loading && !data && <SafeReturnLoader variant="inline" ur={ur} message={copy.loading}/>}
      {data && <span>{copy.asOf} <time dateTime={data.as_of}>{format.full(data.as_of)}</time></span>}
    </div>}
    {error && <div className={styles.notice} role="alert"><AdminIcon name="alert-circle"/><span>{copy[error]} {data && copy.stale}</span></div>}
    {!scopes.length && !canReadDirectory && <AdminCard className={styles.analyticsCard}><p>{copy.restricted}</p></AdminCard>}
    {loading && !data && <div className={styles.skeleton} aria-hidden="true">
      <div className={styles.metricGrid}>{Array.from({ length: scopes.includes("finance") && scopes.includes("production") ? 4 : 3 }, (_, index) => <span key={index}/>)}</div>
      <span className={styles.chartSkeleton}/>
    </div>}
    <MetricGrid metrics={primary}/>
    {data && <div className={styles.analyticsGrid}>
      {(scopes.includes("sales") || scopes.includes("finance")) && <Activity data={data} copy={copy} format={format}/> }
      {scopes.includes("sales") && <Breakdown breakdown={data.sales?.breakdown} copy={copy} format={format}/>}
    </div>}
    <MetricGrid metrics={secondary} secondary/>
    {data && <div className={styles.recordsGrid}>
      {scopes.includes("recent") && <RecentOrders data={data} copy={copy} format={format}/>}
      {queues.length > 0 && <Attention queues={queues} copy={copy} format={format}/>}
    </div>}
  </div>;
}
