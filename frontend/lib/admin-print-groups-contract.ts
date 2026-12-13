import { uuid } from './admin-print-jobs-contract';

export const statuses = ['queued', 'rendering', 'uploading', 'ready', 'failed', 'deletion_pending', 'cleanup_failed', 'deleted'] as const;
export type GroupStatus = typeof statuses[number];
export type ArtifactKind = 'stickers' | 'delivery';

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid response');
  return value as Record<string, unknown>;
}
function string(value: unknown) {
  if (typeof value !== 'string' || value.length > 600) throw Error('Invalid response');
  return value;
}
function nullable(value: unknown) { return value === null ? null : string(value); }
function integer(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw Error('Invalid response');
  return value;
}
function boolean(value: unknown) {
  if (typeof value !== 'boolean') throw Error('Invalid response');
  return value;
}
function rows<T>(value: unknown, limit: number, convert: (row: Record<string, unknown>) => T) {
  if (!Array.isArray(value) || value.length > limit) throw Error('Invalid response');
  return value.map(row => convert(object(row)));
}
function reference(value: unknown) {
  const ref = string(value);
  if (!/^SR-PG-[A-F0-9]{32}$/.test(ref)) throw Error('Invalid reference');
  return ref;
}
function status(value: unknown): GroupStatus {
  const state = string(value);
  if (!statuses.includes(state as GroupStatus)) throw Error('Invalid group state');
  return state as GroupStatus;
}
function checksum(value: unknown) {
  if (value === null) return null;
  if (!/^[a-f0-9]{64}$/.test(string(value))) throw Error('Invalid response');
  return value as string;
}
function group(row: Record<string, unknown>) {
  const count = integer(row.order_count), delivered = integer(row.delivered_count);
  if (count < 1 || delivered > count) throw Error('Invalid group counts');
  const source = nullable(row.deletion_source);
  if (source !== null && source !== 'manual' && source !== 'all_delivered') throw Error('Invalid deletion source');
  return {
    id: uuid(row.id), reference: reference(row.reference), status: status(row.status),
    order_count: count, delivered_count: delivered, copy_count: integer(row.copy_count), logical_count: integer(row.logical_count),
    created_at: string(row.created_at), revision: integer(row.revision), attempts: integer(row.attempts),
    ready_at: nullable(row.ready_at), failure_code: nullable(row.failure_code), held: boolean(row.held),
    deletion_source: source, deletion_requested_at: nullable(row.deletion_requested_at), deleted_at: nullable(row.deleted_at),
  };
}

export function parsePending(value: unknown) {
  const data = object(value);
  return {
    enabled: boolean(data.enabled), eligible_count: integer(data.eligible_count), blocked_count: integer(data.blocked_count),
    copy_count: integer(data.copy_count), offset: integer(data.offset), limit: integer(data.limit),
    items: rows(data.items, 60, row => ({
      order_id: uuid(row.order_id), order_number: string(row.order_number), verified_at: nullable(row.verified_at),
      allocation_state: nullable(row.allocation_state), blocker: nullable(row.blocker),
      logical_count: integer(row.logical_count), copy_count: integer(row.copy_count),
    })),
  };
}

export function parseGroups(value: unknown) {
  const data = object(value), counts = object(data.counts);
  return {
    items: rows(data.items, 40, group), counts: {
      active: integer(counts.active), failed: integer(counts.failed), ready: integer(counts.ready), completed: integer(counts.completed),
    }, can_delete: boolean(data.can_delete), has_more: boolean(data.has_more),
  };
}

export function parseDetail(value: unknown) {
  const data = object(value);
  const record = group(data);
  const artifacts = rows(data.artifacts, 2, row => {
    const kind = string(row.kind);
    if (kind !== 'stickers' && kind !== 'delivery' || row.filename !== `${record.reference}-${kind}.pdf`) throw Error('Invalid artifact');
    return {
      kind: kind as ArtifactKind, filename: row.filename as string, sha256_hex: checksum(row.sha256_hex),
      size_bytes: row.size_bytes === null ? null : integer(row.size_bytes),
      uploaded_at: nullable(row.uploaded_at), deleted_at: nullable(row.deleted_at),
    };
  });
  const orders = rows(data.orders, 500, row => ({
    order_id: uuid(row.order_id), job_id: uuid(row.job_id), order_number: string(row.order_number),
    sequence: integer(row.sequence), logical_count: integer(row.logical_count), copy_count: integer(row.copy_count),
    manifest_sha256: checksum(row.manifest_sha256), qa_status: string(row.qa_status),
    qa_approved: row.qa_approved === null ? null : boolean(row.qa_approved),
    fulfillment_status: string(row.fulfillment_status), shipment_status: nullable(row.shipment_status),
  }));
  if (orders.length !== record.order_count || orders.some((row, index) => row.sequence !== index + 1)
      || artifacts.length !== 2 || artifacts[0].kind === artifacts[1].kind) throw Error('Incomplete group');
  return {
    ...record, artifacts, orders, recoverable_count: integer(data.recoverable_count), can_delete: boolean(data.can_delete),
    deletion_reason: nullable(data.deletion_reason), deletion_requested_by: data.deletion_requested_by === null ? null : uuid(data.deletion_requested_by),
  };
}

export function parseReceipt(value: unknown) {
  const data = object(value);
  if (data.status === 'empty' || 'reference' in data) {
    return {
      group_id: data.group_id === null ? null : uuid(data.group_id),
      reference: data.reference === null ? null : reference(data.reference),
      status: data.status === 'empty' ? 'empty' : status(data.status),
      order_count: integer(data.order_count), copy_count: integer(data.copy_count), blocked_count: integer(data.blocked_count),
    };
  }
  return { group_id: uuid(data.group_id), status: status(data.status) };
}

export type Group = ReturnType<typeof group>;
export type Detail = ReturnType<typeof parseDetail>;
export type Pending = ReturnType<typeof parsePending>;
export type GroupPage = ReturnType<typeof parseGroups>;
