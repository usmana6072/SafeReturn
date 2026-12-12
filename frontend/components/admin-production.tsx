'use client';

import { useEffect, useState } from 'react';
import { AdminButton } from './admin-ui';
import styles from './admin-management.module.css';

export type TranslateProduction = (en: string, ur: string) => string;
export const productionText = (ur: boolean): TranslateProduction => (en, translated) => ur ? translated : en;

export function productionTimestamp(value: string | null, ur: boolean) {
    if (!value || !Number.isFinite(Date.parse(value))) return ur ? 'درج نہیں' : 'Not recorded';
    return new Intl.DateTimeFormat(ur ? 'ur-PK' : 'en-PK', {
        dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi',
    }).format(new Date(value));
}

export function productionBound(value: string, end = false) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const at = Date.parse(value + 'T00:00:00+05:00');
    return Number.isFinite(at) ? new Date(at + (end ? 86400000 : 0)).toISOString() : value;
}

export function applyProductionFilters(path: string, data: FormData, keep?: URLSearchParams) {
    const query = new URLSearchParams(keep);
    for (const [key, raw] of data) {
        const value = String(raw).trim();
        if (value) query.set(key, value);
        else query.delete(key);
    }
    window.history.pushState(null, '', path + (query.size ? '?' + query : ''));
}

export function useProductionPage<T extends { next_cursor: string | null }>(
    query: string, read: (query: URLSearchParams, signal: AbortSignal) => Promise<T>,
) {
    const [navigation, setNavigation] = useState<{ query: string; cursors: string[] }>({ query, cursors: [] });
    const [reload, setReload] = useState(0);
    const [result, setResult] = useState<{ key: string; data?: T }>();
    const cursors = navigation.query === query ? navigation.cursors : [];
    const cursor = cursors.at(-1);
    const key = JSON.stringify([query, cursor, reload]);
    const current = result?.key === key ? result : undefined;
    useEffect(() => {
        const abort = new AbortController();
        const params = new URLSearchParams(query);
        if (cursor) params.set('cursor', cursor);
        read(params, abort.signal).then(data => {
            if (!abort.signal.aborted) setResult({ key, data });
        }).catch(() => { if (!abort.signal.aborted) setResult({ key }); });
        return () => abort.abort();
    }, [query, cursor, key, read]);
    return {
        data: current?.data, busy: !current, failed: Boolean(current && !current.data),
        next: current?.data?.next_cursor ? () => setNavigation({ query, cursors: [...cursors, current.data!.next_cursor!] }) : undefined,
        previous: cursors.length ? () => setNavigation({ query, cursors: cursors.slice(0, -1) }) : undefined,
        refresh: () => { setNavigation({ query, cursors: [] }); setReload(value => value + 1); },
    };
}

export function ProductionFeedback({ busy, failed, refresh, t }: {
    busy: boolean; failed: boolean; refresh: () => void; t: TranslateProduction;
}) {
    if (busy) return <p role="status">{t('Loading records…', 'ریکارڈ لوڈ ہو رہے ہیں…')}</p>;
    if (!failed) return null;
    return <div className={styles.notice} role="alert">
        <p>{t('Records are unavailable. Check the filters or refresh the first page.', 'ریکارڈ دستیاب نہیں۔ فلٹر چیک کریں یا پہلا صفحہ تازہ کریں۔')}</p>
        <AdminButton variant="outline" onClick={refresh}>{t('Refresh records', 'ریکارڈ تازہ کریں')}</AdminButton>
    </div>;
}
