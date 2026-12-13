import { parseAllocation, type Allocation } from './allocation';
export const maxEvidenceBytes = 5000000;
export const evidenceTypes = ['image/png', 'image/jpeg', 'application/pdf'] as const;
export type Evidence = {
    id: string;
    content_type: string;
    bytes_size: number;
    created_at?: string;
};
export type Attempt = {
    attempt_id: string;
    state: string;
    amount: string;
    currency_code: string;
    provider_key?: string;
    verified_at?: string | null;
    evidence_unavailable?: boolean;
    evidence: Evidence[];
};
export type PaymentReview = {
    attempt_id: string;
    state: 'verified' | 'rejected';
    order_id: string;
    fulfillment_eligible: boolean;
    review_id: string;
    allocation?: Allocation;
};
function bad(): never { throw Error('Invalid payments contract'); }
export function uuid(v: unknown) { if (typeof v !== 'string' || !(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)))
    bad(); return v as string; }
function object(v: unknown) { if (!v || typeof v !== 'object' || Array.isArray(v))
    bad(); return v as Record<string, unknown>; }
function exact(o: Record<string, unknown>, fields: string[]) { if (Object.keys(o).length !== fields.length || fields.some(k => !Object.hasOwn(o, k)))
    bad(); }
function str(v: unknown, max: number) { if (typeof v !== 'string' || !v.length || v.length > max || /[\x00-\x1f\x7f]/.test(v))
    bad(); return v as string; }
function date(v: unknown) {
    const value = str(v, 64);
    if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) bad();
    return value;
}
function evidence(v: unknown): Evidence {
    const o = object(v);
    exact(o, ['id', 'content_type', 'bytes_size', ...(Object.hasOwn(o, 'created_at') ? ['created_at'] : [])]);
    if (!evidenceTypes.includes(o.content_type as typeof evidenceTypes[number]) || !Number.isSafeInteger(o.bytes_size) || Number(o.bytes_size) < 1 || Number(o.bytes_size) > maxEvidenceBytes) bad();
    return { id: uuid(o.id), content_type: o.content_type as string, bytes_size: o.bytes_size as number,
        ...(Object.hasOwn(o, 'created_at') ? { created_at: date(o.created_at) } : {}) };
}
export function attempts(raw: unknown, backend = false): {
    items: Attempt[];
} {
    const p = object(raw);
    exact(p, ['items']);
    if (!Array.isArray(p.items) || p.items.length > 100)
        bad();
    const items = p.items.map(v => {
        const o = object(v);
        const optional = ['provider_key', 'verified_at', 'evidence_unavailable'].filter(key => Object.hasOwn(o, key));
        const legacy = backend && (Object.hasOwn(o, 'sender_account') || Object.hasOwn(o, 'sender_holder'));
        exact(o, ['attempt_id', 'state', 'amount', 'currency_code', 'evidence', ...optional, ...(legacy ? ['sender_account', 'sender_holder'] : [])]);
        if (legacy) {
            if (o.sender_account !== null)
                str(o.sender_account, 400);
            const holder = object(o.sender_holder);
            if (Object.keys(holder).some(k => !['holder', 'transfer_reference'].includes(k)))
                bad();
            for (const value of Object.values(holder))
                if (value !== null)
                    str(value, 1000);
        }
        const state = str(o.state, 32), amount = str(o.amount, 24), currency = str(o.currency_code, 3);
        if (!['initiated', 'submitted', 'under_review', 'verified', 'rejected', 'expired', 'refunded', 'disputed'].includes(state) || !/^\d{1,10}\.[0-9]{2}$/.test(amount) || !(/^[A-Z]{3}$/.test(currency)) || !Array.isArray(o.evidence) || o.evidence.length > 1000)
            bad();
        const ev = o.evidence.map(evidence);
        if (new Set(ev.map(e => e.id)).size !== ev.length)
            bad();
        if (optional.includes('evidence_unavailable') && typeof o.evidence_unavailable !== 'boolean') bad();
        return { attempt_id: uuid(o.attempt_id), state, amount, currency_code: currency, evidence: ev,
            ...(optional.includes('provider_key') ? { provider_key: str(o.provider_key, 64) } : {}),
            ...(optional.includes('verified_at') ? { verified_at: o.verified_at === null ? null : date(o.verified_at) } : {}),
            ...(typeof o.evidence_unavailable === 'boolean' ? { evidence_unavailable: o.evidence_unavailable } : {}) };
    });
    if (new Set(items.map(a => a.attempt_id)).size !== items.length)
        bad();
    return { items };
}
export function paymentReview(raw: unknown): PaymentReview {
    const o = object(raw);
    const typed = Object.hasOwn(o, 'allocation');
    exact(o, ['attempt_id', 'state', 'order_id', 'fulfillment_eligible', 'review_id', ...(typed ? ['allocation'] : [])]);
    if (typed && o.state !== 'verified') bad();
    return {
        attempt_id: uuid(o.attempt_id),
        state: o.state === 'verified' || o.state === 'rejected' ? o.state : bad(),
        order_id: uuid(o.order_id),
        fulfillment_eligible: typeof o.fulfillment_eligible === 'boolean' ? o.fulfillment_eligible : bad(),
        review_id: uuid(o.review_id),
        ...(typed ? { allocation: parseAllocation(o.allocation) } : {}),
    };
}
export function paymentTarget(p: URLSearchParams) {
    const kind = p.get('kind');
    if (kind !== 'attempts' && kind !== 'evidence') bad();
    const keys = ['kind', 'id', ...(kind === 'evidence' ? ['order_id', 'attempt_id'] : p.has('attempt_id') ? ['attempt_id'] : [])];
    if (p.size !== keys.length || keys.some(key => p.getAll(key).length !== 1)) bad();
    const id = uuid(p.get('id')).toLowerCase();
    const attemptId = p.has('attempt_id') ? uuid(p.get('attempt_id')).toLowerCase() : undefined;
    if (kind === 'attempts') return {
        kind, attemptId, path: '/admin/orders/' + id + '/payment-attempts?view=evidence' + (attemptId ? '&attempt_id=' + attemptId : ''),
    };
    const orderId = uuid(p.get('order_id')).toLowerCase();
    return { kind, orderId, attemptId, path: '/admin/payment-evidence/' + id + '?order_id=' + orderId + '&attempt_id=' + attemptId };
}
export function safeEvidence(data: Uint8Array, type: string) {
    if (!data.length || data.length > maxEvidenceBytes || !evidenceTypes.includes(type as typeof evidenceTypes[number]))
        bad();
    const starts = (bytes: number[]) => bytes.every((b, i) => data[i] === b);
    const ends = (bytes: number[]) => bytes.every((b, i) => data[data.length - bytes.length + i] === b);
    if (type === 'image/png' && (!starts([137, 80, 78, 71, 13, 10, 26, 10]) || !ends([73, 69, 78, 68, 174, 66, 96, 130])))
        bad();
    if (type === 'image/jpeg' && (!starts([255, 216, 255]) || !ends([255, 217])))
        bad();
    if (type === 'application/pdf') {
        const text = new TextDecoder('latin1').decode(data);
        if (!text.startsWith('%PDF-') || !text.trimEnd().endsWith('%%EOF') || /\/(?:javascript|js|launch|embeddedfile|openaction|aa)/i.test(text))
            bad();
    }
}
