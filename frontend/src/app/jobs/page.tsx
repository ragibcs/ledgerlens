'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { SkeletonRows } from '@/components/States';
import { StatusBadge } from '@/components/StatusBadge';
import { apiFetch, getFileUrl } from '@/lib/api';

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
  metadata?: { attempt?: number; error_code?: string };
  created_at: string;
}

function getRecoveryHint(error?: string | null): string {
  const lower = (error || '').toLowerCase();
  if (lower.includes('password')) return 'This PDF is password-protected. Ask the sender for an unlocked copy and re-upload.';
  if (lower.includes('truncated') || lower.includes('corrupted') || lower.includes('xref')) {
    return 'This file appears truncated or corrupted, so reprocessing will fail the same way. Request a fresh copy from the sender.';
  }
  if (lower.includes('timeout')) return 'The LLM provider timed out. Your file is safe—click Retry or switch providers to reprocess.';
  return 'Inspect the error log and click Retry to enqueue a fresh background attempt. Full history is preserved.';
}

export default function JobsPage() {
  const [jobs, setJobs] = useState<JobEvent[]>([]);
  const [stats, setStats] = useState<Record<string, number | boolean>>({});
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [jRes, sRes] = await Promise.all([
        apiFetch<{ jobs: JobEvent[] }>('/jobs?limit=60'),
        apiFetch<Record<string, number | boolean>>('/jobs/stats'),
      ]);
      setJobs(jRes.jobs);
      setStats(sRes);
      setActionError(null);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const handleReprocess = async (docId: string) => {
    setActionError(null);
    try {
      await apiFetch(`/documents/${docId}/reprocess`, { method: 'POST', body: JSON.stringify({}) });
      void load();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleReprocessAllFailed = async () => {
    setActionError(null);
    try {
      await apiFetch('/jobs/reprocess-failed', { method: 'POST' });
      void load();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const failedJobs = jobs.filter((j) => j.status === 'failed' || j.document_status === 'failed');
  const latestFailure = failedJobs[0];

  return (
    <AppShell>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1220px] mx-auto space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="ll-lbl">Background workers</div>
            <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">Processing history & jobs</h1>
          </div>
          <div className="flex gap-2">
            {failedJobs.length > 0 && (
              <button type="button" onClick={handleReprocessAllFailed} className="ll-btn ll-btn-primary h-10 text-xs">
                Reprocess all failed
              </button>
            )}
            <button type="button" onClick={load} className="ll-btn h-10 text-xs">
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </header>

        {actionError && (
          <div role="alert" className="ll-card p-3 bg-er-bg border-er/30 text-er text-xs font-medium">
            {actionError}
          </div>
        )}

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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Permanent Event History Log (job-d.dc.html) */}
          <section className="ll-card overflow-hidden lg:col-span-8">
            <div className="px-6 py-4 border-b border-line flex items-center justify-between">
              <h2 className="font-display font-semibold text-xl">History</h2>
              <span className="font-mono text-xs text-mute">kept permanently</span>
            </div>

            {loading ? (
              <SkeletonRows rows={6} />
            ) : jobs.length === 0 ? (
              <div className="p-8 text-sm text-mute text-center">No processing events recorded yet.</div>
            ) : (
              <div className="divide-y divide-line">
                {jobs.map((j) => (
                  <div key={j.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Link href={`/documents/${j.document_id}`} className="font-medium text-sm hover:underline">
                          {j.filename}
                        </Link>
                        {j.metadata?.attempt ? (
                          <span className="font-mono text-[11px] bg-chip px-2 py-0.5 rounded">
                            attempt {j.metadata.attempt}
                          </span>
                        ) : null}
                      </div>
                      <div className="font-mono text-xs text-mute mt-0.5">
                        stage: {j.stage} · job: {j.job_id || '—'} · {j.duration_ms ? `${j.duration_ms}ms` : '—'}
                      </div>
                      {j.error && (
                        <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-[#F8F2E4] font-mono text-xs text-er">
                          {j.metadata?.error_code ? `${j.metadata.error_code} · ` : ''}
                          {j.error}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <StatusBadge
                        status={j.status === 'completed' ? 'completed' : j.status === 'failed' ? 'failed' : 'processing'}
                      />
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

          {/* Right: "What to do" Diagnostic Guidance & Failed Jobs Summary (job-d.dc.html) */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="ll-card p-5 space-y-2">
              <h2 className="font-display font-semibold text-lg">What to do</h2>
              <p className="text-sm text-ink2 leading-relaxed">
                {latestFailure
                  ? getRecoveryHint(latestFailure.error)
                  : 'All recent background jobs completed cleanly. Failed jobs appear here with recovery advice and one-click retry.'}
              </p>
              {latestFailure && (
                <div className="pt-2 flex gap-2">
                  <a
                    href={getFileUrl(latestFailure.document_id)}
                    target="_blank"
                    rel="noreferrer"
                    className="ll-btn h-9 text-xs flex-1"
                  >
                    Download original
                  </a>
                  <button
                    type="button"
                    onClick={() => handleReprocess(latestFailure.document_id)}
                    className="ll-btn ll-btn-primary h-9 text-xs flex-1"
                  >
                    Reprocess
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
