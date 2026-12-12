"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { metadataId, metadataQuery } from './finance-storage-contract';

type ReadError = 'denied' | 'invalid' | 'unavailable' | null;

export function useFinanceStorageRead<T>(storage: boolean, parse: (value: unknown, query: URLSearchParams) => T, id?: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ReadError>(null);
  const [busy, setBusy] = useState(true);
  const active = useRef<AbortController | null>(null);
  const query = useRef(new URLSearchParams());
  const ready = useRef(false);
  const mode = storage ? 'storage' : 'finance';

  const clear = useCallback(() => {
    const controller = active.current;
    active.current = null;
    controller?.abort();
    setData(null);
    setBusy(false);
  }, []);

  const load = useCallback(async (input: URLSearchParams) => {
    if (!ready.current) return;
    const safe = metadataQuery(input, mode);
    if (active.current && query.current.toString() === safe.toString()) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    query.current = safe;
    setData(null);
    setError(null);
    setBusy(true);

    try {
      const path = mode === 'storage' ? '/admin/storage/api' : '/admin/finance/sheet-sync/api';
      const response = await fetch(path + (safe.size ? '?' + safe : ''), {
        cache: 'no-store', redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      if (response.ok) {
        const result = parse(await response.json(), safe);
        if (active.current === controller) setData(result);
      } else if (active.current === controller) {
        setError([401, 403].includes(response.status) ? 'denied' : response.status === 422 ? 'invalid' : 'unavailable');
      }
    } catch {
      if (active.current === controller) setError('unavailable');
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }, [mode, parse]);

  useEffect(() => {
    try {
      if (id !== undefined) metadataId(id);
      ready.current = true;
      const initial = metadataQuery(new URLSearchParams(location.search), mode);
      void load(initial);
    } catch {
      setError('invalid');
      setBusy(false);
    }
    return () => {
      ready.current = false;
      active.current?.abort();
      active.current = null;
    };
  }, [id, mode, load]);

  return { data, error, busy, load, query, clear };
}
