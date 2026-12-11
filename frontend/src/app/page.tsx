'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Upload } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { EmptyDocumentsState, SkeletonRows } from '@/components/States';
import { ConfidenceMeter, FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { apiFetch, DocumentItem } from '@/lib/api';
import { formatMoney, formatReviewHeadline } from '@/lib/money';

interface SummaryResponse {
  counts: {
    total: number;
    processed: number;
    needsReview: number;
    failed: number;
    queued: number;
    avgProcessingMs: number;
    p95ProcessingMs: number;
  };
  pipeline: { ingest: number; read: number; extract: number; validate: number; indexed: number; indexFailed?: number };
  queue: { healthy: boolean; status?: string; workers: number; stalled?: number };
  needsReviewDocuments: Array<DocumentItem & { top_issue_code?: string | null }>;
  recentDocuments: DocumentItem[];
  recentActivity: Array<{
    id: string;
    document_id: string;
    filename: string;
    stage: string;
    status: string;
    error: string | null;
    created_at: string;
  }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<SummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reprocessingAll, setReprocessingAll] = useState(false);

  const load = useCallback(() => {
    apiFetch<SummaryResponse>('/documents/stats/summary')
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [load]);

  const handleReprocessFailed = async () => {
    setReprocessingAll(true);
    try {
      await apiFetch('/jobs/reprocess-failed', { method: 'POST' });
      load();
    } finally {
      setReprocessingAll(false);
    }
  };

  const reviewCount = data?.counts.needsReview ?? 0;
  const eyeList = (data?.needsReviewDocuments?.length ? data.needsReviewDocuments : data?.recentDocuments) || [];

  return (
    <AppShell
      reviewCount={reviewCount}
      queueHealthy={data ? data.queue.healthy : null}
      workerCount={data ? data.queue.workers : null}
      stalledCount={data ? data.queue.stalled ?? null : null}
    >
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1220px] mx-auto space-y-5">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="ll-lbl">Ledgerlight · Overview</div>
            <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1 leading-tight">
              {formatReviewHeadline(reviewCount)}
            </h1>
          </div>
          <Link href="/upload" className="ll-btn ll-btn-primary">
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            Upload invoices
          </Link>
        </header>

        {error && (
          <div role="alert" className="ll-card p-4 bg-er-bg border-er/30 text-er text-sm font-medium">
            {error}
          </div>
        )}

        {/* 4 KPI Cards (Main.dc.html) */}
        <section aria-label="Key metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="ll-card p-5">
            <div className="ll-lbl">Processed</div>
            <div className="flex items-baseline gap-2.5 mt-2">
              <span className="font-display ll-num font-semibold text-4xl leading-none">
                {loading ? '…' : data?.counts.processed ?? 0}
              </span>
              <span className="text-xs font-medium text-ok ll-num">total {data?.counts.total ?? 0}</span>
            </div>
          </div>

          <Link
            href="/documents?status=needs_review"
            className="ll-card-interactive p-5 bg-wn-bg border-[#EBC878] hover:border-wn"
          >
            <div className="ll-lbl text-[#6F3F05]">Needs review</div>
            <div className="flex items-baseline gap-2.5 mt-2">
              <span className="font-display ll-num font-semibold text-4xl leading-none text-[#4A2A03]">
                {loading ? '…' : reviewCount}
              </span>
              <span className="text-xs font-medium text-[#6F3F05]">click to inspect</span>
            </div>
          </Link>

          <div className="ll-card p-5">
            <div className="ll-lbl">Failed</div>
            <div className="flex items-baseline justify-between gap-2 mt-2">
              <span className="font-display ll-num font-semibold text-4xl leading-none text-er">
                {loading ? '…' : data?.counts.failed ?? 0}
              </span>
              {(data?.counts.failed ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={reprocessingAll}
                  onClick={handleReprocessFailed}
                  className="text-xs font-semibold text-er hover:underline cursor-pointer"
                >
                  {reprocessingAll ? 'Queuing…' : 'Reprocess all'}
                </button>
              )}
            </div>
          </div>

          <div className="ll-card p-5">
            <div className="ll-lbl">Avg time per doc</div>
            <div className="flex items-baseline gap-2.5 mt-2">
              <span className="font-display ll-num font-semibold text-4xl leading-none">
                {loading
                  ? '…'
                  : data?.counts.avgProcessingMs
                  ? `${(data.counts.avgProcessingMs / 1000).toFixed(1)}s`
                  : '—'}
              </span>
              {data?.counts.p95ProcessingMs ? (
                <span className="text-xs font-mono ll-num text-mute">
                  p95 {(data.counts.p95ProcessingMs / 1000).toFixed(1)}s
                </span>
              ) : null}
            </div>
          </div>
        </section>

        {/* 5-Stage Live Pipeline Thread (Main.dc.html) */}
        <section className="ll-card p-5 md:px-7">
          <div className="flex items-center justify-between gap-3">
            <div className="ll-lbl">Live pipeline · every file follows the thread</div>
            <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-xs font-semibold bg-info-bg text-info">
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              Auto-refresh on
            </span>
          </div>
          <div
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            role="region"
            aria-label="Live processing pipeline stages"
            className="flex items-center gap-2 mt-4 overflow-x-auto pb-1 focus:outline-none focus:ring-2 focus:ring-ink/30 rounded-lg"
          >
            {[
              { label: 'Ingest', sub: 'type + hash', count: data?.pipeline.ingest ?? 0, style: 'bg-ink text-card' },
              { label: 'Read', sub: 'PDF + OCR', count: data?.pipeline.read ?? 0, style: 'bg-ink text-card' },
              { label: 'Extract', sub: 'LLM fields', count: data?.pipeline.extract ?? 0, style: 'bg-highlighter text-ledger ring-4 ring-highlighter/30' },
              { label: 'Validate', sub: '11 rules', count: data?.pipeline.validate ?? 0, style: 'bg-ink text-card' },
              {
                label: 'Indexed',
                sub: (data?.pipeline.indexFailed ?? 0) > 0 ? `${data?.pipeline.indexFailed} index failed` : 'searchable',
                count: data?.pipeline.indexed ?? 0,
                style: (data?.pipeline.indexFailed ?? 0) > 0 ? 'bg-wn text-card' : 'bg-ok text-card',
              },
            ].map((stage, idx, arr) => (
              <React.Fragment key={stage.label}>
                <div className="flex items-center gap-3 shrink-0">
                  <div className={`w-11 h-11 rounded-full flex items-center justify-center font-display ll-num font-semibold text-lg ${stage.style}`}>
                    {stage.count}
                  </div>
                  <div className="text-xs leading-snug">
                    <div className="font-semibold text-ink">{stage.label}</div>
                    <div className="text-mute">{stage.sub}</div>
                  </div>
                </div>
                {idx < arr.length - 1 && (
                  <div className="flex-1 min-w-[20px] border-t-2 border-dashed border-[#CDBF9F] mx-1" />
                )}
              </React.Fragment>
            ))}
          </div>
        </section>

        {/* Bottom 2-Column Split: Needs your eye + Activity */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="ll-card overflow-hidden lg:col-span-8">
            <div className="px-6 py-4 flex items-center justify-between border-b border-line">
              <h2 className="font-display font-semibold text-xl">Needs your eye</h2>
              <Link href="/documents" className="text-xs font-semibold text-ink inline-flex items-center gap-1 hover:underline">
                View all <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            {loading ? (
              <SkeletonRows rows={4} />
            ) : eyeList.length === 0 ? (
              <EmptyDocumentsState />
            ) : (
              <div className="divide-y divide-line">
                {eyeList.map((doc) => (
                  <Link
                    key={doc.id}
                    href={`/documents/${doc.id}`}
                    className="flex flex-col sm:flex-row sm:items-center gap-3 px-5 py-3.5 hover:bg-paper/60 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <FileTypeChip filename={doc.filename} mime={doc.mime} />
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate">{doc.filename}</div>
                        <div className="font-mono text-xs text-mute truncate">
                          {doc.supplier || 'Pending extraction'}
                          {doc.total ? ` · ${formatMoney(doc.total, doc.currency)}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3">
                      {'top_issue_code' in doc && typeof doc.top_issue_code === 'string' && doc.top_issue_code ? (
                        <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-xs font-semibold bg-er-bg text-er font-mono">
                          <span className="w-1.5 h-1.5 rounded-full bg-current" />
                          {doc.top_issue_code}
                        </span>
                      ) : (
                        <StatusBadge status={doc.status} />
                      )}
                      <ConfidenceMeter value={doc.confidence} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="ll-card p-5 lg:col-span-4 space-y-4">
            <h2 className="font-display font-semibold text-xl">Activity</h2>
            {loading ? (
              <SkeletonRows rows={4} />
            ) : !data?.recentActivity?.length ? (
              <div className="text-xs text-mute">No processing events yet.</div>
            ) : (
              <div className="space-y-3.5 text-xs">
                {data.recentActivity.map((ev) => {
                  const dot =
                    ev.status === 'failed'
                      ? 'bg-er'
                      : ev.status === 'completed'
                      ? 'bg-ok'
                      : 'bg-highlighter';
                  return (
                    <div key={ev.id} className="flex gap-2.5">
                      <span className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${dot}`} />
                      <div className="min-w-0">
                        <Link href={`/documents/${ev.document_id}`} className="font-semibold hover:underline truncate block">
                          {ev.filename}
                        </Link>
                        <div className="text-ink2">
                          {ev.stage} · {ev.status}
                          {ev.error ? ` — ${ev.error.slice(0, 60)}` : ''}
                        </div>
                        <div className="font-mono text-[11px] text-mute mt-0.5">
                          {new Date(ev.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
