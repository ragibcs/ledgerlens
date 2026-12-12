'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { SkeletonKpiGrid, SkeletonRows } from '@/components/States';
import { StatusBadge } from '@/components/StatusBadge';
import { useToast } from '@/components/ToastProvider';
import { BlueprintPill, NumberTicker, SpotlightCard } from '@/components/ui/GlassPrimitives';
import { apiFetch, getFileUrl } from '@/lib/api';
import { formatRelativeTime } from '@/lib/format';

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
  if (lower.includes('password')) {
    return 'This PDF is password-protected. Ask the sender for an unlocked copy and re-upload.';
  }
  if (lower.includes('truncated') || lower.includes('corrupted') || lower.includes('xref')) {
    return 'This file appears truncated or corrupted, so reprocessing will fail the same way. Request a fresh copy from the sender.';
  }
  if (lower.includes('timeout')) {
    return 'The AI provider timed out. Your file is safe — click Retry or switch providers to reprocess.';
  }
  return 'Review the technical error details below and click Retry to queue a fresh background attempt. Full history is preserved.';
}

function JobsPageContent() {
  const { pushToast } = useToast();
  const [jobs, setJobs] = useState<JobEvent[]>([]);
  const [stats, setStats] = useState<Record<string, number | boolean>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [retryingDocId, setRetryingDocId] = useState<string | null>(null);
  const [confirmReprocessAll, setConfirmReprocessAll] = useState(false);
  const [reprocessingAll, setReprocessingAll] = useState(false);

  const load = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const [jRes, sRes] = await Promise.all([
        apiFetch<{ jobs: JobEvent[] }>('/jobs?limit=60'),
        apiFetch<Record<string, number | boolean>>('/jobs/stats'),
      ]);
      setJobs(jRes.jobs);
      setStats(sRes);
      setLastUpdated(new Date());
      setActionError(null);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void load(false);
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const handleReprocess = async (docId: string, filename: string) => {
    if (retryingDocId === docId) return;
    setRetryingDocId(docId);
    setActionError(null);
    try {
      await apiFetch(`/documents/${docId}/reprocess`, { method: 'POST', body: JSON.stringify({}) });
      pushToast({ tone: 'info', message: `Queued "${filename}" for a fresh processing attempt.` });
      void load(false);
    } catch (err) {
      const msg = (err as Error).message;
      setActionError(msg);
      pushToast({ tone: 'er', message: `Retry failed: ${msg}` });
    } finally {
      setRetryingDocId(null);
    }
  };

  const currentlyFailedDocIds = useMemo(
    () => new Set(jobs.filter((j) => j.document_status === 'failed').map((j) => j.document_id)),
    [jobs],
  );
  const failedDocsCount = currentlyFailedDocIds.size;
  const latestFailure = useMemo(
    () => jobs.find((j) => j.document_status === 'failed' || j.status === 'failed'),
    [jobs],
  );

  const handleReprocessAllFailed = async () => {
    setReprocessingAll(true);
    setActionError(null);
    try {
      const res = await apiFetch<{ reprocessed?: number; queued?: number }>('/jobs/reprocess-failed', {
        method: 'POST',
      });
      const count = res.reprocessed ?? res.queued ?? failedDocsCount;
      setConfirmReprocessAll(false);
      pushToast({
        tone: 'ok',
        message: `Queued ${count} failed document${count === 1 ? '' : 's'} for reprocessing.`,
      });
      void load(false);
    } catch (err) {
      const msg = (err as Error).message;
      setActionError(msg);
      pushToast({ tone: 'er', message: `Bulk reprocess failed: ${msg}` });
    } finally {
      setReprocessingAll(false);
    }
  };

  return (
    <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1260px] mx-auto space-y-6 ll-fade-up">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <BlueprintPill pulse={Number(stats.active ?? 0) > 0}>Background Workers</BlueprintPill>
          <h1 className="font-display font-bold text-3xl md:text-4xl mt-2 text-ink">
            Processing history &amp; <span className="ll-bp-gradient">live jobs</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {lastUpdated && (
            <span className="font-mono text-xs text-mute">Refreshed {formatRelativeTime(lastUpdated)}</span>
          )}
          {failedDocsCount > 0 && (
            <button
              type="button"
              onClick={() => setConfirmReprocessAll(true)}
              className="ll-btn ll-btn-primary h-10 text-xs"
            >
              Reprocess all failed ({failedDocsCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="ll-btn h-10 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      {actionError && (
        <div
          role="alert"
          className="ll-card p-3.5 bg-er-bg border-er/30 text-er text-xs font-medium flex flex-wrap items-center justify-between gap-2"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => void load(true)}
            className="ll-btn h-8 px-3 text-xs bg-field text-er border-er/30"
          >
            Retry
          </button>
        </div>
      )}

      {/* Current Live Queue Snapshot (clearly separated from historical log) */}
      <section aria-label="Current queue snapshot" className="space-y-2">
        <div className="ll-lbl">Current live queue snapshot</div>
        {loading ? (
          <SkeletonKpiGrid count={4} />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: 'Active now', value: Number(stats.active ?? 0), accent: 'text-accent-text' },
              { label: 'Waiting', value: Number(stats.waiting ?? 0), accent: 'text-ink' },
              { label: 'Completed (queue)', value: Number(stats.completed ?? 0), accent: 'text-ok' },
              { label: 'Failed (queue)', value: Number(stats.failed ?? 0), accent: 'text-er' },
            ].map((k) => (
              <SpotlightCard key={k.label} className="p-5">
                <div className="ll-lbl">{k.label}</div>
                <div className={`font-display font-bold text-3xl mt-2 ${k.accent}`}>
                  <NumberTicker value={k.value} />
                </div>
              </SpotlightCard>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Permanent Event History Log */}
        <section className="ll-card overflow-hidden lg:col-span-8">
          <div className="px-6 py-4 border-b border-line flex items-center justify-between">
            <div>
              <h2 className="font-display font-semibold text-xl">Permanent event history</h2>
              <p className="text-xs text-mute mt-0.5">
                Historical stage attempts are retained even after a document succeeds on retry.
              </p>
            </div>
            <span className="font-mono text-xs text-mute shrink-0">kept permanently</span>
          </div>

          {loading ? (
            <SkeletonRows rows={6} />
          ) : jobs.length === 0 ? (
            <div className="p-8 text-sm text-mute text-center">No processing events recorded yet.</div>
          ) : (
            <div className="divide-y divide-line">
              {jobs.map((j) => {
                const isRetrying = retryingDocId === j.document_id;
                return (
                  <div
                    key={j.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start gap-3 justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/documents/${j.document_id}`}
                          className="font-medium text-sm hover:underline"
                        >
                          {j.filename}
                        </Link>
                        {j.metadata?.attempt ? (
                          <span className="font-mono text-[11px] bg-chip px-2 py-0.5 rounded">
                            attempt {j.metadata.attempt}
                          </span>
                        ) : null}
                        <span className="font-mono text-[11px] text-mute">
                          {formatRelativeTime(j.created_at)}
                        </span>
                      </div>
                      <div className="font-mono text-xs text-mute mt-0.5">
                        stage: {j.stage} · job: {j.job_id || '—'} ·{' '}
                        {j.duration_ms ? `${j.duration_ms}ms` : '—'}
                      </div>
                      {j.error && (
                        <div className="mt-2 space-y-1.5">
                          <div className="text-xs text-er-strong leading-relaxed">
                            {getRecoveryHint(j.error)}
                          </div>
                          <details className="rounded-lg bg-chip/60 px-2.5 py-1.5 text-xs">
                            <summary className="cursor-pointer font-medium text-er select-none">
                              Technical error details
                              {j.metadata?.error_code ? ` (${j.metadata.error_code})` : ''}
                            </summary>
                            <div className="mt-1.5 font-mono text-[11px] text-er break-words">{j.error}</div>
                          </details>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <StatusBadge
                        status={
                          j.status === 'completed'
                            ? 'completed'
                            : j.status === 'failed'
                              ? 'failed'
                              : 'processing'
                        }
                      />
                      {j.document_status === 'failed' && (
                        <button
                          type="button"
                          disabled={isRetrying}
                          onClick={() => handleReprocess(j.document_id, j.filename)}
                          className="ll-btn h-8 px-3 text-xs disabled:opacity-50"
                        >
                          {isRetrying ? 'Queuing…' : 'Retry'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: "What to do" Diagnostic Guidance & Failed Jobs Summary */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="ll-card p-5 space-y-2.5">
            <h2 className="font-display font-semibold text-lg">What to do</h2>
            <p className="text-sm text-ink2 leading-relaxed">
              {latestFailure
                ? getRecoveryHint(latestFailure.error)
                : 'All recent background jobs completed cleanly. Failed jobs appear here with recovery advice and one-click retry.'}
            </p>
            {latestFailure && (
              <div className="pt-2 flex flex-wrap gap-2">
                <a
                  href={getFileUrl(latestFailure.document_id)}
                  target="_blank"
                  rel="noreferrer"
                  className="ll-btn h-9 text-xs flex-1"
                >
                  Download original
                </a>
                {
                  <button
                    type="button"
                    disabled={retryingDocId === latestFailure.document_id}
                    onClick={() => handleReprocess(latestFailure.document_id, latestFailure.filename)}
                    className="ll-btn ll-btn-primary h-9 text-xs flex-1 disabled:opacity-50"
                  >
                    {retryingDocId === latestFailure.document_id ? 'Queuing…' : 'Reprocess'}
                  </button>
                }
              </div>
            )}
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmReprocessAll}
        title={`Reprocess ${failedDocsCount} failed document${failedDocsCount === 1 ? '' : 's'}?`}
        description={`This enqueues ${failedDocsCount} currently failed document${failedDocsCount === 1 ? '' : 's'} for a fresh background processing attempt. Historical job records remain preserved.`}
        confirmLabel={`Reprocess ${failedDocsCount} failed`}
        cancelLabel="Cancel"
        busy={reprocessingAll}
        onConfirm={handleReprocessAllFailed}
        onCancel={() => setConfirmReprocessAll(false)}
      />
    </div>
  );
}

export default function JobsPage() {
  return (
    <AppShell>
      <JobsPageContent />
    </AppShell>
  );
}
