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
  page_no?: number;
  snippet: string;
  score: number;
  match_mode?: string;
}

function highlightQueryTerms(snippet: string, query: string): React.ReactNode {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!terms.length || !snippet) return snippet;
  const re = new RegExp(`(${terms.join('|')})`, 'gi');
  const parts = snippet.split(re);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="ll-hl">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export default function SearchPage() {
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<'hybrid' | 'keyword' | 'semantic'>('hybrid');
  const [supplier, setSupplier] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [needsReview, setNeedsReview] = useState('');
  const [results, setResults] = useState<SearchHit[]>([]);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [degraded, setDegraded] = useState<string[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    setSearched(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams({ mode });
      if (q.trim()) params.set('q', q.trim());
      if (supplier.trim()) params.set('supplier', supplier.trim());
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);
      if (needsReview) params.set('needs_review', needsReview);

      const res = await apiFetch<{ results: SearchHit[]; durationMs?: number; degraded?: string[] }>(
        `/search?${params.toString()}`,
      );
      setResults(res.results);
      setDurationMs(res.durationMs ?? null);
      setDegraded(res.degraded || []);
    } catch (err) {
      setSearchError((err as Error).message);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1100px] mx-auto space-y-5">
        <header>
          <div className="ll-lbl">Find anything you have read</div>
          <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">Search</h1>
        </header>

        {searchError && (
          <div role="alert" className="ll-card p-3 bg-er-bg border-er/30 text-er text-xs font-medium">
            {searchError}
          </div>
        )}
        {degraded.includes('semantic') && (
          <div role="status" aria-live="polite" className="ll-card p-3 bg-wn-bg border-[#EBC878] text-[#4A2A03] text-xs font-medium">
            Semantic vector search is temporarily degraded — showing PostgreSQL keyword matches.
          </div>
        )}

        <form onSubmit={runSearch} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 h-14 rounded-2xl border-2 border-ink bg-card flex items-center px-4 gap-3">
              <SearchIcon className="w-5 h-5 text-ink shrink-0" />
              <input
                type="search"
                aria-label="Search invoices and extracted text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="late fee for container storage, or INV-2291…"
                className="flex-1 bg-transparent border-0 text-base text-ink focus:outline-none"
              />
            </div>

            {/* Segmented Mode Control (search-d.dc.html: Keyword | Meaning | Both) */}
            <div className="inline-flex h-14 rounded-btn bg-chip p-1 gap-1 self-start">
              {(
                [
                  { id: 'keyword', label: 'Keyword' },
                  { id: 'semantic', label: 'Meaning' },
                  { id: 'hybrid', label: 'Both' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`px-4 rounded-[9px] text-xs font-semibold transition-colors ${
                    mode === m.id ? 'bg-ink text-card' : 'text-ink2'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button type="submit" disabled={loading} className="ll-btn ll-btn-primary h-14 px-6">
              {loading ? 'Searching…' : 'Search'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              aria-label="Filter by supplier"
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="Supplier: any"
              className="h-9 px-3.5 rounded-full border border-line bg-card text-xs"
            />
            <input
              type="date"
              aria-label="Invoice date from"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-9 px-3 rounded-full border border-line bg-card text-xs font-mono"
            />
            <input
              type="date"
              aria-label="Invoice date to"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-9 px-3 rounded-full border border-line bg-card text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => setNeedsReview((v) => (v === 'true' ? '' : 'true'))}
              className={`h-9 px-3.5 rounded-full border text-xs font-medium ${
                needsReview === 'true' ? 'bg-wn-bg border-[#EBC878] text-[#4A2A03]' : 'bg-card border-line text-ink'
              }`}
            >
              Needs review only
            </button>

            {searched && !loading && (
              <span className="ml-auto text-xs text-mute font-mono">
                {results.length} result{results.length === 1 ? '' : 's'}
                {durationMs !== null ? ` in ${(durationMs / 1000).toFixed(2)}s` : ''}
              </span>
            )}
          </div>
        </form>

        <section className="ll-card overflow-hidden">
          {searched && !loading && results.length === 0 ? (
            <div className="p-10 text-center text-sm text-mute">
              No matching documents found. Try switching between Keyword, Meaning, and Both.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {results.map((hit) => {
                const modeLabel =
                  hit.match_mode === 'hybrid'
                    ? 'keyword + meaning'
                    : hit.match_mode === 'semantic'
                    ? 'meaning'
                    : 'keyword';
                return (
                  <Link
                    key={hit.document_id}
                    href={`/documents/${hit.document_id}`}
                    className="block px-6 py-4 hover:bg-paper/60 transition-colors"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-display font-semibold text-lg">{hit.filename}</span>
                      <StatusBadge status={hit.status} />
                      <span className="ml-auto inline-flex items-center h-6 px-2.5 rounded-md bg-chip font-mono text-[11px] text-ink2">
                        {modeLabel} · page {hit.page_no || 1}
                      </span>
                      <ConfidenceMeter value={hit.confidence} />
                    </div>
                    {hit.snippet && (
                      <p className="mt-2 text-sm text-ink2 leading-relaxed">
                        …{highlightQueryTerms(hit.snippet, q)}…
                      </p>
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
