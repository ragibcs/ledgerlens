'use client';

import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { ConfidenceMeter, FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { apiFetch, DocumentItem } from '@/lib/api';

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'needs_review', label: 'Needs review' },
  { id: 'completed', label: 'Completed' },
  { id: 'approved', label: 'Approved' },
  { id: 'failed', label: 'Failed' },
];

export default function DocumentsPage() {
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<DocumentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (status !== 'all') params.set('status', status);
    if (q.trim()) params.set('q', q.trim());
    apiFetch<{ items: DocumentItem[]; total: number }>(`/documents?${params.toString()}`)
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
      })
      .finally(() => setLoading(false));
  }, [status, q]);

  return (
    <AppShell>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1200px] mx-auto space-y-5">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="ll-lbl">Documents · {total}</div>
            <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">All invoices & files</h1>
          </div>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by filename, supplier, or invoice no…"
            className="w-full sm:w-80 h-11 px-4 rounded-btn border border-line bg-card text-sm"
          />
        </header>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatus(t.id)}
              className={`h-9 px-4 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                status === t.id
                  ? 'bg-ink text-card border-ink'
                  : 'bg-card text-ink2 border-line hover:border-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <section className="ll-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-sm text-mute">Loading documents…</div>
          ) : items.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <div className="text-sm text-ink2">No documents match this filter.</div>
              <Link href="/upload" className="ll-btn ll-btn-primary">
                Upload documents
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {items.map((doc) => (
                <Link
                  key={doc.id}
                  href={`/documents/${doc.id}`}
                  className="flex flex-col md:flex-row md:items-center gap-3 md:gap-4 px-5 py-4 hover:bg-paper/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <FileTypeChip filename={doc.filename} mime={doc.mime} />
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate">{doc.filename}</div>
                      <div className="font-mono text-xs text-mute truncate">
                        {doc.supplier || '—'} · {doc.invoice_no || 'No ID'} · {doc.invoice_date || 'No date'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between md:justify-end gap-4">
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
