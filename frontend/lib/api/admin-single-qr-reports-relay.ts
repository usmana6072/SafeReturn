import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { authConfig } from "../auth/config";
import { verifiedSession } from "../auth/server";
import { StaffAccessError, staffState } from "../auth/staff";
import { parseReport, reportGroups, reportQuery } from "../admin-single-qr-reports";
import { reportCsv } from "../admin-report-csv";
import { guardedBackendFetch } from "./quarantine";
import { validateOrigin } from "./transport";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const errors: Record<number, string> = {
  401: "AUTH_REQUIRED", 403: "FORBIDDEN", 405: "METHOD_NOT_ALLOWED", 422: "INVALID_QUERY",
  429: "RATE_LIMITED", 503: "REPORT_UNAVAILABLE",
};

export async function singleQrReportsRelay(request: NextRequest) {
  const fail = (status: number) => NextResponse.json({ error: { code: errors[status] } }, { status, headers });
  if (request.method !== "GET") return fail(405);
  try {
    const origin = request.headers.get("origin");
    if (request.headers.get("sec-fetch-site") === "cross-site" || (origin !== null && origin !== authConfig().origin)) return fail(403);
    if (request.body || request.headers.has("content-encoding") || request.headers.has("transfer-encoding") ||
        (request.headers.get("content-length") ?? "0") !== "0") return fail(422);
    let selected;
    const params = new URLSearchParams(request.nextUrl.searchParams);
    const exports = params.getAll("export");
    const kind = exports[0];
    if (exports.length > 1 || (kind !== undefined && kind !== "sales" && kind !== "finance")) return fail(422);
    params.delete("export");
    try { selected = reportQuery(params); }
    catch { return fail(422); }

    const session = await verifiedSession();
    if (!session) return fail(401);
    const before = reportGroups(await staffState(session.token));
    if (!before.length || (kind !== undefined && !before.includes(kind))) return fail(403);
    const originUrl = validateOrigin(process.env.SAFERETURN_API_ORIGIN ?? "");
    const query = new URLSearchParams(selected);
    if (kind !== undefined) query.set("export", kind);
    const response = await guardedBackendFetch(originUrl + "/api/v1/admin/reports/single-qr?" + query, {
      method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + session.token, Accept: "application/json" },
    });
    if (!response.ok) return fail([401, 403, 422, 429].includes(response.status) ? response.status : 503);
    if (response.status !== 200 || !response.body || response.headers.has("content-disposition") ||
        response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return fail(503);

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0;
    let body = "";
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 64000) return fail(503);
        body += decoder.decode(part.value, { stream: true });
      }
      body += decoder.decode();
    } finally {
      await reader.cancel();
    }
    const after = reportGroups(await staffState(session.token));
    if (!before.every(group => after.includes(group))) return fail(403);
    const payload: unknown = JSON.parse(body);
    const report = parseReport(payload, selected, kind === undefined ? before : [kind]);
    if (kind !== undefined) {
      if (!report[kind]) return fail(503);
      return new NextResponse(reportCsv(report, kind), { headers: {
        ...headers, "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="safereturn-single-qr-${kind}-${selected.period}.csv"`,
      } });
    }
    return NextResponse.json(payload, { headers });
  } catch (error) {
    return fail(error instanceof StaffAccessError && [401, 403].includes(error.status) ? error.status : 503);
  }
}
