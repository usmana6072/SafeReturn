import { expect, test } from "@playwright/test";
import { csvCell, reportCsv } from "../lib/admin-report-csv";
import { minorUnits, parseReport, reportChange, reportGroups, reportQuery } from "../lib/admin-single-qr-reports";
import { adminNavigationSearch } from "../lib/admin-navigation";
import { parseStaffSecurity } from "../lib/auth/staff-contract";

const query = { period: "today", rank: "copies" } as const;
const start = "2026-12-12T19:00:00Z";
const report = {
  ...query, timezone: "Asia/Karachi", bucket_unit: "hour", as_of: "2026-12-12T19:30:00Z",
  range_start: start, previous_start: "2026-12-11T19:00:00Z", previous_end: "2026-12-11T19:30:00Z",
  unavailable: [],
  sales: {
    orders: 1, previous_orders: 0, activity: [{ bucket: start, count: 1 }],
    purposes: [{ purpose: "ice", orders: 1, identities: 1, copies: 2 }, { purpose: "lost", orders: 1, identities: 1, copies: 3 }],
  },
  finance: {
    amount: "10.01", previous_amount: "0.00", paid_orders: 2, previous_paid_orders: 0, average: "5.01",
    subtotal: "8.01", shipping: "2.00", tax: "0.00", discount: "0.00",
    collections: [{ bucket: start, amount: "10.01", orders: 2 }],
  },
};

test("report distinguishes order and payment cohorts, keeps money exact and exports role-scoped buckets", () => {
  const data = parseReport(report, query, ["sales", "finance"]);
  expect(data.sales?.orders).toBe(1);
  expect(data.finance?.paidOrders).toBe(2);
  expect(data.finance?.average).toBe("5.01");
  const csv = reportCsv(data, "finance");
  expect(csv).toContain('"gross_verified_collections_PKR"');
  expect(csv).toContain('"Asia/Karachi"');
  expect(csv).toContain('"10.01"');
  expect(csv).not.toContain("orders_placed");
});

test("zero comparison denominator, exact decimals, negative and rounded changes", () => {
  expect(reportChange(BigInt(0), BigInt(0))).toBeNull();
  expect(reportChange(minorUnits("0.00"), minorUnits("10.01"))).toBe("−100.0%");
  expect(reportChange(minorUnits("625.50"), minorUnits("500.00"))).toBe("+25.1%");
  expect(reportChange(minorUnits("10000000000000000000.00"), minorUnits("10000000000000000000.00"))).toBe("0.0%");
});

test("rejects extra sensitive data, unauthorized groups, wrong totals and incorrect local dates", () => {
  expect(() => parseReport(report, query, ["sales"])).toThrow();
  expect(() => parseReport({ ...report, customer_email: "private.invalid" }, query, ["sales", "finance"])).toThrow();
  expect(() => parseReport({ ...report, range_start: "2026-12-12T00:00:00Z" }, query, ["sales", "finance"])).toThrow();
  expect(() => parseReport({ ...report, finance: { ...report.finance, average: "5.00" } }, query, ["sales", "finance"])).toThrow();
  expect(() => parseReport({ ...report, finance: { ...report.finance, shipping: "9.00" } }, query, ["sales", "finance"])).toThrow();
  const { finance: _finance, ...partial } = report;
  expect(parseReport({ ...partial, unavailable: ["finance"] }, query, ["sales", "finance"]).finance).toBeUndefined();
});

test("configuration validates selectors and the CSV encoder quotes formulas, delimiters and Urdu", () => {
  expect(reportQuery(new URLSearchParams("period=7d&rank=identities"))).toEqual({ period: "7d", rank: "identities" });
  for (const value of ["period=7d&period=30d", "period=366d", "rank=margin", "start=2026-01-01"])
    expect(() => reportQuery(new URLSearchParams(value))).toThrow();
  expect(csvCell(" =1+2")).toBe("\"' =1+2\"");
  expect(csvCell("@SUM(A1)")).toBe("\"'@SUM(A1)\"");
  expect(csvCell('اردو,"مثال"\nدوسری سطر')).toBe('"اردو,""مثال""\nدوسری سطر"');
});

test("a 90-day aggregate has at most 90 CSV data rows", () => {
  const day = 86400000;
  const begin = Date.parse(start) - 89 * day;
  const window = {
    period: "90d", rank: "copies", timezone: "Asia/Karachi", bucket_unit: "day",
    as_of: report.as_of, range_start: new Date(begin).toISOString(), unavailable: [],
    previous_start: new Date(begin - 90 * day).toISOString(),
    previous_end: new Date(Date.parse(report.as_of) - 90 * day).toISOString(),
  } as const;
  const collections = Array.from({ length: 90 }, (_, index) => ({
    bucket: new Date(begin + index * day).toISOString(), amount: "0.00", orders: 0,
  }));
  const finance = { collections, amount: "0.00", previous_amount: "0.00", average: null, paid_orders: 0,
    previous_paid_orders: 0, subtotal: "0.00", shipping: "0.00", discount: "0.00", tax: "0.00" };
  const data = parseReport({ ...window, finance }, window, ["finance"]);
  const csv = reportCsv(data, "finance");
  expect(csv.split("\r\n").filter(Boolean)).toHaveLength(91);
  expect(() => parseReport({ ...window, finance: { ...finance, collections: [...collections, collections[0]] } },
    window, ["finance"])).toThrow();
  console.log("90-day synthetic finance CSV:", Buffer.byteLength(csv, "utf8"), "bytes");
});

test("navigation and report scopes follow actual staff capabilities and assurance", () => {
  const finance = parseStaffSecurity({ roles: ["finance"], capabilities: ["orders.read", "payments.review"], mfa_verified: true });
  expect(reportGroups(finance)).toEqual(["sales", "products", "finance"]);
  expect(adminNavigationSearch(finance).map(item => item.path)).toContain("/admin/reports");
  expect(adminNavigationSearch(finance).map(item => item.path)).not.toContain("/admin/audit");
  expect(adminNavigationSearch(finance).map(item => item.path)).not.toContain("/admin/shipments");
  expect(adminNavigationSearch({ ...finance, mfa_verified: false })).toEqual([]);
});
