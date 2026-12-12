import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { guardedBackendFetch, guardedFailedPrintJobRetryFetch } from '../../../../lib/api/quarantine';
import { authConfig } from '../../../../lib/auth/config';
import { verifiedSession } from '../../../../lib/auth/server';
import { StaffAccessError, staffState } from '../../../../lib/auth/staff';
import { parseDetail, parseOrder, uuid } from '../../../../lib/admin-print-jobs-contract';
import { validateOrigin } from '../../../../lib/api/transport';

export const dynamic = 'force-dynamic';
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function fail(status: number) {
  const code = status === 401 ? 'AUTH_REQUIRED'
    : status === 403 ? 'FORBIDDEN'
      : status === 404 ? 'NOT_FOUND'
        : status === 409 ? 'PRINT_JOB_NOT_RETRYABLE'
          : status === 422 ? 'VALIDATION_ERROR'
            : 'PROVIDER_UNAVAILABLE';
  return NextResponse.json({ error: { code } }, { status, headers });
}

export async function POST(request: NextRequest) {
  try {
    if (
      request.headers.get('sec-fetch-site') === 'cross-site'
      || request.headers.get('origin') !== authConfig().origin
      || request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json'
      || request.headers.has('content-encoding')
      || request.headers.has('transfer-encoding')
      || Number(request.headers.get('content-length') ?? 0) > 1024
    ) return fail(403);

    const session = await verifiedSession();
    if (!session) return fail(401);
    const staff = await staffState(session.token);
    if (
      !staff.mfa_verified
      || !staff.roles.includes('operations')
      || !staff.capabilities.includes('printing.manage')
    ) return fail(403);

    const raw = await request.text();
    if (raw.length > 1024) return fail(422);
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.job_id !== 'string') return fail(422);
    const legacy = Object.keys(body).length === 1;
    const key = request.headers.get('idempotency-key');
    if (!legacy && (Object.keys(body).length !== 3 || !Number.isSafeInteger(body.expected_revision) ||
        body.expected_revision < 1 || typeof body.reason !== 'string' || body.reason.trim() !== body.reason ||
        body.reason.length < 4 || body.reason.length > 500 ||
        !key || !/^[A-Za-z0-9._:-]{8,160}$/.test(key))) return fail(422);
    const jobId = uuid(body.job_id);
    const origin = validateOrigin(process.env.SAFERETURN_API_ORIGIN ?? '');
    const authHeaders = { Authorization: `Bearer ${session.token}`, Accept: 'application/json' };

    const detailResponse = await guardedBackendFetch(
      `${origin}/api/v1/admin/print-jobs/${jobId}`,
      { method: 'GET', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000), headers: authHeaders },
    );
    if (!detailResponse.ok) return fail([401, 403, 404].includes(detailResponse.status) ? detailResponse.status : 503);
    const detail = parseDetail(await detailResponse.json(), jobId, true);
    if (legacy) {
      if (detail.status !== 'failed') return fail(409);
      const orderResponse = await guardedBackendFetch(
        `${origin}/api/v1/admin/orders/${detail.order_id}/print-jobs`,
        { method: 'GET', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000), headers: authHeaders },
      );
      if (!orderResponse.ok) return fail([401, 403, 404].includes(orderResponse.status) ? orderResponse.status : 503);
      const orderJobs = parseOrder(await orderResponse.json(), true).items;
      if (orderJobs[0]?.id !== jobId || orderJobs[0]?.status !== 'failed') return fail(409);
    } else if (!detail.typed_order || detail.job_revision !== body.expected_revision ||
        !['failed', 'superseded'].includes(detail.status)) return fail(409);

    const retryResponse = await guardedFailedPrintJobRetryFetch(
      `${origin}/api/v1/admin/orders/${detail.order_id}/print-jobs`,
      {
        method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { ...authHeaders, 'Content-Type': 'application/json', 'Idempotency-Key': legacy ? randomUUID() : key! },
        body: JSON.stringify({
          expected_revision: detail.job_revision,
          reason: legacy ? `Retry failed PDF job ${jobId}` : body.reason,
          ...(!legacy ? { failed_job_id: jobId } : {}),
        }),
      },
    );
    if (!retryResponse.ok) return fail([401, 403, 404, 409, 422, 429].includes(retryResponse.status) ? retryResponse.status : 503);
    const result = await retryResponse.json();
    if (
      !result || typeof result !== 'object'
      || typeof result.job_id !== 'string' || typeof result.revision !== 'number'
      || result.status !== 'queued'
    ) return fail(503);
    return NextResponse.json({ job_id: uuid(result.job_id), revision: result.revision, status: 'queued' }, { status: 202, headers });
  } catch (error) {
    if (error instanceof StaffAccessError) return fail(error.status === 401 ? 401 : 403);
    return fail(503);
  }
}
