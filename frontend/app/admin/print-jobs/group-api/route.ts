import { NextRequest, NextResponse } from 'next/server';
import { parseDetail, parseGroups, parsePending, parseReceipt } from '../../../../lib/admin-print-groups-contract';
import { uuid } from '../../../../lib/admin-print-jobs-contract';
import { guardedBackendFetch } from '../../../../lib/api/quarantine';
import { validateOrigin } from '../../../../lib/api/transport';
import { authConfig } from '../../../../lib/auth/config';
import { verifiedSession } from '../../../../lib/auth/server';
import { staffState, StaffAccessError } from '../../../../lib/auth/staff';

export const dynamic = 'force-dynamic';
const headers = {
  'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': 'sandbox',
};
const codes = new Set([
  'REAUTH_REQUIRED', 'VERSION_MISMATCH', 'IDEMPOTENCY_KEY_REUSED', 'PRINT_GROUP_INTAKE_DISABLED',
  'PRINT_GROUPS_UNAVAILABLE', 'GROUP_STORAGE_UNAVAILABLE', 'GROUP_CAPACITY_EXCEEDED',
  'PRINT_ELIGIBILITY_CHANGED', 'PRINT_PRODUCTION_DATA_INVALID', 'PRINT_GROUP_NOT_RETRYABLE',
  'PRINT_GROUP_GENERATION_ACTIVE', 'PRINT_GROUP_RETENTION_HOLD', 'PRINT_GROUP_PACKING_ACTIVE',
  'PRINT_GROUP_NOT_RECOVERABLE', 'PRINT_GROUP_ARTIFACT_UNAVAILABLE', 'PRINT_GROUP_BINDING_CHANGED',
]);

async function readJson(body: ReadableStream<Uint8Array> | null, max: number) {
  if (!body) throw Error('Missing data');
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, data = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(data + decoder.decode());
      size += value.length;
      if (size > max) throw Error('Oversized data');
      data += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel(); }
}

function checkedBody(input: unknown, action: string) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error();
  const data = input as Record<string, unknown>;
  const needed = action === 'generate' ? ['confirmed'] : ['confirmed', 'revision'];
  if (action === 'delete') needed.push('reason');
  if (action === 'regenerate') needed.push('unprinted_confirmed');
  if (Object.keys(data).length !== needed.length || !needed.every(field => Object.hasOwn(data, field)) || data.confirmed !== true)
    throw Error();
  if (action !== 'generate' && (typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision) || data.revision < 1)) throw Error();
  if (action === 'delete' && (typeof data.reason !== 'string' || data.reason.trim().length < 4 || data.reason.length > 500)) throw Error();
  if (action === 'regenerate' && data.unprinted_confirmed !== true) throw Error();
  return JSON.stringify(data);
}

async function relay(request: NextRequest, write: boolean) {
  const fail = (status: number, code = 'PRINT_GROUPS_UNAVAILABLE') => NextResponse.json({ error: { code } }, { status, headers });
  try {
    const origin = request.headers.get('origin');
    if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin || write) && origin !== authConfig().origin)
      return fail(403, 'FORBIDDEN');

    const params = request.nextUrl.searchParams;
    const action = params.get('action') ?? '';
    const download = write && (action === 'stickers' || action === 'delivery');
    const deletion = write && (action === 'delete' || action === 'regenerate');
    const hasId = !['list', 'pending', 'generate'].includes(action);
    const allowed = new Set(['action', ...(hasId ? ['id'] : []), ...(action === 'list' || action === 'pending' ? ['offset'] : []),
      ...(action === 'list' ? ['history', 'orderId'] : [])]);
    if ([...params.keys()].some(key => !allowed.has(key) || params.getAll(key).length !== 1)
      || !(write ? ['generate', 'retry', 'delete', 'regenerate', 'stickers', 'delivery'] : ['list', 'pending', 'detail']).includes(action))
      return fail(422, 'VALIDATION_ERROR');
    let id = '', order = '';
    try {
      if (hasId) id = uuid(params.get('id'));
      if (params.has('orderId')) order = uuid(params.get('orderId'));
    } catch { return fail(422, 'VALIDATION_ERROR'); }
    const offset = params.get('offset') ?? '0', history = params.get('history') ?? 'false';
    if (!/^\d{1,7}$/.test(offset) || !['true', 'false'].includes(history)) return fail(422, 'VALIDATION_ERROR');

    const session = await verifiedSession();
    if (!session) return fail(401, 'AUTH_REQUIRED');
    const staff = await staffState(session.token);
    const capabilities = staff.capabilities;
    if (!staff.mfa_verified || !staff.roles.includes('operations') || !capabilities.includes('printing.manage')
        || action === 'delivery' && !capabilities.includes('fulfillment.manage')
        || deletion && (!capabilities.includes('storage.holds') || !staff.roles.some(role => role === 'security_admin' || role === 'superadmin')))
      return fail(403, 'FORBIDDEN');

    const upstreamHeaders: Record<string, string> = {
      Authorization: `Bearer ${session.token}`, Accept: download ? 'application/pdf' : 'application/json',
    };
    let body: string | undefined;
    if (write && !download) {
      const key = request.headers.get('idempotency-key') ?? '';
      if (!/^[A-Za-z0-9._:-]{8,160}$/.test(key) || request.headers.get('content-encoding')
        || request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return fail(422, 'VALIDATION_ERROR');
      try { body = checkedBody(await readJson(request.body, 8192), action); }
      catch { return fail(422, 'VALIDATION_ERROR'); }
      upstreamHeaders['Idempotency-Key'] = key;
      upstreamHeaders['Content-Type'] = 'application/json';
    }
    const root = '/api/v1/admin/print-groups';
    const path = action === 'pending' ? `${root}/pending-orders?offset=${offset}`
      : action === 'list' ? `${root}?offset=${offset}&history=${history}${order ? '&order_id=' + order : ''}`
      : action === 'detail' ? `${root}/${id}`
      : action === 'generate' ? `${root}/generate`
      : `${root}/${id}/${download ? 'download/' : ''}${action}`;
    const result = await guardedBackendFetch(validateOrigin(process.env.SAFERETURN_API_ORIGIN ?? '') + path, {
      method: write ? 'POST' : 'GET', body, cache: 'no-store', headers: upstreamHeaders,
      signal: AbortSignal.timeout(45000),
    });
    if (!result.ok) {
      const value = await readJson(result.body, 16000).catch(() => null);
      const code = value?.detail?.code ?? value?.error?.code;
      const status = [401, 403, 404, 409, 410, 412, 422, 429].includes(result.status) ? result.status : 503;
      return fail(status, codes.has(code) ? code : status === 403 ? 'FORBIDDEN' : 'PRINT_GROUPS_UNAVAILABLE');
    }
    const mime = result.headers.get('content-type')?.split(';')[0].trim();
    if (download) {
      const size = Number(result.headers.get('content-length'));
      const disposition = result.headers.get('content-disposition') ?? '';
      if (!result.body || result.status !== 200 || mime !== 'application/pdf' || !(size > 0 && size <= 10000000)
        || !new RegExp('^attachment; filename="SR-PG-[A-F0-9]{32}-' + action + '\\.pdf"$').test(disposition)) return fail(503);
      return new Response(result.body, { headers: {
        ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': disposition, 'Content-Length': String(size),
      } });
    }
    if (mime !== 'application/json' || result.status !== (write ? 202 : 200)) return fail(503);
    const parse = write ? parseReceipt : action === 'list' ? parseGroups : action === 'pending' ? parsePending : parseDetail;
    return NextResponse.json(parse(await readJson(result.body, 460000)), { status: result.status, headers });
  } catch (error) {
    return fail(error instanceof StaffAccessError && [401, 403].includes(error.status) ? error.status : 503);
  }
}

export const GET = (request: NextRequest) => relay(request, false);
export const POST = (request: NextRequest) => relay(request, true);
