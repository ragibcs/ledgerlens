'use client';

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { EmptyDocumentsState, SkeletonRows } from '@/components/States';
import { ConfidenceMeter, FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { apiFetch, DocumentItem } from '@/lib/api';
import { formatMoney } from '@/lib/money';

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'needs_review', label: 'Needs review' },
  { id: 'processing', label: 'Processing' },
  { id: 'approved', label: 'Approved' },
  { id: 'completed', label: 'Completed' },
  { id: 'failed', label: 'Failed' },
];

export default function DocumentsPage() {
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [supplier, setSupplier] = useState('');
  const [page, setPage] = useState(1);
  const limit = 12;

  const [items, setItems] = useState<Array<DocumentItem & { top_issue_code?: string | null }>>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status !== 'all') params.set('status', status);
    if (q.trim()) params.set('q', q.trim());
    if (supplier.trim()) params.set('supplier', supplier.trim());

    apiFetch<{
      items: Array<DocumentItem & { top_issue_code?: string | null }>;
      total: number;
      statusCounts?: Record<string, number>;
    }>(`/documents?${params.toString()}`)
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
        if (res.statusCounts) setStatusCounts(res.statusCounts);
      })
      .finally(() => setLoading(false));
  }, [status, q, supplier, page]);

  useEffect(() => {
    load();
  }, [load]);

  const handleReprocess = async (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    setActionError(null);
    try {
      await apiFetch(`/documents/${id}/reprocess`, { method: 'POST', body: JSON.stringify({}) });
      load();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    setActionError(null);
    try {
      await apiFetch(`/documents/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      load();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const startRow = total === 0 ? 0 : (page - 1) * limit + 1;
  const endRow = Math.min(total, page * limit);

  return (
    <AppShell reviewCount={statusCounts.needs_review}>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1220px] mx-auto space-y-5">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="ll-lbl">{statusCounts.all ?? total} documents</div>
            <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">Documents</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              aria-label="Search filename or invoice number"
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
              placeholder="Search filename or invoice no…"
              className="w-full sm:w-56 h-11 px-3.5 rounded-btn border border-line bg-card text-sm"
            />
            <input
              type="text"
              aria-label="Filter documents by supplier"
              value={supplier}
              onChange={(e) => {
                setPage(1);
                setSupplier(e.target.value);
              }}
              placeholder="Supplier filter…"
              className="w-full sm:w-44 h-11 px-3.5 rounded-btn border border-line bg-card text-sm"
            />
            <Link href="/upload" className="ll-btn ll-btn-primary">
              + Add files
            </Link>
          </div>
        </header>

        {actionError && (
          <div role="alert" className="ll-card p-3 bg-er-bg border-er/30 text-er text-xs font-medium">
            {actionError}
          </div>
        )}

        {/* Status Filter Pills with Live Counts (docs-d.dc.html) */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setPage(1);
                setStatus(t.id);
              }}
              className={`h-9 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap border inline-flex items-center gap-2 transition-colors ${
                status === t.id
                  ? 'bg-ink text-card border-ink'
                  : 'bg-card text-ink2 border-line hover:border-ink'
              }`}
            >
              <span>{t.label}</span>
              {typeof statusCounts[t.id] === 'number' && (
                <span className="font-mono text-[11px] opacity-80">{statusCounts[t.id]}</span>
              )}
            </button>
          ))}
        </div>

        <section className="ll-card overflow-hidden">
          {/* Desktop 6-Column Header (docs-d.dc.html) */}
          <div className="hidden lg:grid grid-cols-[minmax(0,2.3fr)_minmax(0,1.4fr)_110px_145px_140px_120px] gap-4 items-center h-11 px-6 bg-[#F8F2E4] ll-lbl">
            <span>Document</span>
            <span>Supplier</span>
            <span>Date</span>
            <span className="text-right">Total</span>
            <span>Status</span>
            <span>Confidence</span>
          </div>

          {loading ? (
            <SkeletonRows rows={6} />
          ) : items.length === 0 ? (
            <EmptyDocumentsState
              title="No matching documents"
              description="Try clearing your filters or upload new invoices to populate the ledger."
            />
          ) : (
            <div className="divide-y divide-line">
              {items.map((doc) => {
                const hasErrors = (doc.open_issues ?? 0) > 0;
                return (
                  <Link
                    key={doc.id}
                    href={`/documents/${doc.id}`}
                    className={`block lg:grid lg:grid-cols-[minmax(0,2.3fr)_minmax(0,1.4fr)_110px_145px_140px_120px] gap-4 items-center px-5 lg:px-6 py-3.5 hover:bg-paper/70 transition-colors ${
                      hasErrors ? 'bg-[#FFF7E3]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileTypeChip filename={doc.filename} mime={doc.mime} />
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate">{doc.filename}</div>
                        <div className="lg:hidden font-mono text-xs text-mute truncate mt-0.5">
                          {doc.supplier || '—'} · {doc.invoice_no || 'No ID'}
                        </div>
                      </div>
                    </div>

                    <div className="hidden lg:block text-sm truncate text-ink2">{doc.supplier || '—'}</div>

                    <div className={`hidden lg:block font-mono text-xs ${!doc.invoice_date && doc.status === 'needs_review' ? 'text-er' : 'text-ink2'}`}>
                      {doc.invoice_date || (doc.status === 'failed' ? 'n/a' : 'date missing')}
                    </div>

                    <div className="hidden lg:block font-mono ll-num text-xs text-right font-medium">
                      {doc.total ? formatMoney(doc.total, doc.currency) : '—'}
                    </div>

                    <div className="flex items-center justify-between lg:block mt-2.5 lg:mt-0">
                      {doc.status === 'failed' ? (
                        <StatusBadge status="failed" />
                      ) : hasErrors ? (
                        <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-xs font-semibold bg-er-bg text-er">
                          <span className="w-1.5 h-1.5 rounded-full bg-current" />
                          {doc.open_issues} issue{doc.open_issues === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <StatusBadge status={doc.status} />
                      )}
                      <div className="lg:hidden font-mono text-sm font-medium">
                        {doc.total ? formatMoney(doc.total, doc.currency) : ''}
                      </div>
                    </div>

                    <div className="hidden lg:flex items-center justify-end gap-2">
                      {doc.status === 'failed' ? (
                        <button
                          type="button"
                          onClick={(e) => handleReprocess(e, doc.id)}
                          className="min-h-[32px] min-w-[32px] px-2.5 py-1 rounded-btn text-xs font-semibold text-ink underline hover:bg-paper"
                        >
                          Reprocess
                        </button>
                      ) : (
                        <ConfidenceMeter value={doc.confidence} />
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, doc.id)}
                        aria-label={`Delete ${doc.filename}`}
                        className={`min-h-[32px] px-2 py-1 rounded-btn text-xs font-medium transition-colors ${
                          confirmDeleteId === doc.id
                            ? 'bg-er text-white'
                            : 'text-mute hover:text-er hover:bg-er-bg'
                        }`}
                      >
                        {confirmDeleteId === doc.id ? 'Confirm?' : 'Delete'}
                      </button>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}

          {/* Pagination Footer (docs-d.dc.html) */}
          <div className="h-14 border-t border-line px-6 flex items-center justify-between text-xs text-ink2">
            <span>
              Showing {startRow} to {endRow} of {total}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-3.5 rounded-full border border-line bg-card font-medium disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-3.5 rounded-full bg-ink text-card font-medium disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
