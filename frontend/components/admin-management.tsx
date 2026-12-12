'use client';

import type { ReactNode } from 'react';
import { AdminButton, AdminCard, AdminStatusBadge } from './admin-ui';
import { orderStatus } from '../lib/order-status';
import styles from './admin-management.module.css';

export type OrderActionsAccess = { payment: boolean; print: boolean; shipment: boolean };

export function managementDate(value: string | null, ur: boolean) {
    if (!value || !Number.isFinite(Date.parse(value))) return ur ? 'دستیاب نہیں' : 'Unavailable';
    return new Intl.DateTimeFormat(ur ? 'ur-PK' : 'en-PK', {
        dateStyle: 'medium', timeZone: 'Asia/Karachi',
    }).format(new Date(value));
}

export function ManagementStatus({ value, ur }: { value: string; ur: boolean }) {
    const variant = ['verified', 'fulfilled', 'delivered', 'allocated', 'qa_passed'].includes(value) ? 'success'
        : ['rejected', 'cancelled', 'exception', 'failed'].includes(value) ? 'danger'
        : ['awaiting_transfer', 'proof_submitted', 'under_review', 'unallocated'].includes(value) ? 'warning' : 'neutral';
    return <AdminStatusBadge label={orderStatus(value, ur)} variant={variant} ur={ur}/>;
}

export function ManagementMetrics({ items }: { items: { label: string; value: ReactNode }[] }) {
    return <div className={styles.metrics}>{items.map(({ label, value }) =>
        <AdminCard className={styles.metric} key={label}><p>{label}</p><strong><bdi>{value}</bdi></strong></AdminCard>)}</div>;
}

export function ManagementTable({ columns, children, label }: { columns: string[]; children: ReactNode; label: string }) {
    return <div className={styles.scroll} role="region" tabIndex={0} aria-label={label}>
        <table className={styles.table} role="table"><thead role="rowgroup"><tr role="row">
            {columns.map(column => <th role="columnheader" key={column} scope="col">{column}</th>)}
        </tr></thead><tbody role="rowgroup">{children}</tbody></table>
    </div>;
}

export function ManagementPager({ count, busy, previous, next, ur }: {
    count: number; busy: boolean; previous?: () => void; next?: () => void; ur: boolean;
}) {
    return <div className={styles.pager}>
        <p role="status">{ur ? 'اس صفحے پر ریکارڈ' : 'Records on this page'} <bdi>{count}</bdi></p>
        <div className={styles.actions}>
            <AdminButton variant="outline" disabled={busy || !previous} onClick={previous}>{ur ? 'پچھلا' : 'Previous'}</AdminButton>
            <AdminButton variant="outline" disabled={busy || !next} onClick={next}>{ur ? 'اگلا' : 'Next'}</AdminButton>
        </div>
    </div>;
}
