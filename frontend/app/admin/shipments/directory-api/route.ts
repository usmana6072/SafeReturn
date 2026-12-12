import { NextRequest, NextResponse } from 'next/server';
import { authConfig } from '../../../../lib/auth/config';
import { verifiedSession } from '../../../../lib/auth/server';
import { staffState, StaffAccessError } from '../../../../lib/auth/staff';
import { guardedBackendFetch } from '../../../../lib/api/quarantine';
import { validateOrigin } from '../../../../lib/api/transport';
import { parseShipmentDirectory, shipmentDirectoryQuery } from '../../../../lib/admin-production-shipments';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const denied = (status: number) => NextResponse.json({ error: { status } }, { status, headers });

export async function GET(request: NextRequest) {
    try {
        const origin = request.headers.get('origin');
        if (request.headers.get('sec-fetch-site') === 'cross-site' || origin && origin !== authConfig().origin) return denied(403);
        const session = await verifiedSession();
        if (!session) return denied(401);
        const allowed = (staff: Awaited<ReturnType<typeof staffState>>) =>
            staff.mfa_verified && staff.roles.includes('operations') && staff.capabilities.includes('fulfillment.manage');
        if (!allowed(await staffState(session.token))) return denied(403);
        let query: URLSearchParams;
        try {
            if (request.body || request.headers.has('content-encoding') || request.headers.has('transfer-encoding') ||
                Number(request.headers.get('content-length') ?? 0) !== 0 || request.nextUrl.search.length > 8192) return denied(422);
            query = shipmentDirectoryQuery(request.nextUrl.searchParams);
        } catch { return denied(422); }
        const upstream = await guardedBackendFetch(validateOrigin(process.env.SAFERETURN_API_ORIGIN ?? '') +
            '/api/v1/admin/fulfillment/single-qr/shipments?' + query, {
            method: 'GET', cache: 'no-store', signal: AbortSignal.any([request.signal, AbortSignal.timeout(9000)]),
            headers: { Authorization: 'Bearer ' + session.token, Accept: 'application/json' },
        });
        if (!upstream.ok) return denied([401,403,422,429].includes(upstream.status) ? upstream.status : 503);
        if (upstream.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' || !upstream.body) return denied(503);
        const reader = upstream.body.getReader();
        const decoder = new TextDecoder('utf-8', { fatal: true });
        let size = 0, value = '';
        try {
            for (;;) {
                const chunk = await reader.read();
                if (chunk.done) break;
                size += chunk.value.byteLength;
                if (size > 65536) return denied(503);
                value += decoder.decode(chunk.value, { stream: true });
            }
            value += decoder.decode();
        } finally { await reader.cancel(); }
        const result = parseShipmentDirectory(JSON.parse(value), query);
        if (!allowed(await staffState(session.token))) return denied(403);
        return NextResponse.json(result, { headers });
    } catch (error) {
        return denied(error instanceof StaffAccessError && [401,403].includes(error.status) ? error.status : 503);
    }
}
