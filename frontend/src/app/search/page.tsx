'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw, Search as SearchIcon, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { SkeletonRows } from '@/components/States';
import { ConfidenceMeter, StatusBadge } from '@/components/StatusBadge';
import { BlueprintPill } from '@/components/ui/GlassPrimitives';
import { apiFetch } from '@/lib/api';
import { SEARCH_MODE_DESCRIPTIONS } from '@/lib/format';
import { formatMoney } from '@/lib/money';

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

type SearchMode = 'hybrid' | 'keyword' | 'semantic';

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

function SearchPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialQ = searchParams.get('q') || '';
  const rawMode = searchParams.get('mode') || 'hybrid';
  const initialMode: SearchMode =
    rawMode === 'keyword' || rawMode === 'semantic' || rawMode === 'hybrid' ? rawMode : 'hybrid';
  const initialSupplier = searchParams.get('supplier') || '';
  const initialDateFrom = searchParams.get('date_from') || '';
  const initialDateTo = searchParams.get('date_to') || '';
  const initialCurrency = searchParams.get('currency') || '';
  const initialAmountMin = searchParams.get('amount_min') || '';
  const initialAmountMax = searchParams.get('amount_max') || '';
  const initialValidationStatus = searchParams.get('validation_status') || '';
  const initialNeedsReview = searchParams.get('needs_review') === 'true' ? 'true' : '';

  const [q, setQ] = useState(initialQ);
  const [mode, setMode] = useState<SearchMode>(initialMode);
  const [supplier, setSupplier] = useState(initialSupplier);
  const [dateFrom, setDateFrom] = useState(initialDateFrom);
  const [dateTo, setDateTo] = useState(initialDateTo);
  const [currency, setCurrency] = useState(initialCurrency);
  const [amountMin, setAmountMin] = useState(initialAmountMin);
  const [amountMax, setAmountMax] = useState(initialAmountMax);
  const [validationStatus, setValidationStatus] = useState(initialValidationStatus);
  const [needsReview, setNeedsReview] = useState(initialNeedsReview);
  const [history, setHistory] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('ledgerlens_search_history_v2');
      return raw ? (JSON.parse(raw) as string[]).slice(0, 6) : [];
    } catch {
      return [];
    }
  });

  const [results, setResults] = useState<SearchHit[]>([]);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [degraded, setDegraded] = useState<string[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const dateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const executeSearch = useCallback(
    async (opts: {
      q: string;
      mode: SearchMode;
      supplier: string;
      dateFrom: string;
      dateTo: string;
      currency: string;
      amountMin: string;
      amountMax: string;
      validationStatus: string;
      needsReview: string;
    }) => {
      if (opts.dateFrom && opts.dateTo && opts.dateFrom > opts.dateTo) {
        setSearchError('The "From" date must be earlier than or equal to the "To" date.');
        return;
      }

      const seq = ++reqSeqRef.current;
      const params = new URLSearchParams({ mode: opts.mode });
      if (opts.q.trim()) params.set('q', opts.q.trim());
      if (opts.supplier.trim()) params.set('supplier', opts.supplier.trim());
      if (opts.dateFrom) params.set('date_from', opts.dateFrom);
      if (opts.dateTo) params.set('date_to', opts.dateTo);
      if (opts.currency.trim()) params.set('currency', opts.currency.trim().toUpperCase());
      if (opts.amountMin.trim()) params.set('amount_min', opts.amountMin.trim());
      if (opts.amountMax.trim()) params.set('amount_max', opts.amountMax.trim());
      if (opts.validationStatus) params.set('validation_status', opts.validationStatus);
      if (opts.needsReview) params.set('needs_review', opts.needsReview);

      if (opts.q.trim()) {
        setHistory((prev) => {
          const next = [opts.q.trim(), ...prev.filter((item) => item !== opts.q.trim())].slice(0, 6);
          try {
            window.localStorage.setItem('ledgerlens_search_history_v2', JSON.stringify(next));
          } catch {
            // ignore storage restrictions
          }
          return next;
        });
      }

      router.replace(`/search?${params.toString()}`, { scroll: false });

      setLoading(true);
      setSearched(true);
      setSearchError(null);
      try {
        const res = await apiFetch<{ results: SearchHit[]; durationMs?: number; degraded?: string[] }>(
          `/search?${params.toString()}`,
        );
        if (seq !== reqSeqRef.current) return;
        setResults(res.results);
        setDurationMs(res.durationMs ?? null);
        setDegraded(res.degraded || []);
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        setSearchError((err as Error).message);
        setResults([]);
      } finally {
        if (seq === reqSeqRef.current) setLoading(false);
      }
    },
    [router],
  );

  // Restore and run search on mount if URL already has query parameters
  useEffect(() => {
    const hasInitialCriteria = Boolean(
      initialQ.trim() ||
        initialSupplier.trim() ||
        initialDateFrom ||
        initialDateTo ||
        initialCurrency ||
        initialAmountMin ||
        initialAmountMax ||
        initialValidationStatus ||
        initialNeedsReview,
    );
    if (!hasInitialCriteria) return;
    const timer = setTimeout(() => {
      void executeSearch({
        q: initialQ,
        mode: initialMode,
        supplier: initialSupplier,
        dateFrom: initialDateFrom,
        dateTo: initialDateTo,
        currency: initialCurrency,
        amountMin: initialAmountMin,
        amountMax: initialAmountMax,
        validationStatus: initialValidationStatus,
        needsReview: initialNeedsReview,
      });
    }, 0);
    return () => clearTimeout(timer);
    // Only auto-run once on initial hydration of URL params
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    void executeSearch({
      q,
      mode,
      supplier,
      dateFrom,
      dateTo,
      currency,
      amountMin,
      amountMax,
      validationStatus,
      needsReview,
    });
  };

  const hasFilters = Boolean(
    q.trim() ||
      supplier.trim() ||
      dateFrom ||
      dateTo ||
      currency.trim() ||
      amountMin.trim() ||
      amountMax.trim() ||
      validationStatus ||
      needsReview ||
      mode !== 'hybrid',
  );

  const clearAll = () => {
    setQ('');
    setMode('hybrid');
    setSupplier('');
    setDateFrom('');
    setDateTo('');
    setCurrency('');
    setAmountMin('');
    setAmountMax('');
    setValidationStatus('');
    setNeedsReview('');
    setResults([]);
    setSearched(false);
    setSearchError(null);
    setDegraded([]);
    router.replace('/search', { scroll: false });
  };

  return (
    <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1140px] mx-auto space-y-6 ll-fade-up">
      <header>
        <BlueprintPill>Hybrid Keyword + Vector Search</BlueprintPill>
        <h1 className="font-display font-bold text-3xl md:text-4xl mt-2 text-ink">
          Search <span className="ll-bp-gradient">every invoice &amp; line item</span>
        </h1>
      </header>

      {degraded.includes('semantic') && (
        <div
          role="status"
          aria-live="polite"
          className="ll-card p-3 bg-wn-bg border-wn-edge text-wn-strong text-xs font-medium"
        >
          Semantic vector search is temporarily degraded — showing PostgreSQL keyword matches.
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 h-14 rounded-2xl ll-card-solid border border-lineStrong focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/20 flex items-center px-4 gap-3 transition-all">
            <SearchIcon className="w-5 h-5 text-accent-text shrink-0" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search invoices and extracted text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="late fee for container storage, or INV-2291…"
              className="flex-1 bg-transparent border-0 text-base text-ink focus:outline-none"
            />
          </div>

          {/* Segmented Mode Control (Keyword | Meaning | Both) */}
          <div
            className="inline-flex h-14 rounded-2xl ll-neo-well p-1.5 gap-1 self-start"
            role="group"
            aria-label="Search mode"
          >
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
                aria-pressed={mode === m.id}
                onClick={() => setMode(m.id)}
                className={`px-4 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                  mode === m.id ? 'bg-accent text-accent-on shadow-sm' : 'text-ink2 hover:text-ink'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={loading || dateRangeInvalid}
            className="ll-btn ll-btn-primary h-14 px-6 disabled:opacity-50"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {loading ? 'Searching…' : 'Search'}
          </button>
        </div>

        <p className="text-xs text-mute">{SEARCH_MODE_DESCRIPTIONS[mode]}</p>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            aria-label="Filter by supplier"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            placeholder="Supplier: any"
            className="h-9 px-3.5 rounded-full border border-line bg-card text-xs"
          />
          <select
            aria-label="Filter by currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="h-9 px-3 rounded-full border border-line bg-card text-xs font-mono"
          >
            <option value="">Currency: any</option>
            {['USD', 'EUR', 'GBP', 'BDT', 'CAD', 'INR', 'AUD'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Minimum invoice amount"
            value={amountMin}
            onChange={(e) => setAmountMin(e.target.value)}
            placeholder="Min amount"
            className="h-9 w-28 px-3 rounded-full border border-line bg-card text-xs font-mono"
          />
          <input
            type="text"
            inputMode="decimal"
            aria-label="Maximum invoice amount"
            value={amountMax}
            onChange={(e) => setAmountMax(e.target.value)}
            placeholder="Max amount"
            className="h-9 w-28 px-3 rounded-full border border-line bg-card text-xs font-mono"
          />
          <select
            aria-label="Filter by validation status"
            value={validationStatus}
            onChange={(e) => setValidationStatus(e.target.value)}
            className="h-9 px-3 rounded-full border border-line bg-card text-xs"
          >
            <option value="">Validation: all</option>
            <option value="clean">Clean (no issues)</option>
            <option value="needs_review">Needs review</option>
            <option value="has_errors">Has math/field errors</option>
            <option value="approved">Approved</option>
          </select>
          <input
            type="date"
            aria-label="Invoice date from"
            aria-invalid={dateRangeInvalid || undefined}
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className={`h-9 px-3 rounded-full border bg-card text-xs font-mono ${
              dateRangeInvalid ? 'border-er text-er' : 'border-line'
            }`}
          />
          <input
            type="date"
            aria-label="Invoice date to"
            aria-invalid={dateRangeInvalid || undefined}
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className={`h-9 px-3 rounded-full border bg-card text-xs font-mono ${
              dateRangeInvalid ? 'border-er text-er' : 'border-line'
            }`}
          />
          <button
            type="button"
            aria-pressed={needsReview === 'true'}
            onClick={() => setNeedsReview((v) => (v === 'true' ? '' : 'true'))}
            className={`h-9 px-3.5 rounded-full border text-xs font-medium cursor-pointer ${
              needsReview === 'true'
                ? 'bg-wn-bg border-wn-edge text-wn-strong'
                : 'bg-card border-line text-ink'
            }`}
          >
            Needs review only
          </button>
          {hasFilters && (
            <button
              type="button"
              onClick={clearAll}
              className="h-9 px-3 rounded-full border border-line bg-card text-xs text-ink2 hover:text-ink inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Clear all
            </button>
          )}

          <span role="status" aria-live="polite" className="ml-auto text-xs text-mute font-mono ll-num">
            {searched && !loading && !searchError
              ? `${results.length} result${results.length === 1 ? '' : 's'}${
                  durationMs !== null ? ` in ${(durationMs / 1000).toFixed(2)}s` : ''
                }`
              : ''}
          </span>
        </div>

        {dateRangeInvalid && (
          <div role="alert" className="text-xs font-medium text-er">
            Date range invalid: the start date must be on or before the end date.
          </div>
        )}
      </form>

      <section className="ll-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={4} />
        ) : searchError ? (
          <div role="alert" className="p-8 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-er-bg text-er mx-auto flex items-center justify-center">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="font-display font-semibold text-xl">Search failed</div>
            <p className="text-sm text-ink2 max-w-[420px] mx-auto">{searchError}</p>
            <button
              type="button"
              onClick={() => handleSubmit()}
              className="ll-btn ll-btn-primary h-10 text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry search
            </button>
          </div>
        ) : !searched ? (
          <div className="p-8 text-center space-y-4">
            <div className="text-sm text-mute max-w-[520px] mx-auto">
              Enter a keyword, invoice number, supplier, or natural-language phrase to search across all
              indexed documents.
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-[11px] font-semibold text-mute uppercase tracking-wider">Try:</span>
              {['freight corridor', 'container handling', 'ATLAS FREIGHT', 'customs'].map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setQ(term);
                    void executeSearch({
                      q: term,
                      mode,
                      supplier,
                      dateFrom,
                      dateTo,
                      currency,
                      amountMin,
                      amountMax,
                      validationStatus,
                      needsReview,
                    });
                  }}
                  className="px-3 py-1 rounded-full ll-neo-well text-xs text-ink2 hover:text-accent-text transition-colors cursor-pointer"
                >
                  {term}
                </button>
              ))}
            </div>
            {history.length > 0 && (
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                <span className="text-[11px] font-semibold text-mute uppercase tracking-wider">Recent:</span>
                {history.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      setQ(term);
                      void executeSearch({
                        q: term,
                        mode,
                        supplier,
                        dateFrom,
                        dateTo,
                        currency,
                        amountMin,
                        amountMax,
                        validationStatus,
                        needsReview,
                      });
                    }}
                    className="px-3 py-1 rounded-full bg-accent-soft text-accent-text text-xs font-medium hover:opacity-85 cursor-pointer"
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : results.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="font-display font-semibold text-xl">No matching documents found</div>
            <p className="text-sm text-ink2 max-w-[440px] mx-auto">
              Try switching between Keyword, Meaning, and Both, or broadening your supplier and date filters.
            </p>
            {hasFilters && (
              <button type="button" onClick={clearAll} className="ll-btn h-9 text-xs">
                Clear all filters
              </button>
            )}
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
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mute font-mono ll-num">
                    {hit.supplier && <span>{hit.supplier}</span>}
                    {hit.invoice_no && <span>#{hit.invoice_no}</span>}
                    {hit.invoice_date && <span>{hit.invoice_date}</span>}
                    {hit.total && (
                      <span className="text-ink font-medium">{formatMoney(hit.total, hit.currency)}</span>
                    )}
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
  );
}

export default function SearchPage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="p-8">
            <SkeletonRows rows={4} />
          </div>
        }
      >
        <SearchPageContent />
      </Suspense>
    </AppShell>
  );
}
