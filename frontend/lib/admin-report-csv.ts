import type { Report } from "./admin-single-qr-reports";

export function csvCell(value: string) {
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function reportCsv(report: Report, section: "sales" | "finance") {
  const meta = ["bucket_start", "timezone", "observed_at", "bucket_unit"];
  const suffix = ["Asia/Karachi", report.asOf, report.bucketUnit];
  const rows = section === "sales"
    ? [[...meta, "orders_placed"], ...(report.sales?.activity ?? []).map(row => [row.bucket, ...suffix, String(row.count)])]
    : [[...meta, "paid_orders", "gross_verified_collections_PKR"],
      ...(report.finance?.collections ?? []).map(row => [row.bucket, ...suffix, String(row.orders), row.amount])];
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
