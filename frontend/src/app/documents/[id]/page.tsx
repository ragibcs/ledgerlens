'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Check, RefreshCw, Save } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfidenceMeter, StatusBadge } from '@/components/StatusBadge';
import { apiFetch, DocumentItem, ExtractionDetail } from '@/lib/api';

interface DocumentDetailResponse {
  document: DocumentItem & { sha256: string; last_job_id: string | null };
  pages: Array<{ page_no: number; text: string; ocr_used: boolean; ocr_confidence: number | null; sheet_name: string | null }>;
  history: Array<{ id: string; stage: string; status: string; duration_ms: number | null; error: string | null; created_at: string }>;
}

const PIN_FIELDS: Array<{ key: keyof ExtractionDetail['fields']; pin: number; label: string; mono?: boolean }> = [
  { key: 'invoice_number', pin: 1, label: 'Invoice number', mono: true },
  { key: 'invoice_date', pin: 2, label: 'Invoice date', mono: true },
  { key: 'supplier_name', pin: 3, label: 'Supplier' },
  { key: 'customer_name', pin: 4, label: 'Customer (Bill To)' },
  { key: 'subtotal', pin: 5, label: 'Subtotal', mono: true },
  { key: 'tax', pin: 6, label: 'Tax / VAT', mono: true },
  { key: 'total', pin: 7, label: 'Total due', mono: true },
  { key: 'currency', pin: 8, label: 'Currency', mono: true },
];

export default function DocumentReviewPage() {
  const params = useParams<{ id: string }>();
  const docId = params.id;

  const [detail, setDetail] = useState<DocumentDetailResponse | null>(null);
  const [extraction, setExtraction] = useState<ExtractionDetail | null>(null);
  const [formState, setFormState] = useState<Record<string, string>>({});
  const [showPins, setShowPins] = useState(true);
  const [mobileTab, setMobileTab] = useState<'document' | 'fields' | 'issues'>('fields');
  const [saving, setSaving] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'er'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const docData = await apiFetch<DocumentDetailResponse>(`/documents/${docId}`);
      setDetail(docData);
      try {
        const extData = await apiFetch<ExtractionDetail>(`/documents/${docId}/extraction`);
        setExtraction(extData);
        const initial: Record<string, string> = {};
        for (const f of PIN_FIELDS) {
          initial[f.key] = extData.fields[f.key]?.value ?? '';
        }
        setFormState(initial);
      } catch {
        setExtraction(null);
      }
    } catch (err) {
      setBanner({ type: 'er', text: (err as Error).message });
    }
  }, [docId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const errorFields = useMemo(() => {
    const set = new Set<string>();
    extraction?.validationIssues
      .filter((i) => i.severity === 'error' && !i.resolved)
      .forEach((i) => set.add(i.field));
    return set;
  }, [extraction]);

  // Render source text with Signature Source Pins highlighted in #F6C945 (or red striped on error)
  const highlightedPages = useMemo(() => {
    if (!detail) return [];
    const snippets: Array<{ pin: number; snippet: string; isError: boolean }> = [];
    if (showPins && extraction) {
      for (const f of PIN_FIELDS) {
        const field = extraction.fields[f.key];
        const snip = field?.source || field?.value;
        if (snip && snip.trim().length >= 2) {
          snippets.push({ pin: f.pin, snippet: snip.trim(), isError: errorFields.has(f.key) });
        }
      }
    }

    return detail.pages.map((page) => {
      let html = page.text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

      for (const { pin, snippet, isError } of snippets) {
        const escaped = snippet
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(${escaped})`, 'i');
        const pinCls = isError ? 'll-pin ll-pin-error mr-1' : 'll-pin mr-1';
        const hlCls = isError ? 'll-hl-error' : 'll-hl';
        html = html.replace(re, `<span class="${pinCls}">${pin}</span><mark class="${hlCls}">$1</mark>`);
      }
      return { ...page, html };
    });
  }, [detail, extraction, showPins, errorFields]);

  const handleSave = async () => {
    setSaving(true);
    setBanner(null);
    try {
      const payload: Record<string, string | null> = {};
      for (const f of PIN_FIELDS) {
        payload[f.key] = formState[f.key]?.trim() || null;
      }
      const updated = await apiFetch<ExtractionDetail>(`/documents/${docId}/extraction`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setExtraction(updated);
      setBanner({ type: 'ok', text: 'Corrections saved, audited, and re-validated.' });
      loadData();
    } catch (err) {
      setBanner({ type: 'er', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async () => {
    setBanner(null);
    try {
      await apiFetch(`/documents/${docId}/approve`, { method: 'POST' });
      setBanner({ type: 'ok', text: 'Document approved.' });
      loadData();
    } catch (err) {
      setBanner({ type: 'er', text: (err as Error).message });
    }
  };

  const handleReprocess = async () => {
    setReprocessing(true);
    setBanner(null);
    try {
      await apiFetch(`/documents/${docId}/reprocess`, {
        method: 'POST',
        body: JSON.stringify({ forceExtract: true }),
      });
      setBanner({ type: 'ok', text: 'Reprocessing job enqueued.' });
      loadData();
    } catch (err) {
      setBanner({ type: 'er', text: (err as Error).message });
    } finally {
      setReprocessing(false);
    }
  };

  const doc = detail?.document;

  return (
    <AppShell>
      <div className="flex flex-col min-h-screen">
        {/* Top Review Header */}
        <header className="bg-card border-b border-line px-4 md:px-6 py-4 flex flex-wrap items-center gap-3">
          <Link href="/documents" className="inline-flex items-center gap-1.5 text-sm font-medium text-ink2 hover:text-ink">
            <ArrowLeft className="w-4 h-4" />
            Documents
          </Link>
          <div className="hidden sm:block w-px h-6 bg-line" />
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-semibold text-xl md:text-2xl truncate">
              {doc?.filename || 'Loading document…'}
            </h1>
            {doc && (
              <div className="font-mono text-xs text-mute truncate">
                {doc.source_type} · {doc.page_count} page(s) · {(doc.size / 1024).toFixed(1)} KB
                {doc.processing_ms ? ` · ${(doc.processing_ms / 1000).toFixed(2)}s` : ''}
                {doc.ocr_used ? ' · OCR used' : ' · digital text layer'}
              </div>
            )}
          </div>
          {doc && <StatusBadge status={doc.status} />}
          <div className="flex items-center gap-2 ml-auto">
            <button type="button" onClick={handleReprocess} disabled={reprocessing} className="ll-btn h-10 text-xs">
              <RefreshCw className={`w-3.5 h-3.5 ${reprocessing ? 'animate-spin' : ''}`} />
              Reprocess
            </button>
            <button type="button" onClick={handleApprove} className="ll-btn ll-btn-primary h-10 text-xs">
              <Check className="w-3.5 h-3.5" />
              Approve
            </button>
          </div>
        </header>

        {banner && (
          <div
            className={`mx-4 md:mx-6 mt-4 px-4 py-3 rounded-btn text-sm font-medium ${
              banner.type === 'ok' ? 'bg-ok-bg text-ok' : 'bg-er-bg text-er'
            }`}
          >
            {banner.text}
          </div>
        )}

        {doc?.status === 'failed' && doc.error_message && (
          <div className="mx-4 md:mx-6 mt-4 ll-card p-4 bg-er-bg border-er/30 text-er text-sm flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Document failed processing</div>
              <div className="font-mono text-xs mt-1">{doc.error_message}</div>
            </div>
          </div>
        )}

        {/* Mobile 390px Tab Switcher */}
        <div className="lg:hidden flex border-b border-line bg-card px-4 mt-3">
          {(['document', 'fields', 'issues'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setMobileTab(tab)}
              className={`flex-1 py-3 text-xs font-semibold uppercase tracking-wider border-b-2 ${
                mobileTab === tab ? 'border-ink text-ink' : 'border-transparent text-mute'
              }`}
            >
              {tab}
              {tab === 'issues' && extraction ? ` (${extraction.validationIssues.length})` : ''}
            </button>
          ))}
        </div>

        {/* Desktop Split View / Mobile Tabbed View */}
        <div className="flex-1 p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Pane: Source Document + Signature Source Pins */}
          <section
            className={`ll-card overflow-hidden lg:col-span-6 ${
              mobileTab !== 'document' ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3 text-xs">
              <span className="font-mono text-ink2">
                {detail?.pages.length || 0} page(s)
              </span>
              <label className="inline-flex items-center gap-2 cursor-pointer font-medium select-none">
                <input
                  type="checkbox"
                  checked={showPins}
                  onChange={(e) => setShowPins(e.target.checked)}
                  className="accent-ink w-4 h-4"
                />
                Show where each value came from
              </label>
            </div>
            <div className="bg-[#E9E1D0] p-4 md:p-6 max-h-[75vh] overflow-y-auto space-y-4">
              {highlightedPages.length === 0 ? (
                <div className="bg-white rounded-lg p-8 text-sm text-mute text-center shadow">
                  No parsed text pages available yet.
                </div>
              ) : (
                highlightedPages.map((pg) => (
                  <div key={pg.page_no} className="bg-white rounded-lg shadow-md p-5 md:p-6">
                    <div className="flex items-center justify-between text-[11px] font-mono text-mute border-b border-line pb-2 mb-3">
                      <span>Page {pg.page_no}{pg.sheet_name ? ` · ${pg.sheet_name}` : ''}</span>
                      <span>{pg.ocr_used ? `OCR (${Math.round((pg.ocr_confidence || 0) * 100)}%)` : 'Digital text'}</span>
                    </div>
                    <pre
                      className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-[#2A2F2C]"
                      dangerouslySetInnerHTML={{ __html: pg.html }}
                    />
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Right Pane: Extracted Fields + Validation Issues + Audit Trail */}
          <section className="lg:col-span-6 space-y-5">
            {/* Extracted Fields Card */}
            <div className={`ll-card p-5 space-y-4 ${mobileTab !== 'fields' ? 'hidden lg:block' : 'block'}`}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="ll-lbl">
                    Extracted fields {extraction?.llmProvider ? `· ${extraction.llmProvider}` : ''}
                  </div>
                  <h2 className="font-display font-semibold text-xl mt-0.5">Review & inline edit</h2>
                </div>
                {extraction && <ConfidenceMeter value={extraction.overallConfidence} />}
              </div>

              {!extraction ? (
                <div className="text-sm text-mute py-6">
                  Extraction not available yet. Processing may still be running or failed.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {PIN_FIELDS.map((f) => {
                      const fieldData = extraction.fields[f.key];
                      const hasErr = errorFields.has(f.key);
                      return (
                        <div key={f.key} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                              <span className={`ll-pin ${hasErr ? 'll-pin-error' : ''}`}>{f.pin}</span>
                              {f.label}
                            </span>
                            <span className="font-mono text-[11px] text-mute">
                              {Math.round((fieldData?.confidence ?? 0) * 100)}%
                            </span>
                          </div>
                          <input
                            type="text"
                            value={formState[f.key] ?? ''}
                            onChange={(e) => setFormState((prev) => ({ ...prev, [f.key]: e.target.value }))}
                            placeholder="null"
                            className={`w-full h-10 px-3 rounded-btn border text-sm bg-white ${
                              f.mono ? 'font-mono' : ''
                            } ${hasErr ? 'border-er bg-er-bg/20' : 'border-line'}`}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex items-center justify-between">
                    <span className="text-xs text-mute">
                      Edits are audited with old/new values and re-validated automatically.
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSave}
                      className="ll-btn ll-btn-primary h-10 text-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? 'Saving…' : 'Save corrections'}
                    </button>
                  </div>

                  {/* Line Items */}
                  {extraction.lineItems.length > 0 && (
                    <div className="pt-4 border-t border-line">
                      <div className="ll-lbl mb-2">Line items ({extraction.lineItems.length})</div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-left text-mute border-b border-line">
                              <th className="py-2 pr-2">Description</th>
                              <th className="py-2 text-right">Qty</th>
                              <th className="py-2 text-right">Unit</th>
                              <th className="py-2 text-right">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line/60">
                            {extraction.lineItems.map((li) => (
                              <tr key={li.id}>
                                <td className="py-2 pr-2">{li.description || '—'}</td>
                                <td className="py-2 text-right font-mono">{li.quantity ?? '—'}</td>
                                <td className="py-2 text-right font-mono">{li.unit_price ?? '—'}</td>
                                <td className="py-2 text-right font-mono font-medium">{li.amount ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Validation Issues + Audit Trail */}
            <div className={`space-y-5 ${mobileTab !== 'issues' ? 'hidden lg:block' : 'block'}`}>
              <div className="ll-card p-5 space-y-3">
                <div className="ll-lbl">Validation issues ({extraction?.validationIssues.length ?? 0})</div>
                {!extraction || extraction.validationIssues.length === 0 ? (
                  <div className="text-sm text-ok font-medium">All math, format, and duplicate checks passed.</div>
                ) : (
                  <div className="space-y-2.5">
                    {extraction.validationIssues.map((iss) => (
                      <div
                        key={iss.id}
                        className={`p-3 rounded-btn text-xs flex items-start gap-2.5 ${
                          iss.severity === 'error' ? 'bg-er-bg text-er' : 'bg-wn-bg text-wn'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-mono font-semibold">{iss.code} · {iss.field}</div>
                          <div className="mt-0.5">{iss.message}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {extraction && extraction.corrections.length > 0 && (
                <div className="ll-card p-5 space-y-2.5">
                  <div className="ll-lbl">Audit log ({extraction.corrections.length})</div>
                  <div className="divide-y divide-line text-xs">
                    {extraction.corrections.map((c) => (
                      <div key={c.id} className="py-2 flex flex-wrap justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold">{c.field}</span>:{' '}
                          <span className="line-through text-mute">{c.old_value ?? 'null'}</span> →{' '}
                          <span className="font-mono font-semibold text-ok">{c.new_value ?? 'null'}</span>
                        </div>
                        <span className="font-mono text-mute">{c.user_email || 'reviewer'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
