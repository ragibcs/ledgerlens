'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCheck, Download, RefreshCw, Trash2, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyDocumentsState, SkeletonRows } from '@/components/States';
import { ConfidenceMeter, FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { useToast } from '@/components/ToastProvider';
import { BlueprintPill } from '@/components/ui/GlassPrimitives';
import { apiFetch, DocumentItem, getExportUrl } from '@/lib/api';
import { formatMoney } from '@/lib/money';

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'needs_review', label: 'Needs review' },
  { id: 'processing', label: 'Processing' },
  { id: 'approved', label: 'Approved' },
  { id: 'completed', label: 'Completed' },
  { id: 'failed', label: 'Failed' },
];

type SortKey = 'uploaded_desc' | 'uploaded_asc' | 'total_desc' | 'confidence_asc';

function parseScaledDecimal(raw: string | null | undefined): bigint {
  if (!raw) return BigInt(0);
  const cleaned = raw.replace(/,/g, '').trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!m) return BigInt(0);
  const neg = m[1] === '-';
  const whole = BigInt(m[2]);
  const frac = BigInt(((m[3] || '') + '0000').slice(0, 4));
  const val = whole * BigInt(10000) + frac;
  return neg ? -val : val;
}

function DocumentsPageContent({ onReviewCount }: { onReviewCount: (count: number | undefined) => void }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { pushToast } = useToast();

  const initialStatus = searchParams.get('status') || 'all';
  const initialQ = searchParams.get('q') || '';
  const initialSupplier = searchParams.get('supplier') || '';
  const initialPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
  const initialSort = (searchParams.get('sort') as SortKey) || 'uploaded_desc';

  const [status, setStatus] = useState(initialStatus);
  const [qInput, setQInput] = useState(initialQ);
  const [supplierInput, setSupplierInput] = useState(initialSupplier);
  const [debouncedQ, setDebouncedQ] = useState(initialQ);
  const [debouncedSupplier, setDebouncedSupplier] = useState(initialSupplier);
  const [page, setPage] = useState(initialPage);
  const [sort, setSort] = useState<SortKey>(
    ['uploaded_desc', 'uploaded_asc', 'total_desc', 'confidence_asc'].includes(initialSort)
      ? initialSort
      : 'uploaded_desc',
  );
  const limit = 12;

  const [items, setItems] = useState<Array<DocumentItem & { top_issue_code?: string | null }>>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; filename: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmBulkApprove, setConfirmBulkApprove] = useState(false);
  const [bulkApproving, setBulkApproving] = useState(false);

  const reqSeqRef = useRef(0);

  // Debounce text filters (250ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(qInput);
      setDebouncedSupplier(supplierInput);
    }, 250);
    return () => clearTimeout(timer);
  }, [qInput, supplierInput]);

  // Sync active filters to URL query string
  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (status !== 'all') nextParams.set('status', status);
    if (debouncedQ.trim()) nextParams.set('q', debouncedQ.trim());
    if (debouncedSupplier.trim()) nextParams.set('supplier', debouncedSupplier.trim());
    if (page > 1) nextParams.set('page', String(page));
    if (sort !== 'uploaded_desc') nextParams.set('sort', sort);
    const qs = nextParams.toString();
    router.replace(qs ? `/documents?${qs}` : '/documents', { scroll: false });
  }, [status, debouncedQ, debouncedSupplier, page, sort, router]);

  const load = useCallback(() => {
    const seq = ++reqSeqRef.current;
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status !== 'all') params.set('status', status);
    if (debouncedQ.trim()) params.set('q', debouncedQ.trim());
    if (debouncedSupplier.trim()) params.set('supplier', debouncedSupplier.trim());

    setLoading(true);
    setFetchError(null);
    apiFetch<{
      items: Array<DocumentItem & { top_issue_code?: string | null }>;
      total: number;
      statusCounts?: Record<string, number>;
    }>(`/documents?${params.toString()}`)
      .then((res) => {
        if (seq !== reqSeqRef.current) return;
        setItems(res.items);
        setTotal(res.total);
        if (res.statusCounts) {
          setStatusCounts(res.statusCounts);
          onReviewCount(res.statusCounts.needs_review);
        }
      })
      .catch((err: Error) => {
        if (seq !== reqSeqRef.current) return;
        setFetchError(err.message);
      })
      .finally(() => {
        if (seq === reqSeqRef.current) setLoading(false);
      });
  }, [status, debouncedQ, debouncedSupplier, page, onReviewCount]);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const sortedItems = useMemo(() => {
    const copy = [...items];
    if (sort === 'uploaded_asc') {
      copy.sort((a, b) => new Date(a.uploaded_at).getTime() - new Date(b.uploaded_at).getTime());
    } else if (sort === 'total_desc') {
      copy.sort((a, b) => {
        const diff = parseScaledDecimal(b.total) - parseScaledDecimal(a.total);
        return diff > BigInt(0) ? 1 : diff < BigInt(0) ? -1 : 0;
      });
    } else if (sort === 'confidence_asc') {
      copy.sort((a, b) => (a.confidence ?? 2) - (b.confidence ?? 2));
    }
    return copy;
  }, [items, sort]);

  const hasActiveFilters =
    status !== 'all' || Boolean(qInput.trim()) || Boolean(supplierInput.trim()) || sort !== 'uploaded_desc';

  const clearAllFilters = () => {
    setStatus('all');
    setQInput('');
    setSupplierInput('');
    setDebouncedQ('');
    setDebouncedSupplier('');
    setSort('uploaded_desc');
    setPage(1);
  };

  const handleReprocess = async (id: string, filename: string) => {
    setReprocessingId(id);
    try {
      await apiFetch(`/documents/${id}/reprocess`, { method: 'POST', body: JSON.stringify({}) });
      pushToast({ tone: 'info', message: `Queued "${filename}" for reprocessing.` });
      load();
    } catch (err) {
      pushToast({ tone: 'er', message: `Reprocess failed: ${(err as Error).message}` });
    } finally {
      setReprocessingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/documents/${deleteTarget.id}`, { method: 'DELETE' });
      pushToast({ tone: 'ok', message: `Deleted "${deleteTarget.filename}".` });
      setDeleteTarget(null);
      load();
    } catch (err) {
      pushToast({ tone: 'er', message: `Delete failed: ${(err as Error).message}` });
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkApprove = async () => {
    setBulkApproving(true);
    try {
      const res = await apiFetch<{ approved?: number; count?: number }>('/documents/bulk-approve', {
        method: 'POST',
      });
      const n = res.approved ?? res.count ?? 0;
      setConfirmBulkApprove(false);
      pushToast({
        tone: 'ok',
        message:
          n > 0
            ? `Bulk approved ${n} clean invoice${n === 1 ? '' : 's'}.`
            : 'No clean completed invoices waiting for bulk approval.',
      });
      load();
    } catch (err) {
      pushToast({ tone: 'er', message: `Bulk approve failed: ${(err as Error).message}` });
    } finally {
      setBulkApproving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const startRow = total === 0 ? 0 : (page - 1) * limit + 1;
  const endRow = Math.min(total, page * limit);

  return (
    <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1260px] mx-auto space-y-5 ll-fade-up">
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <BlueprintPill>{statusCounts.all ?? total} documents indexed</BlueprintPill>
          <h1 className="font-display font-bold text-3xl md:text-4xl mt-2 text-ink">
            Document <span className="ll-bp-gradient">Ledger</span>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            aria-label="Search filename or invoice number"
            value={qInput}
            onChange={(e) => {
              setPage(1);
              setQInput(e.target.value);
            }}
            placeholder="Search filename or invoice no…"
            className="w-full sm:w-64 h-11 px-3.5 rounded-btn border border-lineStrong bg-field text-sm placeholder:text-mute"
          />
          <input
            type="text"
            aria-label="Filter documents by supplier"
            value={supplierInput}
            onChange={(e) => {
              setPage(1);
              setSupplierInput(e.target.value);
            }}
            placeholder="Supplier filter…"
            className="w-full sm:w-40 h-11 px-3.5 rounded-btn border border-line bg-card text-sm"
          />
          <select
            aria-label="Sort documents"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="h-11 px-3 rounded-btn border border-line bg-card text-xs font-medium"
          >
            <option value="uploaded_desc">Newest first</option>
            <option value="uploaded_asc">Oldest first</option>
            <option value="total_desc">Highest total</option>
            <option value="confidence_asc">Lowest confidence</option>
          </select>
          {hasActiveFilters && (
            <button type="button" onClick={clearAllFilters} className="ll-btn h-11 text-xs">
              <X className="w-3.5 h-3.5" />
              Clear filters
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmBulkApprove(true)}
            className="ll-btn h-11 text-xs"
            title="Approve all completed invoices with zero open validation errors"
          >
            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Bulk approve
          </button>
          <a
            href={getExportUrl('csv')}
            download
            className="ll-btn h-11 text-xs"
            title="Export approved invoices as CSV"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </a>
          <a
            href={getExportUrl('json')}
            download
            className="ll-btn h-11 text-xs"
            title="Export approved invoices as JSON"
          >
            JSON
          </a>
          <Link href="/upload" className="ll-btn ll-btn-primary h-11">
            + Add files
          </Link>
        </div>
      </header>

      {/* Status Filter Pills with Live Counts */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {STATUS_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setPage(1);
              setStatus(t.id);
            }}
            className={`h-9 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap border inline-flex items-center gap-2 transition-colors cursor-pointer ${
              status === t.id
                ? 'bg-accent text-accent-on border-accent shadow-sm'
                : 'bg-card text-ink2 border-line hover:border-accent/50 hover:text-ink'
            }`}
          >
            <span>{t.label}</span>
            {typeof statusCounts[t.id] === 'number' && (
              <span className="font-mono ll-num text-[11px] opacity-85">{statusCounts[t.id]}</span>
            )}
          </button>
        ))}
      </div>

      <section className="ll-card overflow-hidden">
        {/* Desktop 6-Column Header */}
        <div className="hidden lg:grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_110px_140px_135px_150px] gap-4 items-center h-11 px-6 bg-chip/60 ll-lbl">
          <span>Document</span>
          <span>Supplier</span>
          <span>Date</span>
          <span className="text-right">Total</span>
          <span>Status</span>
          <span className="text-right">Confidence / Actions</span>
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : fetchError ? (
          <div role="alert" className="p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-er-bg text-er mx-auto flex items-center justify-center">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="font-display font-semibold text-xl">Could not load documents</div>
            <p className="text-sm text-ink2 max-w-[420px] mx-auto">{fetchError}</p>
            <button type="button" onClick={load} className="ll-btn ll-btn-primary h-10 text-xs">
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : sortedItems.length === 0 ? (
          hasActiveFilters ? (
            <div className="p-10 text-center space-y-3">
              <div className="font-display font-semibold text-xl">No matching documents</div>
              <p className="text-sm text-ink2 max-w-[400px] mx-auto">
                No documents match your active filters. Clear filters to view the full ledger.
              </p>
              <button type="button" onClick={clearAllFilters} className="ll-btn ll-btn-primary h-10 text-xs">
                Clear all filters
              </button>
            </div>
          ) : (
            <EmptyDocumentsState
              title="No documents yet"
              description="Upload your first invoice PDF, scan, or spreadsheet to populate the ledger."
            />
          )
        ) : (
          <div className="divide-y divide-line">
            {sortedItems.map((doc) => {
              const hasErrors = (doc.open_issues ?? 0) > 0;
              return (
                <div
                  key={doc.id}
                  className={`flex flex-col lg:grid lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_110px_140px_135px_150px] gap-3 lg:gap-4 items-stretch lg:items-center px-5 lg:px-6 py-3.5 hover:bg-paper/70 transition-colors ${
                    hasErrors ? 'bg-wn-bg/60' : ''
                  }`}
                >
                  <Link href={`/documents/${doc.id}`} className="flex items-center gap-3 min-w-0 group">
                    <FileTypeChip filename={doc.filename} mime={doc.mime} />
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate group-hover:underline">{doc.filename}</div>
                      <div className="lg:hidden font-mono text-xs text-mute truncate mt-0.5">
                        {doc.supplier || '—'} · {doc.invoice_no || 'No ID'}
                      </div>
                    </div>
                  </Link>

                  <div className="hidden lg:block text-sm truncate text-ink2">{doc.supplier || '—'}</div>

                  <div
                    className={`hidden lg:block font-mono text-xs ${!doc.invoice_date && doc.status === 'needs_review' ? 'text-er' : 'text-ink2'}`}
                  >
                    {doc.invoice_date || (doc.status === 'failed' ? 'n/a' : 'date missing')}
                  </div>

                  <div className="hidden lg:block font-mono ll-num text-xs text-right font-medium">
                    {doc.total ? formatMoney(doc.total, doc.currency) : '—'}
                  </div>

                  <div className="flex items-center justify-between lg:block">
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
                    <div className="lg:hidden font-mono ll-num text-sm font-medium">
                      {doc.total ? formatMoney(doc.total, doc.currency) : ''}
                    </div>
                  </div>

                  <div className="flex items-center justify-between lg:justify-end gap-2 pt-1 lg:pt-0 border-t border-line/60 lg:border-0">
                    <div className="flex items-center gap-2">
                      {doc.status === 'failed' ? (
                        <button
                          type="button"
                          disabled={reprocessingId === doc.id}
                          onClick={() => handleReprocess(doc.id, doc.filename)}
                          className="min-h-[32px] px-2.5 py-1 rounded-btn text-xs font-semibold text-ink underline hover:bg-paper cursor-pointer disabled:opacity-50"
                        >
                          {reprocessingId === doc.id ? 'Queuing…' : 'Reprocess'}
                        </button>
                      ) : (
                        <ConfidenceMeter value={doc.confidence} />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/documents/${doc.id}`}
                        className="lg:hidden min-h-[32px] px-2.5 py-1 rounded-btn text-xs font-semibold text-ink bg-chip"
                      >
                        Review
                      </Link>
                      {
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ id: doc.id, filename: doc.filename })}
                          aria-label={`Delete ${doc.filename}`}
                          title={`Delete ${doc.filename}`}
                          className="min-h-[32px] min-w-[32px] px-2 py-1 rounded-btn text-xs font-medium text-mute hover:text-er hover:bg-er-bg transition-colors inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      }
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination Footer */}
        <div className="h-14 border-t border-line px-6 flex items-center justify-between text-xs text-ink2">
          <span className="font-mono ll-num">
            Showing {startRow} to {endRow} of {total}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 px-3.5 rounded-full border border-line bg-card font-medium disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-3.5 rounded-full bg-ink text-card font-medium disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete document permanently?"
        description={`"${deleteTarget?.filename || ''}" and its extracted fields, validation history, and uploaded file will be permanently removed. This cannot be undone.`}
        confirmLabel="Delete permanently"
        cancelLabel="Cancel"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={confirmBulkApprove}
        title="Bulk approve all clean documents?"
        description="This approves every completed invoice that has zero open validation issues. Documents with warnings, errors, or missing fields remain in review."
        confirmLabel="Approve clean documents"
        cancelLabel="Cancel"
        busy={bulkApproving}
        onConfirm={handleBulkApprove}
        onCancel={() => setConfirmBulkApprove(false)}
      />
    </div>
  );
}

export default function DocumentsPage() {
  const [reviewCount, setReviewCount] = useState<number | undefined>(undefined);
  return (
    <AppShell reviewCount={reviewCount}>
      <Suspense
        fallback={
          <div className="p-8">
            <SkeletonRows rows={6} />
          </div>
        }
      >
        <DocumentsPageContent onReviewCount={setReviewCount} />
      </Suspense>
    </AppShell>
  );
}
