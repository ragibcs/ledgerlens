'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import { Search as SearchIcon } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfidenceMeter, StatusBadge } from '@/components/StatusBadge';
import { apiFetch } from '@/lib/api';

interface SearchHit {
  document_id: string;
  filename: string;
  status: string;
  supplier: string | null;
  invoice_no: string | null;
  invoice_date: string | null;
  total: string | null;
  currency: string | null;
  confidence: number | null;
  snippet: string;
  score: number;
  match_mode?: string;
}

export default function SearchPage() {
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<'hybrid' | 'keyword' | 'semantic'>('hybrid');
  const [supplier, setSupplier] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [needsReview, setNeedsReview] = useState('');
  const [results, setResults] = useState<SearchHit[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    setSearched(true);
    try {
      const params = new URLSearchParams({ mode });
      if (q.trim()) params.set('q', q.trim());
      if (supplier.trim()) params.set('supplier', supplier.trim());
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);
      if (needsReview) params.set('needs_review', needsReview);

      const res = await apiFetch<{ results: SearchHit[] }>(`/search?${params.toString()}`);
      setResults(res.results);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1100px] mx-auto space-y-6">
        <header>
          <div className="ll-lbl">Hybrid retrieval</div>
          <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">Search documents</h1>
          <p className="text-sm text-ink2 mt-1">
            Combine PostgreSQL full-text search with Qdrant dense vector similarity using Reciprocal Rank Fusion.
          </p>
        </header>

        <form onSubmit={runSearch} className="ll-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <SearchIcon className="w-4 h-4 text-mute absolute left-3.5 top-3.5" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search e.g. 'container handling freight Rotterdam' or 'INV-2291'…"
                className="w-full h-11 pl-10 pr-4 rounded-btn border border-line bg-white text-sm"
              />
            </div>
            <div className="flex rounded-btn border border-line overflow-hidden bg-paper p-1 gap-1">
              {(['hybrid', 'keyword', 'semantic'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                    mode === m ? 'bg-ink text-card' : 'text-ink2'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <button type="submit" disabled={loading} className="ll-btn ll-btn-primary">
              {loading ? 'Searching…' : 'Search'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-line">
            <input
              type="text"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="Supplier filter"
              className="h-10 px-3 rounded-btn border border-line bg-white text-xs"
            />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-10 px-3 rounded-btn border border-line bg-white text-xs font-mono"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-10 px-3 rounded-btn border border-line bg-white text-xs font-mono"
            />
            <select
              value={needsReview}
              onChange={(e) => setNeedsReview(e.target.value)}
              className="h-10 px-3 rounded-btn border border-line bg-white text-xs"
            >
              <option value="">All review states</option>
              <option value="true">Needs review only</option>
              <option value="false">Clean only</option>
            </select>
          </div>
        </form>

        <section className="space-y-3">
          {searched && !loading && results.length === 0 && (
            <div className="ll-card p-8 text-center text-sm text-mute">
              No matching documents found. Try switching between Hybrid, Keyword, and Semantic modes.
            </div>
          )}

          {results.map((hit) => (
            <Link
              key={hit.document_id}
              href={`/documents/${hit.document_id}`}
              className="ll-card p-5 block hover:border-ink transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-base">{hit.filename}</div>
                  <div className="font-mono text-xs text-mute">
                    {hit.supplier || '—'} · {hit.invoice_no || '—'} · {hit.invoice_date || '—'}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs bg-chip px-2 py-1 rounded-md">
                    score {hit.score}
                  </span>
                  <ConfidenceMeter value={hit.confidence} />
                  <StatusBadge status={hit.status} />
                </div>
              </div>
              {hit.snippet && (
                <p className="mt-3 text-xs font-mono text-ink2 bg-paper rounded-lg p-3 line-clamp-2">
                  {hit.snippet}
                </p>
              )}
            </Link>
          ))}
        </section>
      </div>
    </AppShell>
  );
}
