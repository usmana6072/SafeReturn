"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { dashboardPeriods, type DashboardPeriod } from "../lib/admin-single-qr-dashboard";
import { minorUnits, parseReport, reportChange, reportQuery, type Report, type ReportGroup, type ReportRank } from "../lib/admin-single-qr-reports";
import { AdminButton, AdminCard, AdminEmptyState, AdminLoading, AdminPageContainer, AdminPageHeader } from "./admin-ui";
import { ManagementMetrics, ManagementTable } from "./admin-management";
import management from "./admin-management.module.css";
import styles from "./admin-reports.module.css";

type Translate = (en: string, ur: string) => string;
type View = "overview" | ReportGroup;
const periodLabels = {
  today: ["Today", "آج"], "7d": ["Last 7 days", "گزشتہ 7 دن"],
  "30d": ["Last 30 days", "گزشتہ 30 دن"], "90d": ["Last 90 days", "گزشتہ 90 دن"],
} as const;
const viewLabels = {
  overview: ["Overview", "جائزہ"], sales: ["Sales", "فروخت"], finance: ["Finance", "مالیات"],
  products: ["Products", "مصنوعات"], fulfillment: ["Fulfillment", "تکمیل"],
} as const;
const formatters = {
  date: new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", month: "short", day: "numeric" }),
  hour: new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  full: new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }),
};
const number = new Intl.NumberFormat("en-PK");

function pkr(amount: string) {
  const [whole, cents] = amount.split(".");
  return `PKR ${number.format(BigInt(whole))}.${cents}`;
}

function Rows({ columns, rows, label }: { columns: string[]; rows: { key: string; cells: ReactNode[] }[]; label: string }) {
  return <ManagementTable columns={columns} label={label}>
    {rows.map(row => <tr role="row" key={row.key}>
      {row.cells.map((cell, index) => <td role="cell" key={columns[index]} data-label={columns[index]}>{cell}</td>)}
    </tr>)}
  </ManagementTable>;
}

function Chart({ title, unit, points, grain, t }: {
  title: string; unit: string; points: { bucket: string; magnitude: number; label: string; extra?: string }[];
  grain: Report["bucketUnit"]; t: Translate;
}) {
  const date = grain === "hour" ? formatters.hour : formatters.date;
  const tick = (value: string) => date.format(new Date(value));
  const peak = points.reduce<typeof points[number] | null>((best, point) => !best || point.magnitude > best.magnitude ? point : best, null);
  const hasExtra = points.some(point => point.extra !== undefined);
  return <AdminCard className={styles.section}>
    <h2>{title}</h2>
    {peak && peak.magnitude > 0 ? <div className={styles.chart} dir="ltr" aria-hidden="true">
      <div className={styles.axis}><span>{peak.label}</span><span>0</span></div>
      <div className={styles.bars}>{points.map(point => <span className={styles.bar} key={point.bucket}
        title={`${tick(point.bucket)} · ${point.label}`} style={{ height: point.magnitude / peak.magnitude * 100 + "%" }}/>)}</div>
      <div className={styles.ticks}><span>{tick(points[0].bucket)}</span><span>{tick(points[Math.floor(points.length / 2)].bucket)}</span>
        <span>{tick(points[points.length - 1].bucket)}</span></div>
    </div> : <p className={styles.hint}>{t("Zero recorded for this period.", "اس مدت میں صفر ریکارڈ ہوا۔")}</p>}
    <details className={styles.data}>
      <summary>{t("View chart data", "چارٹ کے اعداد دیکھیں")}</summary>
      <Rows label={title} columns={[t("Bucket start (Karachi)", "وقفے کا آغاز (کراچی)"), unit, ...(hasExtra ? [t("Paid orders", "ادا شدہ آرڈر")] : [])]}
        rows={points.map(point => ({ key: point.bucket, cells: [
          <bdi key="bucket">{formatters.full.format(new Date(point.bucket))}</bdi>, <bdi key="value">{point.label}</bdi>,
          ...(hasExtra ? [<bdi key="extra">{point.extra}</bdi>] : []),
        ] }))}/>
    </details>
  </AdminCard>;
}

function Comparison({ current, previous, label, currentText, previousText, t }: {
  current: bigint; previous: bigint; label: string; currentText: string; previousText: string; t: Translate;
}) {
  return <AdminCard className={styles.section}>
    <h2>{label}</h2>
    <dl className={styles.comparison}>
      <div><dt>{t("Selected period", "منتخب مدت")}</dt><dd><bdi>{currentText}</bdi></dd></div>
      <div><dt>{t("Previous comparable period", "پچھلی مماثل مدت")}</dt><dd><bdi>{previousText}</bdi></dd></div>
      <div><dt>{t("Change", "تبدیلی")}</dt><dd><bdi>{reportChange(current, previous) ??
        t("Previous value is zero", "پچھلی قدر صفر ہے")}</bdi></dd></div>
    </dl>
  </AdminCard>;
}

function Purpose({ value, t }: { value: "lost" | "ice"; t: Translate }) {
  return <span className={styles.purpose} data-ice={value === "ice"}>{value === "lost"
    ? t("Lost & Found", "گم شدہ اشیا") : t("Emergency ICE", "ہنگامی رابطہ ICE")}</span>;
}

function Sales({ data, grain, t }: { data: NonNullable<Report["sales"]>; grain: Report["bucketUnit"]; t: Translate }) {
  const purposeTitle = t("QR purpose in verified orders", "تصدیق شدہ آرڈرز میں QR کا مقصد");
  const identities = data.purposes.reduce((sum, row) => sum + row.identities, 0);
  const copies = data.purposes.reduce((sum, row) => sum + row.copies, 0);
  return <>
    <Comparison label={t("Orders placed", "درج شدہ آرڈر")} t={t} current={BigInt(data.orders)} previous={BigInt(data.previousOrders)}
      currentText={number.format(data.orders)} previousText={number.format(data.previousOrders)}/>
    <Chart title={t("Order placement over time", "وقت کے مطابق درج شدہ آرڈر")} unit={t("Orders", "آرڈر")} grain={grain} t={t}
      points={data.activity.map(row => ({ bucket: row.bucket, magnitude: row.count, label: number.format(row.count) }))}/>
    <AdminCard className={styles.section}>
      <h2>{purposeTitle}</h2>
      <p className={styles.hint}>{t("Mixed-purpose orders can appear in both purpose rows. Identities and copies use verified orders placed in the selected period.",
        "دونوں مقاصد والے آرڈر دونوں قطاروں میں آ سکتے ہیں۔ شناختیں اور اسٹیکر منتخب مدت میں درج تصدیق شدہ آرڈرز سے ہیں۔")}</p>
      <Rows label={purposeTitle} columns={[t("Purpose", "مقصد"), t("Orders with purpose", "اس مقصد کے آرڈر"), t("Identities", "شناختیں"), t("Physical copies", "طباعت شدہ اسٹیکروں کی تعداد")]}
        rows={(["lost","ice"] as const).map(purpose => {
          const row = data.purposes.find(entry => entry.purpose === purpose);
          return { key: purpose, cells: [<Purpose key="purpose" value={purpose} t={t}/>, number.format(row?.orders ?? 0),
            `${number.format(row?.identities ?? 0)} / ${number.format(identities)}`, `${number.format(row?.copies ?? 0)} / ${number.format(copies)}`] };
        })}/>
    </AdminCard>
  </>;
}

function Finance({ data, grain, t }: { data: NonNullable<Report["finance"]>; grain: Report["bucketUnit"]; t: Translate }) {
  return <>
    <ManagementMetrics items={[
      { label: t("Gross verified collections", "کل تصدیق شدہ وصولیاں"), value: pkr(data.amount) },
      { label: t("Distinct paid orders", "منفرد ادا شدہ آرڈر"), value: number.format(data.paidOrders) },
      { label: t("Average per paid order", "فی ادا شدہ آرڈر اوسط"), value: data.average === null ? "—" : pkr(data.average) },
    ]}/>
    <p className={styles.hint}>{t("PKR gross order amounts are counted by verification time. The figures include shipping and any adjustments already recorded in the order total.",
      "PKR میں آرڈر کی مجموعی رقم تصدیق کے وقت کے مطابق شمار ہوتی ہے۔ ترسیل اور پہلے سے درج ایڈجسٹمنٹ کل رقم میں شامل ہیں۔")}</p>
    <AdminCard className={styles.section}>
      <h2>{t("Recorded order amounts", "آرڈر کی درج شدہ رقوم")}</h2>
      <dl className={styles.comparison}>{[
        [t("Merchandise subtotal", "مصنوعات کا ذیلی مجموعہ"), data.subtotal],
        [t("Shipping", "ترسیل"), data.shipping], [t("Recorded tax", "درج شدہ ٹیکس"), data.tax],
        [t("Recorded discounts", "درج شدہ رعایتیں"), data.discount],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{pkr(value)}</bdi></dd></div>)}</dl>
    </AdminCard>
    <Comparison label={t("Verified collections comparison", "تصدیق شدہ وصولیوں کا موازنہ")} t={t}
      current={minorUnits(data.amount)} previous={minorUnits(data.previousAmount)} currentText={pkr(data.amount)} previousText={pkr(data.previousAmount)}/>
    <Chart title={t("Verified collections over time", "وقت کے مطابق تصدیق شدہ وصولیاں")} unit="PKR" grain={grain} t={t}
      points={data.collections.map(row => ({ bucket: row.bucket, magnitude: Number(row.amount), label: pkr(row.amount), extra: number.format(row.orders) }))}/>
  </>;
}

function Products({ data, finance, rank, setRank, catalog, t }: {
  data: NonNullable<Report["products"]>; finance: boolean; rank: ReportRank; setRank: (rank: ReportRank) => void; catalog: boolean; t: Translate;
}) {
  const title = t("Top products", "نمایاں مصنوعات");
  const variants = t("Top variant and size combinations", "نمایاں قسمیں اور سائز");
  const product = t("Product snapshot", "مصنوعات کا محفوظ نام"), copies = t("Physical copies", "اسٹیکروں کی تعداد");
  const purpose = t("Purpose", "مقصد");
  return <>
    <AdminCard className={styles.section}>
      <div className={management.toolbar}>
        <h2>{title}</h2>
        <label className={management.field}>{t("Rank products by", "درجہ بندی کی بنیاد")}
          <select aria-label={t("Rank products by", "درجہ بندی کی بنیاد")} value={rank} onChange={event => setRank(event.target.value as ReportRank)}>
            <option value="copies">{copies}</option><option value="identities">{t("Identities", "شناختیں")}</option>
          </select>
        </label>
      </div>
      <p className={styles.hint}>{t("Up to 20 groups from verified orders by placement date. Values and labels use purchase snapshots, including archived products.",
        "تصدیق شدہ آرڈرز کی تاریخ سے زیادہ سے زیادہ 20 گروپ۔ محفوظ خریداری کی تفصیل میں پرانی مصنوعات بھی شامل ہیں۔")}</p>
      {data.products.length ? <Rows label={title} columns={[product, purpose, t("Orders", "آرڈر"), t("Identities", "شناختیں"), copies,
        ...(finance ? [t("Merchandise (PKR)", "مصنوعات کی رقم (PKR)")] : [])]}
        rows={data.products.map(row => ({ key: row.id + row.purpose, cells: [
          catalog ? <Link className={management.link} key="product" prefetch={false} href={"/admin/products/" + row.id}>{row.label}</Link> : row.label,
          <Purpose key="purpose" value={row.purpose} t={t}/>, number.format(row.orders), number.format(row.identities), number.format(row.copies),
          ...(finance ? [<bdi key="value">{row.merchandise ? pkr(row.merchandise) : "—"}</bdi>] : []),
        ] }))}/> : <p>{t("No qualifying products in this period.", "اس مدت میں اہل مصنوعات موجود نہیں۔")}</p>}
    </AdminCard>
    <AdminCard className={styles.section}>
      <h2>{variants}</h2>
      <p className={styles.hint}>{t("Up to 20 combinations ranked by copies, using the recorded size in millimeters.", "زیادہ سے زیادہ 20 گروپ، تعداد کے لحاظ سے، محفوظ سائز ملی میٹر میں۔")}</p>
      {data.variants.length ? <Rows label={variants} columns={[t("Variant snapshot", "قسم کا محفوظ نام"), purpose, t("Size (mm)", "سائز (ملی میٹر)"), copies]}
        rows={data.variants.map(row => ({ key: row.id + row.purpose + row.mm, cells: [
          row.label, <Purpose key="purpose" value={row.purpose} t={t}/>, <bdi key="size">{row.mm}</bdi>, number.format(row.copies),
        ] }))}/> : <p>{t("No recorded sizes in this period.", "اس مدت میں کوئی محفوظ سائز موجود نہیں۔")}</p>}
    </AdminCard>
  </>;
}

export function AdminReports({ ur, groups, destinations }: { ur: boolean; groups: ReportGroup[]; destinations: string[] }) {
  const search = useSearchParams();
  const t: Translate = (en, translation) => ur ? translation : en;
  const views: View[] = ["overview", ...(["sales", "finance", "products", "fulfillment"] as const).filter(name => groups.includes(name))];
  const requested = search.get("view");
  const view = views.find(name => name === requested) ?? "overview";
  const params = new URLSearchParams(search.toString());
  params.delete("view");
  let selected;
  try { selected = reportQuery(params); } catch { selected = null; }
  const period = selected?.period, rank = selected?.rank;
  const [revision, setRevision] = useState(0);
  const [read, setRead] = useState<{ key: string; data?: Report; error?: "denied" | "unavailable" }>();
  const requestKey = period && rank ? `${period}:${rank}:${revision}:${groups.join(",")}` : "";
  useEffect(() => {
    if (!period || !rank) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ period, rank });
    void (async () => {
      try {
        const response = await fetch("/admin/reports/api?" + query, {
          cache: "no-store", redirect: "error", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        const result = response.ok
          ? { data: parseReport(await response.json(), { period, rank }, groups) }
          : { error: response.status === 401 || response.status === 403 ? "denied" as const : "unavailable" as const };
        if (!controller.signal.aborted) setRead({ key: requestKey, ...result });
      } catch {
        if (!controller.signal.aborted) setRead({ key: requestKey, error: "unavailable" });
      }
    })();
    return () => controller.abort();
  }, [period, rank, requestKey, groups]);

  function setParams(nextPeriod: DashboardPeriod, nextRank: ReportRank, nextView: View) {
    const query = new URLSearchParams({ period: nextPeriod, rank: nextRank });
    if (nextView !== "overview") query.set("view", nextView);
    window.history.pushState(null, "", "/admin/reports?" + query);
  }

  const current = read?.key === requestKey ? read : null;
  const data = current?.data;
  const shown = view === "overview" ? groups : [view];
  const relevantLinks = [[
    "sales", "/admin/orders", t("Open Orders", "آرڈر کھولیں"),
  ], ["finance", "/admin/payments", t("Open Payments", "ادائیگیاں کھولیں")],
    ["fulfillment", "/admin/shipments", t("Open Shipments", "ترسیلات کھولیں")],
    ["products", "/admin/products", t("Open Products", "مصنوعات کھولیں")]] as const;
  return <AdminPageContainer>
    <AdminPageHeader title={t("Reports & Analytics", "رپورٹس اور تجزیات")}
      description={t("Historical sales, verified collections and fulfillment for single QR orders.", "سنگل QR آرڈرز کی تاریخی فروخت، تصدیق شدہ وصولیاں اور تکمیل۔")}/>
    {!period || !rank ? <AdminEmptyState ur={ur} kind="failed" title={t("Invalid report filters", "رپورٹ کے فلٹر غلط ہیں")}
      action={<AdminButton onClick={() => setParams("30d", "copies", "overview")}>{t("Reset filters", "فلٹر بحال کریں")}</AdminButton>}/> : <>
      <AdminCard className={styles.section}>
        <div className={management.toolbar}>
          <label className={management.field}>{t("Reporting period", "رپورٹ کی مدت")}
            <select aria-label={t("Reporting period", "رپورٹ کی مدت")} value={period}
              onChange={event => setParams(event.target.value as DashboardPeriod, rank, view)}>
              {dashboardPeriods.map(key => <option key={key} value={key}>{periodLabels[key][ur ? 1 : 0]}</option>)}
            </select>
          </label>
          <AdminButton variant="outline" disabled={!current} onClick={() => setRevision(value => value + 1)}>{t("Refresh report", "رپورٹ تازہ کریں")}</AdminButton>
        </div>
        <p className={styles.hint}>{t("Asia/Karachi · Local calendar dates through the observation time.", "ایشیا/کراچی · مقامی تاریخیں، مشاہدے کے وقت تک۔")}</p>
        {data && <p className={styles.hint}>
          {t("Selected", "منتخب")} <bdi>{formatters.full.formatRange(new Date(data.start), new Date(data.asOf))}</bdi>
          {" · "}{t("Comparison", "موازنہ")} <bdi>{formatters.full.formatRange(new Date(data.previousStart), new Date(data.previousEnd))}</bdi>
        </p>}
        {data && <div className={styles.actions}>
          {(["sales", "finance"] as const).filter(kind => shown.includes(kind) && data[kind]).map(kind =>
            <a className={management.link} key={kind} href={`/admin/reports/api?period=${period}&rank=${rank}&export=${kind}`}
              download>{kind === "sales" ? t("Export sales CSV", "فروخت کی CSV برآمد کریں") : t("Export finance CSV", "مالیات کی CSV برآمد کریں")}</a>)}
        </div>}
      </AdminCard>
      <nav className={styles.views} aria-label={t("Report views", "رپورٹ کے حصے")}>
        {views.map(name => <AdminButton key={name} variant={view === name ? "primary" : "ghost"} aria-pressed={view === name}
          onClick={() => { if (view !== name) setParams(period, rank, name); }}>{viewLabels[name][ur ? 1 : 0]}</AdminButton>)}
      </nav>
      {!current ? <AdminLoading ur={ur}/> : current.error ? <AdminEmptyState ur={ur} kind={current.error === "denied" ? "denied" : "unavailable"}
        title={t(current.error === "denied" ? "Report access denied" : "Report unavailable",
          current.error === "denied" ? "رپورٹ تک رسائی مسترد ہوئی" : "رپورٹ دستیاب نہیں")}/> : data && <>
        {shown.filter(name => data.unavailable.includes(name)).map(name => <AdminEmptyState key={name} ur={ur} kind="unavailable"
          title={viewLabels[name][ur ? 1 : 0]} description={t("This report section is temporarily unavailable.", "رپورٹ کا یہ حصہ عارضی طور پر دستیاب نہیں۔")}/>)}
        {data.sales && shown.includes("sales") && <Sales data={data.sales} grain={data.bucketUnit} t={t}/>}
        {data.finance && shown.includes("finance") && <Finance data={data.finance} grain={data.bucketUnit} t={t}/>}
        {data.products && shown.includes("products") && <Products data={data.products} finance={groups.includes("finance")} rank={rank}
          setRank={value => setParams(period, value, view)} catalog={destinations.includes("/admin/products")} t={t}/>}
        {data.fulfillment && shown.includes("fulfillment") && <AdminCard className={styles.section}>
          <h2>{t("Recorded shipment events", "ترسیل کے درج شدہ واقعات")}</h2>
          <ManagementMetrics items={[
            { label: t("Distinct orders dispatched", "روانہ کیے گئے منفرد آرڈر"), value: number.format(data.fulfillment.dispatched) },
            { label: t("Distinct orders delivered", "پہنچائے گئے منفرد آرڈر"), value: number.format(data.fulfillment.delivered) },
          ]}/>
          <p className={styles.hint}>{t("Counts use recorded dispatch and delivery times. An order can have both events in the selected period.",
            "گنتی روانگی اور پہنچنے کے درج شدہ وقت سے ہے۔ ایک آرڈر کے دونوں واقعات منتخب مدت میں ہو سکتے ہیں۔")}</p>
        </AdminCard>}
        <div className={styles.actions}>
          {relevantLinks.filter(([group, href]) => shown.includes(group) && destinations.includes(href)).map(([, href, label]) =>
            <Link key={href} className={management.link} prefetch={false} href={href}>{label}</Link>)}
        </div>
      </>}
    </>}
  </AdminPageContainer>;
}
