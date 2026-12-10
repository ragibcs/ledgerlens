'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { apiFetch } from '@/lib/api';

interface JobEvent {
  id: string;
  document_id: string;
  filename: string;
  document_status: string;
  job_id: string | null;
  stage: string;
  status: string;
  duration_ms: number | null;
  error: string | null;
  created_at: string;
}

export default function JobsPage() {
  const [jobs, setJobs] = useState<JobEvent[]>([]);
  const [stats, setStats] = useState<Record<string, number | boolean>>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [jRes, sRes] = await Promise.all([
        apiFetch<{ jobs: JobEvent[] }>('/jobs?limit=60'),
        apiFetch<Record<string, number | boolean>>('/jobs/stats'),
      ]);
      setJobs(jRes.jobs);
      setStats(sRes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleReprocess = async (docId: string) => {
    await apiFetch(`/documents/${docId}/reprocess`, { method: 'POST', body: JSON.stringify({}) });
    load();
  };

  return (
    <AppShell>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1100px] mx-auto space-y-6">
        <header className="flex items-end justify-between gap-4">
          <div>
            <div className="ll-lbl">Background workers</div>
            <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">Processing history & jobs</h1>
          </div>
          <button type="button" onClick={load} className="ll-btn h-10 text-xs">
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </header>

        <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: 'Active', value: stats.active ?? 0 },
            { label: 'Waiting', value: stats.waiting ?? 0 },
            { label: 'Completed', value: stats.completed ?? 0 },
            { label: 'Failed', value: stats.failed ?? 0 },
          ].map((k) => (
            <div key={k.label} className="ll-card p-4">
              <div className="ll-lbl">{k.label}</div>
              <div className="font-display font-semibold text-2xl mt-1">{String(k.value)}</div>
            </div>
          ))}
        </section>

        <section className="ll-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-sm text-mute">Loading job history…</div>
          ) : jobs.length === 0 ? (
            <div className="p-8 text-sm text-mute text-center">No processing events recorded yet.</div>
          ) : (
            <div className="divide-y divide-line">
              {jobs.map((j) => (
                <div key={j.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                  <div className="min-w-0">
                    <Link href={`/documents/${j.document_id}`} className="font-medium text-sm hover:underline">
                      {j.filename}
                    </Link>
                    <div className="font-mono text-xs text-mute">
                      stage: {j.stage} · job: {j.job_id || '—'} · {j.duration_ms ? `${j.duration_ms}ms` : '—'}
                    </div>
                    {j.error && <div className="font-mono text-xs text-er mt-1">{j.error}</div>}
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={j.status === 'completed' ? 'completed' : j.status === 'failed' ? 'failed' : 'processing'} />
                    {j.document_status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => handleReprocess(j.document_id)}
                        className="ll-btn h-8 px-3 text-xs"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
