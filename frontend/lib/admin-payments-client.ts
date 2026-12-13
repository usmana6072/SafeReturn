import { attempts, paymentReview, paymentTarget, safeEvidence, uuid, type Evidence } from './admin-payments-contract';
export class PaymentReadError extends Error {
    constructor(public status: number, public code?: string) { super('Payment request failed'); }
}
export function paymentReadError(e: unknown) {
    const status = e instanceof PaymentReadError ? e.status : 503;
    const code = e instanceof PaymentReadError ? e.code : undefined;
    return status === 401 ? 'Sign in again to view payment records.'
        : status === 403 ? 'Current Finance role and MFA are required.'
            : status === 404 ? 'Evidence is missing or unavailable.'
                : status === 409 && code === 'PAYMENT_CLOSED' ? 'This payment has already been finalized. Refresh the records.'
                    : status === 409 && code === 'PAYMENT_EVIDENCE_REQUIRED' ? 'The customer must submit a payment receipt before this payment can be approved.'
                    : status === 409 && code === 'SETTLEMENT_MISMATCH' ? 'The settlement amount or currency does not match the payment.'
                        : status === 409 && code === 'ORDER_RECONCILIATION_REQUIRED' ? 'The order must be reconciled before approval.'
                            : status === 409 && code === 'RESERVATION_RECONCILIATION_REQUIRED' ? 'The order reservation must be reconciled before approval.'
                            : status === 409 && code === 'PAYMENT_CONFLICT' ? 'Payment approval conflicts with an existing record. Check whether this bank match reference was already used.'
                            : status === 422 && code === 'BANK_VERIFICATION_REQUIRED' ? 'Confirm bank verification and provide a valid bank match reference.'
                                : status === 422 ? 'Invalid request, evidence metadata or content.'
                                    : status === 429 ? 'Request limit reached; wait before retrying.'
                                        : 'Payment service or protected evidence unavailable. No success or settlement is assumed.';
}
export async function readAttempts(orderId: string, signal?: AbortSignal, attemptId?: string) { const query = new URLSearchParams({ kind: 'attempts', id: orderId }); if (attemptId) query.set('attempt_id', attemptId); paymentTarget(query); const r = await fetch('/admin/payments/read-api?' + query, { method: 'GET', cache: 'no-store', redirect: 'error', signal: signal ?? AbortSignal.timeout(20000) }); if (!r.ok)
    throw new PaymentReadError(r.status); return attempts(await r.json()); }
export async function readEvidence(file: Evidence, orderId: string, attemptId: string, signal: AbortSignal) {
    const query = new URLSearchParams({ kind: 'evidence', id: file.id, order_id: orderId, attempt_id: attemptId });
    paymentTarget(query);
    const response = await fetch('/admin/payments/read-api?' + query, { method: 'GET', cache: 'no-store', redirect: 'error', signal });
    if (!response.ok) throw new PaymentReadError(response.status);
    if (response.headers.get('content-type')?.split(';')[0].trim() !== file.content_type) throw new PaymentReadError(422);
    const blob = await response.blob();
    if (blob.size !== file.bytes_size) throw new PaymentReadError(422);
    try {
        safeEvidence(new Uint8Array(await blob.arrayBuffer()), file.content_type);
    } catch {
        throw new PaymentReadError(422);
    }
    return blob;
}
export async function reviewPayment(attemptId: string, payload: {
    decision: 'verify' | 'reject';
    reason: string;
    bank_verified?: boolean;
    bank_match_reference?: string;
    settled_amount?: string;
    settled_currency?: string;
}, idempotencyKey: string, signal?: AbortSignal) {
    const id = uuid(attemptId);
    const r = await fetch('/admin/payments/review-api?attempt_id=' + encodeURIComponent(id), {
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        signal: signal ?? AbortSignal.timeout(20000),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(payload),
    });
    if (!r.ok) {
        let code: string | undefined;
        try {
            const value: unknown = await r.json();
            if (value && typeof value === 'object' && !Array.isArray(value)) {
                const error = (value as Record<string, unknown>).error;
                if (error && typeof error === 'object' && !Array.isArray(error)
                    && typeof (error as Record<string, unknown>).code === 'string')
                    code = (error as Record<string, string>).code;
            }
        } catch {
            // The status remains useful when the upstream response is not JSON.
        }
        throw new PaymentReadError(r.status, code);
    }
    return paymentReview(await r.json());
}
