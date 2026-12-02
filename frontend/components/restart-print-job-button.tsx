'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Detail } from '../lib/admin-print-jobs-contract';
import { AdminCard } from './admin-ui';

export function RestartPrintJobButton({ detail }: { detail: Detail }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  if (detail.status !== 'failed') return null;

  async function restart() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/admin/print-jobs/restart-api', {
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(25000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job_id: detail.id }),
      });
      if (!response.ok) {
        setMessage(response.status === 409
          ? 'This job is no longer eligible for restart. Refresh its details.'
          : response.status === 401 || response.status === 403
            ? 'Sign in with the Operations role and MFA to restart this job.'
            : 'The retry could not be queued. Refresh the job and try again.');
        return;
      }
      const result = await response.json();
      if (typeof result.job_id !== 'string' || typeof result.revision !== 'number') {
        setMessage('The retry response was invalid. Refresh the job list.');
        return;
      }
      router.push(`/admin/print-jobs/${result.job_id}`);
    } catch {
      setMessage('The retry request could not be completed. Refresh the job before trying again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminCard>
      <section aria-labelledby="retry-print-job-title">
        <h2 id="retry-print-job-title">Retry PDF rendering</h2>
        <p>This creates a new print-job revision from the order’s saved print details.</p>
        <button type="button" disabled={busy} onClick={() => void restart()}>
          {busy ? 'Queueing retry…' : 'Restart failed print job'}
        </button>
        {message && <p role="status">{message}</p>}
      </section>
    </AdminCard>
  );
}
