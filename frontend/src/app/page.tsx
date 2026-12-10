'use client';

import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { ArrowRight, Upload } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfidenceMeter, FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { apiFetch, DocumentItem } from '@/lib/api';

interface SummaryResponse {
  counts: {
    total: number;
    processed: number;
    needsReview: number;
    failed: number;
    queued: number;
    avgProcessingMs: number;
  };
  queue: { healthy: boolean; workers: number; waiting?: number; active?: number };
  recentDocuments: DocumentItem[];
}

export default function DashboardPage() {
  const [data, setData] = useState<SummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<SummaryResponse>('/documents/stats/summary')
      .then(setData)
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell
      reviewCount={data?.counts.needsReview}
      queueHealthy={data?.queue.healthy ?? true}
      workerCount={data?.queue.workers ?? 4}
    >
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1200px] mx-auto space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="ll-lbl">Overview</div>
            <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">
              Document intelligence ledger
            </h1>
          </div>
          <Link href="/upload" className="ll-btn ll-btn-primary">
            <Upload className="w-4 h-4" />
            Upload documents
          </Link>
        </header>

        {error && (
          <div className="ll-card p-4 bg-er-bg border-er/30 text-er text-sm">{error}</div>
        )}

        {/* KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Processed', value: data?.counts.processed ?? 0, tone: 'text-ok' },
            { label: 'Needs review', value: data?.counts.needsReview ?? 0, tone: 'text-wn' },
            { label: 'Failed', value: data?.counts.failed ?? 0, tone: 'text-er' },
            {
              label: 'Avg time',
              value: data?.counts.avgProcessingMs ? `${(data.counts.avgProcessingMs / 1000).toFixed(1)}s` : '—',
              tone: 'text-ink',
            },
          ].map((kpi) => (
            <div key={kpi.label} className="ll-card p-5">
              <div className="ll-lbl">{kpi.label}</div>
              <div className={`font-display font-semibold text-3xl md:text-4xl mt-2 ${kpi.tone}`}>
                {loading ? '…' : kpi.value}
              </div>
            </div>
          ))}
        </section>

        {/* Recent Activity */}
        <section className="ll-card overflow-hidden">
          <div className="px-6 py-4 flex items-center justify-between border-b border-line">
            <div>
              <div className="ll-lbl">Recent activity</div>
              <h2 className="font-display font-semibold text-xl mt-0.5">Latest ingested documents</h2>
            </div>
            <Link
              href="/documents"
              className="text-sm font-medium text-ink inline-flex items-center gap-1 hover:underline"
            >
              View all <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          {loading ? (
            <div className="p-8 text-sm text-mute">Loading recent documents…</div>
          ) : !data || data.recentDocuments.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-ink2">No documents uploaded yet.</p>
              <Link href="/upload" className="ll-btn ll-btn-primary">
                Upload your first invoice
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {data.recentDocuments.map((doc) => (
                <Link
                  key={doc.id}
                  href={`/documents/${doc.id}`}
                  className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 px-5 md:px-6 py-4 hover:bg-paper/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <FileTypeChip filename={doc.filename} mime={doc.mime} />
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate">{doc.filename}</div>
                      <div className="text-xs text-mute font-mono truncate">
                        {doc.supplier || 'Pending extraction'} {doc.invoice_no ? `· ${doc.invoice_no}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <div className="font-mono text-sm font-medium">
                      {doc.total ? `${Number(doc.total).toLocaleString(undefined, { minimumFractionDigits: 2 })} ${doc.currency || ''}` : '—'}
                    </div>
                    <ConfidenceMeter value={doc.confidence} />
                    <StatusBadge status={doc.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
