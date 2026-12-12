'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, Clock, RefreshCw, Upload, XOctagon } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyDocumentsState, SkeletonKpiGrid, SkeletonRows } from '@/components/States';
import { ConfidenceMeter, FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { useToast } from '@/components/ToastProvider';
import { BlueprintPill, NumberTicker, SpotlightCard } from '@/components/ui/GlassPrimitives';
import { apiFetch, DocumentItem } from '@/lib/api';
import { formatRelativeTime } from '@/lib/format';
import { formatMoney, formatReviewHeadline } from '@/lib/money';

interface SummaryResponse {
  counts: {
    total: number;
    processed: number;
    approved?: number;
    needsReview: number;
    failed: number;
    queued: number;
    avgProcessingMs: number;
    p95ProcessingMs: number;
  };
  analytics?: {
    avgConfidence: number;
    cleanRate: number;
    discrepancyCount: number;
    duplicateCount: number;
    issueBreakdown: Array<{ code: string; count: number }>;
  };
  pipeline: {
    ingest: number;
    read: number;
    extract: number;
    validate: number;
    indexed: number;
    indexFailed?: number;
  };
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

function DashboardContent({
  data,
  error,
  loading,
  refreshing,
  lastUpdated,
  onRefresh,
}: {
  data: SummaryResponse | null;
  error: string | null;
  loading: boolean;
  refreshing: boolean;
  lastUpdated: Date | null;
  onRefresh: () => void;
}) {
  const { pushToast } = useToast();
  const [confirmReprocessOpen, setConfirmReprocessOpen] = useState(false);
  const [reprocessingAll, setReprocessingAll] = useState(false);
  const [, setTick] = useState(0);

  // Keep relative "Updated Xs ago" fresh every 10s
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 10000);
    return () => clearInterval(id);
  }, []);

  const handleReprocessFailed = async () => {
    setReprocessingAll(true);
    try {
      const res = await apiFetch<{ reprocessed?: number; queued?: number }>('/jobs/reprocess-failed', {
        method: 'POST',
      });
      const count = res.reprocessed ?? res.queued ?? data?.counts.failed ?? 0;
      setConfirmReprocessOpen(false);
      pushToast({
        tone: 'ok',
        message: `Queued ${count} failed document${count === 1 ? '' : 's'} for reprocessing.`,
      });
      onRefresh();
    } catch (err) {
      pushToast({ tone: 'er', message: `Failed to queue reprocessing: ${(err as Error).message}` });
    } finally {
      setReprocessingAll(false);
    }
  };

  const unavailable = Boolean(error && !data);
  const reviewCount = data?.counts.needsReview ?? 0;
  const failedCount = data?.counts.failed ?? 0;
  const eyeList =
    (data?.needsReviewDocuments?.length ? data.needsReviewDocuments : data?.recentDocuments) || [];

  return (
    <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1260px] mx-auto space-y-6 ll-fade-up">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <BlueprintPill pulse>Ledgerlens · Overview</BlueprintPill>
            {lastUpdated && (
              <span className="font-mono text-[11px] text-mute">
                Updated {formatRelativeTime(lastUpdated)}
              </span>
            )}
          </div>
          <h1 className="font-display font-bold text-3xl md:text-4xl leading-tight text-ink">
            {unavailable ? 'Workspace metrics temporarily unavailable.' : formatReviewHeadline(reviewCount)}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="ll-btn h-11 text-xs"
            aria-label="Refresh overview"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <Link href="/upload" className="ll-btn ll-btn-primary h-11">
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            Upload invoices
          </Link>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="ll-card p-4 bg-er-bg border-er/30 text-er text-sm font-medium flex flex-wrap items-center justify-between gap-3"
        >
          <span>Could not refresh overview: {error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="ll-btn h-8 px-3 text-xs bg-field border-er/30 text-er"
          >
            Retry
          </button>
        </div>
      )}

      {/* 4 Glass-Neomorph Bento KPI Cards */}
      {loading ? (
        <SkeletonKpiGrid count={4} />
      ) : (
        <section aria-label="Key metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="ll-lbl">Processed</div>
              <span className="w-8 h-8 rounded-xl ll-neo-well flex items-center justify-center text-ok">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex items-baseline gap-2.5 mt-3">
              <span className="font-display font-bold text-4xl leading-none text-ink">
                {unavailable ? '—' : <NumberTicker value={data?.counts.processed ?? 0} />}
              </span>
              <span className="text-xs font-semibold text-ok ll-num">
                {unavailable ? 'unavailable' : `of ${data?.counts.total ?? 0}`}
              </span>
            </div>
          </SpotlightCard>

          <Link
            href="/documents?status=needs_review"
            className="ll-card-interactive ll-spotlight p-5 bg-wn-bg/80 border-wn-edge/70 hover:border-wn"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="ll-lbl text-wn-mid">Needs review</div>
              <span className="w-8 h-8 rounded-xl bg-wn/15 border border-wn-edge/50 flex items-center justify-center text-wn-strong">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex items-baseline gap-2.5 mt-3">
              <span className="font-display font-bold text-4xl leading-none text-wn-strong">
                {unavailable ? '—' : <NumberTicker value={reviewCount} />}
              </span>
              <span className="text-xs font-semibold text-wn-mid">inspect →</span>
            </div>
          </Link>

          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="ll-lbl">Failed</div>
              <span className="w-8 h-8 rounded-xl ll-neo-well flex items-center justify-center text-er">
                <XOctagon className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-3">
              <span className="font-display font-bold text-4xl leading-none text-er">
                {unavailable ? '—' : <NumberTicker value={failedCount} />}
              </span>
              {failedCount > 0 && (
                <button
                  type="button"
                  disabled={reprocessingAll}
                  onClick={() => setConfirmReprocessOpen(true)}
                  className="text-xs font-semibold text-er hover:underline cursor-pointer"
                >
                  {reprocessingAll ? 'Queuing…' : 'Reprocess all'}
                </button>
              )}
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="ll-lbl">Avg time / doc</div>
              <span className="w-8 h-8 rounded-xl ll-neo-well flex items-center justify-center text-accent-text">
                <Clock className="w-4 h-4" aria-hidden="true" />
              </span>
            </div>
            <div className="flex items-baseline gap-2.5 mt-3">
              <span className="font-display font-bold text-4xl leading-none text-ink">
                {data?.counts.avgProcessingMs ? (
                  <NumberTicker value={data.counts.avgProcessingMs / 1000} decimals={1} suffix="s" />
                ) : (
                  '—'
                )}
              </span>
              {data?.counts.p95ProcessingMs ? (
                <span className="text-xs font-mono ll-num text-mute">
                  p95 {(data.counts.p95ProcessingMs / 1000).toFixed(1)}s
                </span>
              ) : null}
            </div>
          </SpotlightCard>
        </section>
      )}

      {/* V2.0 Extraction Accuracy & Financial Discrepancy Bento Strip */}
      {!loading && data?.analytics && (
        <section
          aria-label="Extraction quality and financial discrepancies"
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <SpotlightCard className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="ll-lbl">Extraction confidence</div>
              <span className="font-mono text-xs font-bold text-accent-text ll-num">
                {Math.round((data.analytics.avgConfidence || 0) * 100)}%
              </span>
            </div>
            <div className="h-2 rounded-full ll-neo-well overflow-hidden">
              <div
                className="h-full rounded-full bg-accent transition-all duration-500"
                style={{ width: `${Math.min(100, Math.round((data.analytics.avgConfidence || 0) * 100))}%` }}
              />
            </div>
            <div className="text-[11px] text-mute">
              Clean pass rate:{' '}
              <strong className="text-ink ll-num">{Math.round((data.analytics.cleanRate || 0) * 100)}%</strong> ·{' '}
              Approved: <strong className="text-ok ll-num">{data.counts.approved ?? 0}</strong> · Pending:{' '}
              <strong className="text-ink ll-num">{data.counts.queued}</strong>
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-4 space-y-2 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="ll-lbl">Financial discrepancies &amp; audit alerts</div>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span className="px-2 py-0.5 rounded-full bg-er-bg text-er font-semibold">
                  {data.analytics.discrepancyCount} math/cross-doc
                </span>
                <span className="px-2 py-0.5 rounded-full bg-wn-bg text-wn-strong font-semibold">
                  {data.analytics.duplicateCount} duplicate(s)
                </span>
              </div>
            </div>
            {data.analytics.issueBreakdown.length === 0 ? (
              <div className="text-xs text-ok font-medium">
                Zero unresolved financial discrepancies across current extractions.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {data.analytics.issueBreakdown.slice(0, 6).map((item) => (
                  <Link
                    key={item.code}
                    href="/documents?status=needs_review"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ll-neo-well text-[11px] font-mono text-ink2 hover:text-accent-text transition-colors"
                  >
                    <span>{item.code}</span>
                    <span className="font-bold text-ink">{item.count}</span>
                  </Link>
                ))}
              </div>
            )}
          </SpotlightCard>
        </section>
      )}

      {/* 5-Stage Live Pipeline Thread inside Animated Beam Card */}
      <SpotlightCard as="section" beam className="p-5 md:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-accent-text" aria-hidden="true" />
            <div className="ll-lbl">Live pipeline · end-to-end processing flow</div>
          </div>
          <BlueprintPill pulse>Live auto-refresh</BlueprintPill>
        </div>
        <div
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          role="region"
          aria-label="Live processing pipeline stages"
          className="flex items-center gap-2 mt-5 overflow-x-auto pb-1 focus:outline-none focus:ring-2 focus:ring-accent/30 rounded-lg"
        >
          {[
            {
              label: 'Ingest',
              sub: 'type + hash',
              count: unavailable ? '—' : (data?.pipeline.ingest ?? 0),
              style: 'bg-accent-soft text-accent-text border border-accent/20',
            },
            {
              label: 'Read',
              sub: 'PDF + OCR',
              count: unavailable ? '—' : (data?.pipeline.read ?? 0),
              style: 'bg-accent-soft text-accent-text border border-accent/20',
            },
            {
              label: 'Extract',
              sub: 'LLM fields',
              count: unavailable ? '—' : (data?.pipeline.extract ?? 0),
              style: 'bg-accent text-accent-on ring-4 ring-accent/20 shadow-glow',
            },
            {
              label: 'Validate',
              sub: '11 rules',
              count: unavailable ? '—' : (data?.pipeline.validate ?? 0),
              style: 'bg-accent-soft text-accent-text border border-accent/20',
            },
            {
              label: 'Indexed',
              sub:
                (data?.pipeline.indexFailed ?? 0) > 0
                  ? `${data?.pipeline.indexFailed} index failed`
                  : 'searchable',
              count: unavailable ? '—' : (data?.pipeline.indexed ?? 0),
              style: (data?.pipeline.indexFailed ?? 0) > 0 ? 'bg-wn text-card' : 'bg-ok text-card',
            },
          ].map((stage, idx, arr) => (
            <React.Fragment key={stage.label}>
              <div className="flex items-center gap-3 shrink-0">
                <div
                  className={`w-11 h-11 rounded-full flex items-center justify-center font-display ll-num font-semibold text-lg ${stage.style}`}
                >
                  {stage.count}
                </div>
                <div className="text-xs leading-snug">
                  <div className="font-semibold text-ink">{stage.label}</div>
                  <div className="text-mute">{stage.sub}</div>
                </div>
              </div>
              {idx < arr.length - 1 && (
                <div className="flex-1 min-w-[20px] border-t-2 border-dashed border-lineStrong mx-1" />
              )}
            </React.Fragment>
          ))}
        </div>
      </SpotlightCard>

      {/* Bottom 2-Column Bento Split: Needs your eye + Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <SpotlightCard className="overflow-hidden lg:col-span-8">
          <div className="px-6 py-4 flex items-center justify-between border-b border-line">
            <h2 className="font-display font-semibold text-xl">Needs your eye</h2>
            <Link
              href="/documents"
              className="text-xs font-semibold text-ink inline-flex items-center gap-1 hover:underline"
            >
              View all <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {loading ? (
            <SkeletonRows rows={4} />
          ) : unavailable ? (
            <div className="p-8 text-center text-sm text-ink2 space-y-3">
              <div>Could not load recent documents.</div>
              <button type="button" onClick={onRefresh} className="ll-btn ll-btn-primary h-9 text-xs">
                Retry
              </button>
            </div>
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
                    {'top_issue_code' in doc &&
                    typeof doc.top_issue_code === 'string' &&
                    doc.top_issue_code ? (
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
        </SpotlightCard>

        <SpotlightCard className="p-5 lg:col-span-4 space-y-4">
          <h2 className="font-display font-bold text-xl">Activity</h2>
          {loading ? (
            <SkeletonRows rows={4} />
          ) : !data?.recentActivity?.length ? (
            <div className="text-xs text-mute">No processing events yet.</div>
          ) : (
            <div className="space-y-3.5 text-xs">
              {data.recentActivity.map((ev) => {
                const dot =
                  ev.status === 'failed' ? 'bg-er' : ev.status === 'completed' ? 'bg-ok' : 'bg-highlighter';
                return (
                  <div key={ev.id} className="flex gap-2.5">
                    <span className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${dot}`} />
                    <div className="min-w-0">
                      <Link
                        href={`/documents/${ev.document_id}`}
                        className="font-semibold hover:underline truncate block"
                      >
                        {ev.filename}
                      </Link>
                      <div className="text-ink2">
                        {ev.stage} · {ev.status}
                        {ev.error ? ` — ${ev.error.slice(0, 60)}` : ''}
                      </div>
                      <div className="font-mono text-[11px] text-mute mt-0.5">
                        {formatRelativeTime(ev.created_at)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SpotlightCard>
      </section>

      <ConfirmDialog
        open={confirmReprocessOpen}
        title={`Reprocess ${failedCount} failed document${failedCount === 1 ? '' : 's'}?`}
        description={`This will enqueue ${failedCount} failed document${failedCount === 1 ? '' : 's'} for a fresh background processing attempt. Previous job logs remain preserved.`}
        confirmLabel={`Reprocess ${failedCount} failed`}
        cancelLabel="Cancel"
        busy={reprocessingAll}
        onConfirm={handleReprocessFailed}
        onCancel={() => setConfirmReprocessOpen(false)}
      />
    </div>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState<SummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = useCallback((isManual = false) => {
    if (isManual) setRefreshing(true);
    apiFetch<SummaryResponse>('/documents/stats/summary')
      .then((res) => {
        setData(res);
        setError(null);
        setLastUpdated(new Date());
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(false), 0);
    const timer = setInterval(() => load(false), 8000);
    return () => {
      clearTimeout(t);
      clearInterval(timer);
    };
  }, [load]);

  return (
    <AppShell
      reviewCount={data?.counts.needsReview}
      queueHealthy={data ? data.queue.healthy : null}
      workerCount={data ? data.queue.workers : null}
      stalledCount={data ? (data.queue.stalled ?? null) : null}
    >
      <DashboardContent
        data={data}
        error={error}
        loading={loading}
        refreshing={refreshing}
        lastUpdated={lastUpdated}
        onRefresh={() => load(true)}
      />
    </AppShell>
  );
}
