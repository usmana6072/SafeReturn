import { shipmentId } from './admin-shipment-items-contract';

export const shipmentStates = ['preparing','packed','dispatched','delivered','exception','returned'] as const;
export const shipmentCountStates = ['dispatched','delivered','exception'] as const;
export type ReadyOrder = { order_id: string; order_number: string; created_at: string };
export type ProductionShipment = ReadyOrder & {
    shipment_id: string; status: typeof shipmentStates[number]; carrier: string | null;
    tracking_reference: string | null; packed_at: string | null; dispatched_at: string | null; delivered_at: string | null;
};
export type ShipmentDirectory = {
    view: 'shipments' | 'ready';
    items: (ProductionShipment | ReadyOrder)[];
    next_cursor: string | null;
    counts: Record<typeof shipmentCountStates[number], number> | null;
};
function invalid(): never { throw Error('Invalid production shipment projection'); }
function object(value: unknown, keys: string[]) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) invalid();
    return value as Record<string, unknown>;
}
function bounded(value: unknown, size: number) {
    if (typeof value !== 'string' || value.length < 1 || value.length > size || /[\u0000-\u001f\u007f]/.test(value)) invalid();
    return value;
}
function stamp(value: unknown) {
    const date = bounded(value, 40);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(date) || !Number.isFinite(Date.parse(date))) invalid();
    return date;
}
function cursor(value: unknown) {
    if (!/^[1-9]\d{0,4}\.[A-Za-z0-9_-]+={0,2}$/.test(bounded(value, 2048))) invalid();
    return String(value);
}
export function shipmentDirectoryQuery(input: URLSearchParams) {
    const out = new URLSearchParams();
    const sizes = { order_number: 40, carrier: 80, tracking_reference: 150 } as const;
    for (const [key, value] of input) {
        if (out.has(key)) invalid();
        if (Object.hasOwn(sizes, key)) {
            bounded(value, sizes[key as keyof typeof sizes]);
            if (value.trim() !== value) invalid();
        } else if (key === 'shipment_id') shipmentId(value);
        else if (key === 'status' && shipmentStates.some(status => status === value)) {}
        else if (key === 'view' && ['shipments','ready'].includes(value)) {}
        else if (key === 'sort' && ['newest', 'oldest'].includes(value)) {}
        else if (key === 'limit' && /^(?:[1-9]|[1-4][0-9]|50)$/.test(value)) {}
        else if (key === 'created_from' || key === 'created_before') stamp(value);
        else if (key === 'cursor') cursor(value);
        else invalid();
        out.set(key, key === 'shipment_id' ? value.toLowerCase() : value);
    }
    if (out.get('view') === 'ready' && ['shipment_id','status','carrier','tracking_reference'].some(key => out.has(key))) invalid();
    return out;
}
export function parseShipmentDirectory(raw: unknown, q: URLSearchParams): ShipmentDirectory {
    const payload = object(raw, ['view','items','next_cursor','counts']);
    const view = q.get('view') === 'ready' ? 'ready' : 'shipments';
    if (payload.view !== view || !Array.isArray(payload.items) || payload.items.length > Number(q.get('limit') ?? 20)) invalid();
    const items = payload.items.map(rawItem => {
        const r = object(rawItem, ['order_id','order_number','created_at', ...(view === 'ready' ? []
            : ['shipment_id','status','carrier','tracking_reference','packed_at','dispatched_at','delivered_at'])]);
        const order = { order_id: shipmentId(r.order_id), order_number: bounded(r.order_number, 40), created_at: stamp(r.created_at) };
        if (view === 'ready') return order;
        if (!shipmentStates.some(status => status === r.status) || (q.has('shipment_id') && q.get('shipment_id') !== r.shipment_id)) invalid();
        return { ...order, shipment_id: shipmentId(r.shipment_id), status: r.status as ProductionShipment['status'],
            carrier: r.carrier === null ? null : bounded(r.carrier, 80),
            tracking_reference: r.tracking_reference === null ? null : bounded(r.tracking_reference, 150),
            packed_at: r.packed_at === null ? null : stamp(r.packed_at),
            dispatched_at: r.dispatched_at === null ? null : stamp(r.dispatched_at),
            delivered_at: r.delivered_at === null ? null : stamp(r.delivered_at) };
    });
    const counts = payload.counts === null ? null : object(payload.counts, [...shipmentCountStates]);
    if (counts && (view === 'ready' || Object.values(counts).some(value => typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1000))) invalid();
    if (new Set(items.map(row => 'shipment_id' in row ? row.shipment_id : row.order_id)).size !== items.length) invalid();
    return { view, items, next_cursor: payload.next_cursor === null ? null : cursor(payload.next_cursor), counts: counts as ShipmentDirectory['counts'] };
}
export async function readShipmentDirectory(input: URLSearchParams, signal: AbortSignal) {
    const query = shipmentDirectoryQuery(input);
    const response = await fetch('/admin/shipments/directory-api?' + query, {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!response.ok) throw Error('Shipment directory unavailable');
    return parseShipmentDirectory(await response.json(), query);
}
