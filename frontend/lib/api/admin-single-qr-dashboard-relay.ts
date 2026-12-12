import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { authConfig } from "../auth/config";
import { verifiedSession } from "../auth/server";
import { StaffAccessError, staffState } from "../auth/staff";
import { dashboardGroups, dashboardPeriod, parseSingleQrDashboard } from "../admin-single-qr-dashboard";
import { guardedBackendFetch } from "./quarantine";
import { validateOrigin } from "./transport";

const headers = {
  "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
};

export async function singleQrDashboardRelay(request: NextRequest) {
  const statusCodes: Record<number, string> = {
    401: "AUTH_REQUIRED", 403: "FORBIDDEN", 405: "METHOD_NOT_ALLOWED", 422: "INVALID_QUERY", 429: "RATE_LIMITED",
    503: "DASHBOARD_UNAVAILABLE",
  };
  const fail = (status: number) => NextResponse.json({ error: { code: statusCodes[status] } }, { headers, status });
  if (request.method !== "GET") return fail(405);
  try {
    const origin = request.headers.get("origin");
    if (request.headers.get("sec-fetch-site") === "cross-site" || origin !== null && origin !== authConfig().origin) return fail(403);
    if (request.body || request.headers.has("transfer-encoding") || request.headers.has("content-encoding") ||
      (request.headers.get("content-length") ?? "0") !== "0") return fail(422);

    let period;
    try { period = dashboardPeriod(request.nextUrl.searchParams); }
    catch { return fail(422); }

    const session = await verifiedSession();
    if (!session) return fail(401);
    const before = dashboardGroups(await staffState(session.token));
    if (!before.length) return fail(403);
    const upstream = validateOrigin(process.env.SAFERETURN_API_ORIGIN ?? "");
    const response = await guardedBackendFetch(upstream + "/api/v1/admin/dashboard/single-qr?period=" + period, {
      method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + session.token, Accept: "application/json" },
    });
    if (!response.ok) return fail([401, 403, 422, 429].includes(response.status) ? response.status : 503);
    if (response.status !== 200 || response.headers.has("content-disposition") ||
      response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" || !response.body) return fail(503);
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let length = 0, body = "";
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        length += chunk.value.byteLength;
        if (length > 64000) return fail(503);
        body += decoder.decode(chunk.value, { stream: true });
      }
      body += decoder.decode();
    } finally {
      await reader.cancel();
    }
    const after = dashboardGroups(await staffState(session.token));
    if (!before.every(group => after.includes(group))) return fail(403);
    return NextResponse.json(parseSingleQrDashboard(JSON.parse(body), period, before), { headers });
  } catch (error) {
    return fail(error instanceof StaffAccessError && [401, 403].includes(error.status) ? error.status : 503);
  }
}
