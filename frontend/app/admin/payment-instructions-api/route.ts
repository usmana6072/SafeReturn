import { NextRequest, NextResponse } from "next/server";
import { guardedBackendFetch } from "../../../lib/api/quarantine";
import { validateOrigin } from "../../../lib/api/transport";
import { authConfig } from "../../../lib/auth/config";
import { verifiedSession } from "../../../lib/auth/server";
import { staffState, StaffAccessError } from "../../../lib/auth/staff";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
async function bounded(request: NextRequest) {
  const reader = request.body?.getReader(); if (!reader) throw Error();
  const decoder = new TextDecoder("utf-8", { fatal: true }); let size = 0, body = "";
  try { for (;;) { const { value, done } = await reader.read(); if (done) return body + decoder.decode(); size += value.byteLength; if (size > 12000) throw Error(); body += decoder.decode(value, { stream: true }); } }
  finally { await reader.cancel(); }
}
export async function GET(request: NextRequest) { return relay(request); }
export async function POST(request: NextRequest) { return relay(request); }
async function relay(request: NextRequest) {
  const fail = (status: number, code: string) => NextResponse.json({ error: { code } }, { status, headers });
  try {
    const write = request.method === "POST", origin = request.headers.get("origin");
    if (request.nextUrl.search || request.headers.get("sec-fetch-site") === "cross-site" || (write || origin) && origin !== authConfig().origin) return fail(403, "FORBIDDEN");
    if (request.method !== "GET" && !write) return fail(405, "METHOD_NOT_ALLOWED");
    const session = await verifiedSession(); if (!session) return fail(401, "AUTH_REQUIRED");
    const staff = await staffState(session.token);
    if (!staff.mfa_verified || !staff.capabilities.includes("payments.instructions.manage") || !staff.roles.some(r => ["finance", "security_admin", "superadmin"].includes(r))) return fail(403, "FORBIDDEN");
    const upstreamHeaders: Record<string, string> = { Authorization: `Bearer ${session.token}`, Accept: "application/json" };
    let body: string | undefined;
    if (write) {
      if (request.headers.get("content-encoding") || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail(422, "VALIDATION_ERROR");
      try { body = await bounded(request); const value = JSON.parse(body); if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(k => !["bank_name", "account_title", "account_number", "raast_id", "instructions_en", "instructions_ur", "confirm_publish"].includes(k)) || value.confirm_publish !== true) throw Error(); }
      catch { return fail(422, "VALIDATION_ERROR"); }
      upstreamHeaders["Content-Type"] = "application/json";
    } else if (request.headers.get("transfer-encoding") || Number(request.headers.get("content-length") ?? 0) !== 0) return fail(422, "VALIDATION_ERROR");
    const upstream = await guardedBackendFetch(`${validateOrigin(process.env.SAFERETURN_API_ORIGIN ?? "")}/api/v1/admin/payment-instructions`, { method: request.method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000), headers: upstreamHeaders, body });
    if (!upstream.ok) {
      const value = await upstream.json().catch(() => null), code = value?.error?.code;
      if (upstream.status === 403) return fail(403, "FORBIDDEN");
      if ([401, 422].includes(upstream.status)) return fail(upstream.status, upstream.status === 401 ? "AUTH_REQUIRED" : typeof code === "string" && code === "PUBLISH_CONFIRMATION_REQUIRED" ? code : "VALIDATION_ERROR");
      return fail(503, "SERVICE_UNAVAILABLE");
    }
    return NextResponse.json(await upstream.json(), { status: upstream.status, headers });
  } catch (error) {
    if (error instanceof StaffAccessError && error.status === 401) return fail(401, "AUTH_REQUIRED");
    if (error instanceof StaffAccessError && error.status === 403) return fail(403, "FORBIDDEN");
    return fail(503, "SERVICE_UNAVAILABLE");
  }
}
