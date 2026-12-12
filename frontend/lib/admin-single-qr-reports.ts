import { dashboardGroups, dashboardPeriod, type DashboardPeriod } from "./admin-single-qr-dashboard";
import type { StaffSecurityState } from "./auth/staff-contract";

const names = ["sales", "finance", "products", "fulfillment"] as const;
export type ReportGroup = typeof names[number];
export type ReportRank = "copies" | "identities";
export type ReportQuery = { period: DashboardPeriod; rank: ReportRank };

export function reportGroups(staff: StaffSecurityState): ReportGroup[] {
  const dashboard = dashboardGroups(staff);
  const groups: ReportGroup[] = [];
  if (dashboard.includes("sales")) groups.push("sales", "products");
  if (dashboard.includes("finance")) groups.push("finance");
  if (staff.mfa_verified && staff.roles.includes("operations") && staff.capabilities.includes("fulfillment.manage"))
    groups.push("fulfillment");
  return groups;
}

export function reportQuery(params: URLSearchParams): ReportQuery {
  if ([...params.keys()].some(key => !["period", "rank"].includes(key) || params.getAll(key).length !== 1))
    return invalid();
  const rank = params.get("rank") ?? "copies";
  if (rank !== "copies" && rank !== "identities") return invalid();
  const period = new URLSearchParams(params);
  period.delete("rank");
  return { period: dashboardPeriod(period), rank };
}

export function invalid(): never {
  throw new Error("Invalid report");
}

function record(value: unknown, required: string[], optional: readonly string[] = []): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const row = value as Record<string, unknown>;
  if (required.some(key => !Object.hasOwn(row, key)) ||
      Object.keys(row).some(key => !required.includes(key) && !optional.includes(key))) return invalid();
  return row;
}

function list<T>(value: unknown, limit: number, parse: (raw: unknown, index: number) => T): T[] {
  return Array.isArray(value) && value.length <= limit ? value.map(parse) : invalid();
}

function integer(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
}

function str(value: unknown, pattern: RegExp) {
  return typeof value === "string" && pattern.test(value) ? value : invalid();
}

function stamp(value: unknown) {
  const iso = str(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/);
  if (!Number.isFinite(Date.parse(iso))) return invalid();
  return iso;
}

const money = (value: unknown) => str(value, /^\d{1,22}\.\d{2}$/);
const id = (value: unknown) => str(value, /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i);
const label = (value: unknown) => str(value, /^[^\u0000-\u001f\u007f]{1,120}$/u);
const purpose = (value: unknown): "lost" | "ice" => value === "lost" || value === "ice" ? value : invalid();

export type Report = {
  period: DashboardPeriod;
  rank: ReportRank;
  bucketUnit: "hour" | "day";
  asOf: string;
  start: string;
  previousStart: string;
  previousEnd: string;
  unavailable: ReportGroup[];
  sales?: ReturnType<typeof parseSales>;
  finance?: ReturnType<typeof parseFinance>;
  products?: ReturnType<typeof parseProducts>;
  fulfillment?: { dispatched: number; delivered: number };
};

function parseSales(value: unknown, bucket: (value: unknown, index: number) => string, length: number) {
  const sales = record(value, ["orders", "previous_orders", "activity", "purposes"]);
  const orders = integer(sales.orders);
  const activity = list(sales.activity, length, (raw, index) => {
    const row = record(raw, ["bucket", "count"]);
    return { bucket: bucket(row.bucket, index), count: integer(row.count) };
  });
  const purposes = list(sales.purposes, 2, raw => {
    const row = record(raw, ["purpose", "orders", "identities", "copies"]);
    return { purpose: purpose(row.purpose), orders: integer(row.orders), identities: integer(row.identities), copies: integer(row.copies) };
  });
  if (activity.length !== length || activity.reduce((sum, row) => sum + row.count, 0) !== orders ||
      new Set(purposes.map(row => row.purpose)).size !== purposes.length ||
      purposes.some(row => row.orders > orders || row.identities < row.orders || row.copies < row.identities)) return invalid();
  return { orders, previousOrders: integer(sales.previous_orders), activity, purposes };
}

export function minorUnits(value: string) {
  return BigInt(value.replace(".", ""));
}

function parseFinance(value: unknown, bucket: (value: unknown, index: number) => string, length: number) {
  const finance = record(value, ["amount", "previous_amount", "paid_orders", "previous_paid_orders", "average", "collections",
    "subtotal", "shipping", "tax", "discount"]);
  const amount = money(finance.amount), paidOrders = integer(finance.paid_orders);
  const average = finance.average === null ? null : money(finance.average);
  const subtotal = money(finance.subtotal), shipping = money(finance.shipping);
  const tax = money(finance.tax), discount = money(finance.discount);
  const collections = list(finance.collections, length, (raw, index) => {
    const row = record(raw, ["bucket", "orders", "amount"]);
    return { bucket: bucket(row.bucket, index), orders: integer(row.orders), amount: money(row.amount) };
  });
  if (collections.length !== length || (average === null) !== (paidOrders === 0) ||
      collections.reduce((sum, row) => sum + row.orders, 0) !== paidOrders ||
      collections.reduce((sum, row) => sum + minorUnits(row.amount), BigInt(0)) !== minorUnits(amount) ||
      minorUnits(subtotal) + minorUnits(shipping) + minorUnits(tax) - minorUnits(discount) !== minorUnits(amount) ||
      (average !== null && minorUnits(average) !== (minorUnits(amount) * BigInt(2) + BigInt(paidOrders)) / (BigInt(paidOrders) * BigInt(2))))
    return invalid();
  return { amount, paidOrders, average, subtotal, shipping, tax, discount, collections,
    previousAmount: money(finance.previous_amount), previousPaidOrders: integer(finance.previous_paid_orders) };
}

function parseProducts(value: unknown, finance: boolean) {
  const data = record(value, ["products", "variants"]);
  const products = list(data.products, 20, raw => {
    const row = record(raw, ["id", "label", "purpose", "orders", "identities", "copies", ...(finance ? ["merchandise"] : [])]);
    return {
      id: id(row.id), label: label(row.label), purpose: purpose(row.purpose), orders: integer(row.orders),
      identities: integer(row.identities), copies: integer(row.copies), ...(finance ? { merchandise: money(row.merchandise) } : {}),
    };
  });
  const variants = list(data.variants, 20, raw => {
    const row = record(raw, ["id", "label", "purpose", "mm", "copies"]);
    const mm = str(row.mm, /^\d{1,3}\.\d{2}$/);
    if (Number(mm) < 15 || Number(mm) > 100) return invalid();
    return { id: id(row.id), label: label(row.label), purpose: purpose(row.purpose), mm, copies: integer(row.copies) };
  });
  return { products, variants };
}

export function parseReport(value: unknown, expected: ReportQuery, allowed: readonly ReportGroup[]): Report {
  const data = record(value, ["period", "rank", "timezone", "bucket_unit", "as_of", "range_start", "previous_start", "previous_end", "unavailable"], names);
  const bucketUnit = expected.period === "today" ? "hour" : "day";
  if (data.period !== expected.period || data.rank !== expected.rank || data.timezone !== "Asia/Karachi" || data.bucket_unit !== bucketUnit)
    return invalid();
  const asOf = stamp(data.as_of), start = stamp(data.range_start);
  const previousStart = stamp(data.previous_start), previousEnd = stamp(data.previous_end);
  const day = 86400000;
  const karachiOffset = 5 * 3600000;
  const days = expected.period === "today" ? 1 : Number(expected.period.slice(0, -1));
  const begin = Date.parse(start), end = Date.parse(asOf);
  const expectedStart = Math.floor((end + karachiOffset) / day) * day - karachiOffset - (days - 1) * day;
  if (begin !== expectedStart || end < begin || Date.parse(previousStart) !== begin - days * day ||
      Date.parse(previousEnd) !== end - days * day) return invalid();
  const stride = bucketUnit === "hour" ? 3600000 : day;
  const length = Math.ceil((end - begin) / stride);
  const bucket = (value: unknown, index: number) => {
    const iso = stamp(value);
    return Date.parse(iso) === begin + index * stride ? iso : invalid();
  };
  const unavailable = list(data.unavailable, 4, raw => {
    if (!allowed.includes(raw as ReportGroup) || Object.hasOwn(data, raw as string)) return invalid();
    return raw as ReportGroup;
  });
  if (new Set(unavailable).size !== unavailable.length || names.some(name =>
    allowed.includes(name) !== (Object.hasOwn(data, name) || unavailable.includes(name)))) return invalid();
  const result: Report = { ...expected, bucketUnit, asOf, start, previousStart, previousEnd, unavailable };
  if (data.sales !== undefined) result.sales = parseSales(data.sales, bucket, length);
  if (data.finance !== undefined) result.finance = parseFinance(data.finance, bucket, length);
  if (data.products !== undefined) result.products = parseProducts(data.products, allowed.includes("finance"));
  if (data.fulfillment !== undefined) {
    const row = record(data.fulfillment, ["dispatched", "delivered"]);
    result.fulfillment = { dispatched: integer(row.dispatched), delivered: integer(row.delivered) };
  }
  return result;
}

export function reportChange(current: bigint, previous: bigint) {
  if (previous === BigInt(0)) return null;
  const change = current - previous;
  const absolute = change < BigInt(0) ? -change : change;
  const tenths = (absolute * BigInt(2000) + previous) / (previous * BigInt(2));
  const sign = tenths === BigInt(0) ? "" : change < BigInt(0) ? "−" : "+";
  return `${sign}${tenths / BigInt(10)}.${tenths % BigInt(10)}%`;
}
