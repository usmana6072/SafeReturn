import {guardedBackendFetch} from './quarantine';
import { NextRequest, NextResponse } from 'next/server';
import { verifiedSession } from '../auth/server';
import { staffState, StaffAccessError } from '../auth/staff';
import { authConfig } from '../auth/config';
import { validateOrigin } from './transport';
import { attempts, paymentTarget, safeEvidence, maxEvidenceBytes } from '../admin-payments-contract';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "sandbox; default-src 'none'" };
async function read(response: Response, max: number) { const reader = response.body?.getReader(); if (!reader)
    throw Error(); let size = 0; const parts: Uint8Array[] = []; try {
    for (;;) {
        const { value, done } = await reader.read();
        if (done)
            break;
        size += value.byteLength;
        if (size > max)
            throw new RangeError('Response exceeds the configured limit');
        parts.push(value);
    }
}
finally {
    await reader.cancel();
} const bytes = new Uint8Array(size); let offset = 0; for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
} return bytes; }
export async function paymentReadRelay(r: NextRequest) {
    const fail = (s: number, code?: string) => NextResponse.json({ error: { code: code ?? (s === 401 ? 'AUTH_REQUIRED' : s === 403 ? 'FORBIDDEN' : s === 404 ? 'NOT_FOUND' : s === 422 ? 'VALIDATION_ERROR' : s === 429 ? 'RATE_LIMITED' : s === 405 ? 'METHOD_NOT_ALLOWED' : 'PROVIDER_UNAVAILABLE') } }, { status: s, headers });
    try {
        if (r.method !== 'GET')
            return fail(405);
        if (r.headers.get('sec-fetch-site') === 'cross-site' || r.headers.has('origin') && r.headers.get('origin') !== authConfig().origin)
            return fail(403);
        const session = await verifiedSession();
        if (!session)
            return fail(401);
        const permitted = (s: Awaited<ReturnType<typeof staffState>>) => s.mfa_verified && s.roles.includes('finance') && s.capabilities.includes('payments.review');
        if (!permitted(await staffState(session.token)))
            return fail(403);
        let target: ReturnType<typeof paymentTarget>;
        try {
            if (r.body || Number(r.headers.get('content-length') ?? 0) !== 0 || r.headers.has('transfer-encoding') || r.headers.has('content-encoding'))
                throw Error();
            target = paymentTarget(r.nextUrl.searchParams);
        }
        catch {
            return fail(422);
        }
        const evidence = target.kind === 'evidence';
        let response;
        try {
            response = await guardedBackendFetch(validateOrigin(process.env.SAFERETURN_API_ORIGIN ?? '') + '/api/v1' + target.path, { method: 'GET', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { Authorization: 'Bearer ' + session.token, Accept: evidence ? 'application/pdf, image/png, image/jpeg' : 'application/json' } });
        } catch {
            response = null;
        }

        if (evidence) {
            if (response?.status !== 200) {
                const status = response?.status ?? 503;
                await response?.body?.cancel().catch(() => {});
                if ([401, 403, 429].includes(status)) return fail(status);
                if ([404, 409].includes(status)) return fail(404);
                if ([413, 422].includes(status)) return fail(422, 'EVIDENCE_INTEGRITY_FAILED');
                return fail(503);
            }
            if (response.headers.get('x-payment-order-id') !== target.orderId
                || response.headers.get('x-payment-attempt-id') !== target.attemptId) {
                await response.body?.cancel().catch(() => {});
                return fail(503);
            }
            const type = response.headers.get('content-type')?.split(';')[0].trim() ?? '';
            let bytes: Awaited<ReturnType<typeof read>>;
            try {
                bytes = await read(response, maxEvidenceBytes);
            } catch (error) {
                return error instanceof RangeError ? fail(422, 'EVIDENCE_INTEGRITY_FAILED') : fail(503);
            }
            try {
                safeEvidence(bytes, type);
            } catch {
                return fail(422, 'EVIDENCE_INTEGRITY_FAILED');
            }
            if (!permitted(await staffState(session.token)))
                return fail(403);
            return new Response(bytes, { headers: { ...headers, 'Content-Type': type, 'Content-Disposition': 'attachment; filename="private-payment-evidence"' } });
        }

        if (!response || !response.ok || response.status !== 200)
            return fail(response?.status ?? 503);
        const type = response.headers.get('content-type')?.split(';')[0].trim() ?? '';
        if (type !== 'application/json')
            throw Error();
        const result = attempts(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await read(response, 2 * 1024 * 1024))), true);
        if (!permitted(await staffState(session.token)))
            return fail(403);
        return NextResponse.json({ items: target.attemptId
            ? result.items.filter(item => item.attempt_id === target.attemptId) : result.items }, { headers });
    }
    catch (e) {
        return fail(e instanceof StaffAccessError && [401, 403].includes(e.status) ? e.status : 503);
    }
}
