import type { StaffSecurityState } from "./auth/staff-contract";

export const dashboardPeriods = ["today", "7d", "30d", "90d"] as const;
export type DashboardPeriod = typeof dashboardPeriods[number];
const groups = ["sales", "recent", "finance", "production"] as const;
type Group = typeof groups[number];

export type BoundedCount = { value: number; is_exact: boolean };
type RecentOrder = {
  order_id: string;
  order_number: string;
  placed_at: string;
  total_amount: string;
  order_status: string;
  payment_status: string;
  fulfillment_status: string;
};

export type SingleQrDashboardData = {
  period: DashboardPeriod;
  timezone: "Asia/Karachi";
  bucket_unit: "hour" | "day";
  range_start: string;
  range_end: string;
  as_of: string;
  unavailable: Group[];
  sales?: {
    orders: number;
    activity: { bucket: string; count: number }[];
    breakdown: { purpose: "lost" | "ice"; identities: number; copies: number }[];
  };
  recent?: { items: RecentOrder[] };
  finance?: {
    verified_amount: string;
    awaiting_review: BoundedCount;
    collections: { bucket: string; amount: string }[];
  };
  production?: {
    active_prints: BoundedCount;
    failed_prints: BoundedCount;
    awaiting_qa: BoundedCount;
    eligible_for_dispatch: BoundedCount | null;
    dispatched: BoundedCount;
    delivered: BoundedCount;
    awaiting_generation?: BoundedCount;
    generation_blocked?: BoundedCount;
  };
};

export function dashboardGroups(staff: StaffSecurityState): Group[] {
  if (!staff.mfa_verified) return [];
  const allowed: Group[] = [];
  const orders = staff.capabilities.includes("orders.read");
  if (orders && staff.roles.some(role => role === "operations" || role === "finance")) allowed.push("sales", "recent");
  if (staff.roles.includes("finance") && staff.capabilities.includes("payments.review")) allowed.push("finance");
  if (staff.roles.includes("operations") && staff.capabilities.includes("printing.manage") &&
    staff.capabilities.includes("fulfillment.manage")) allowed.push("production");
  return allowed;
}

export function dashboardPeriod(params: URLSearchParams): DashboardPeriod {
  if (params.size === 0) return "30d";
  const choice = params.get("period");
  if (params.size === 1 && dashboardPeriods.some(period => period === choice)) return choice as DashboardPeriod;
  throw new Error("Invalid dashboard period");
}

function invalid(): never {
  throw new Error("Invalid dashboard response");
}

function object(value: unknown, keys: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const item = value as Record<string, unknown>;
  if (keys.some(key => !Object.hasOwn(item, key)) ||
    Object.keys(item).some(key => !keys.includes(key) && !optional.includes(key))) return invalid();
  return item;
}

function list(value: unknown, max: number): unknown[] {
  return Array.isArray(value) && value.length <= max ? value : invalid();
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
}

function bounded(value: unknown): BoundedCount {
  const entry = object(value, ["value", "is_exact"]);
  const number = count(entry.value);
  if (number > 1000 || entry.is_exact !== (number < 1000)) return invalid();
  return { value: number, is_exact: number < 1000 };
}

function string(value: unknown, pattern: RegExp): string {
  return typeof value === "string" && pattern.test(value) ? value : invalid();
}

const datePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const amount = (value: unknown) => string(value, /^[0-9]{1,22}\.[0-9]{2}$/);
const date = (value: unknown) => {
  const stamp = string(value, datePattern);
  return Number.isFinite(Date.parse(stamp)) ? stamp : invalid();
};

function recent(value: unknown): NonNullable<SingleQrDashboardData["recent"]> {
  const items = list(object(value, ["items"]).items, 6).map(raw => {
    const row = object(raw, ["order_id", "order_number", "placed_at", "total_amount", "order_status", "payment_status", "fulfillment_status"]);
    return {
      order_id: string(row.order_id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i),
      order_number: string(row.order_number, /^[^\x00-\x1f\x7f]{1,40}$/u),
      placed_at: date(row.placed_at),
      total_amount: amount(row.total_amount),
      order_status: string(row.order_status, /^(placed|processing|fulfilled|cancelled)$/),
      payment_status: string(row.payment_status, /^(awaiting_transfer|proof_submitted|under_review|verified|rejected|refunded)$/),
      fulfillment_status: string(row.fulfillment_status, /^(unallocated|allocated|packed|dispatched|delivered|exception)$/),
    };
  });
  if (new Set(items.map(item => item.order_id)).size !== items.length) return invalid();
  return { items };
}

export function parseSingleQrDashboard(value: unknown, expected: DashboardPeriod, allowed: readonly Group[]): SingleQrDashboardData {
  const data = object(value, ["period", "timezone", "bucket_unit", "range_start", "range_end", "as_of", "unavailable"], groups);
  const bucket = expected === "today" ? "hour" : "day";
  if (data.period !== expected || data.timezone !== "Asia/Karachi" || data.bucket_unit !== bucket) return invalid();
  const start = date(data.range_start), end = date(data.range_end), asOf = date(data.as_of);
  const startTime = Date.parse(start), endTime = Date.parse(end), stride = bucket === "hour" ? 3600000 : 86400000;
  const expectedBuckets = Math.ceil((endTime - startTime) / stride);
  if (asOf !== end || expectedBuckets < 1 || expectedBuckets > (expected === "today" ? 24 : Number(expected.slice(0, -1)))) return invalid();
  const unavailable = list(data.unavailable, 4).map(value => {
    if (!allowed.includes(value as Group) || Object.hasOwn(data, value as Group)) return invalid();
    return value as Group;
  });
  if (new Set(unavailable).size !== unavailable.length || groups.some(group => Object.hasOwn(data, group) && !allowed.includes(group))) return invalid();
  const result: SingleQrDashboardData = {
    period: expected, timezone: "Asia/Karachi", bucket_unit: bucket,
    range_start: start, range_end: end, as_of: asOf, unavailable,
  };
  function series<T>(value: unknown, name: string, parse: (value: unknown) => T) {
    const items = list(value, 90).map((raw, index) => {
      const point = object(raw, ["bucket", name]);
      const timestamp = date(point.bucket);
      if (Date.parse(timestamp) !== startTime + stride * index) return invalid();
      return { bucket: timestamp, value: parse(point[name]) };
    });
    if (items.length !== expectedBuckets) return invalid();
    return items;
  }
  if (data.sales !== undefined) {
    const group = object(data.sales, ["orders", "activity", "breakdown"]);
    const activity = series(group.activity, "count", count).map(point => ({ bucket: point.bucket, count: point.value }));
    const orders = count(group.orders);
    if (activity.reduce((sum, point) => sum + point.count, 0) !== orders) return invalid();
    const breakdown = list(group.breakdown, 2).map(raw => {
      const item = object(raw, ["purpose", "identities", "copies"]);
      if (item.purpose !== "lost" && item.purpose !== "ice") return invalid();
      const identities = count(item.identities), copies = count(item.copies);
      if (copies < identities) return invalid();
      return { purpose: item.purpose as "lost" | "ice", identities, copies };
    });
    if (new Set(breakdown.map(row => row.purpose)).size !== breakdown.length) return invalid();
    result.sales = { orders, activity, breakdown };
  }
  if (data.recent !== undefined) result.recent = recent(data.recent);
  if (data.finance !== undefined) {
    const group = object(data.finance, ["verified_amount", "awaiting_review", "collections"]);
    const collections = series(group.collections, "amount", amount).map(point => ({ bucket: point.bucket, amount: point.value }));
    const verified_amount = amount(group.verified_amount);
    const minor = (value: string) => BigInt(value.replace(".", ""));
    if (collections.reduce((sum, point) => sum + minor(point.amount), BigInt(0)) !== minor(verified_amount)) return invalid();
    result.finance = { verified_amount, awaiting_review: bounded(group.awaiting_review), collections };
  }
  if (data.production !== undefined) {
    const group = object(data.production, ["active_prints", "failed_prints", "awaiting_qa", "eligible_for_dispatch", "dispatched", "delivered"],
      ["awaiting_generation", "generation_blocked"]);
    result.production = {
      active_prints: bounded(group.active_prints), failed_prints: bounded(group.failed_prints),
      awaiting_qa: bounded(group.awaiting_qa), eligible_for_dispatch: group.eligible_for_dispatch === null ? null : bounded(group.eligible_for_dispatch),
      dispatched: bounded(group.dispatched), delivered: bounded(group.delivered),
      ...(group.awaiting_generation == null ? {} : { awaiting_generation: bounded(group.awaiting_generation) }),
      ...(group.generation_blocked == null ? {} : { generation_blocked: bounded(group.generation_blocked) }),
    };
  }
  return result;
}
