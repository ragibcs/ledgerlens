'use client';

import Link from 'next/link';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileUp, Loader2, XCircle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { useToast } from '@/components/ToastProvider';
import { apiFetch, getEventsUrl } from '@/lib/api';
import { formatBytes, MAX_BATCH_FILES, MAX_FILE_SIZE_BYTES, SUPPORTED_EXTENSIONS } from '@/lib/format';

interface UploadedResult {
  documentId: string;
  jobId: string;
  filename: string;
  mime: string;
  size: number;
  status: string;
  stage?: string;
  progress?: number;
  message?: string;
  duplicateOf?: string | null;
}

interface RejectedResult {
  filename: string;
  code: string;
  message: string;
}

const LLM_PROVIDERS = [
  { id: 'auto', label: 'Auto (configured fallback chain)' },
  { id: 'anthropic', label: 'Anthropic Claude' },
  { id: 'openai', label: 'OpenAI (GPT-4o)' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'groq', label: 'Groq (Llama 3.3 / 4)' },
  { id: 'openai_compatible', label: 'OpenAI-Compatible (Ollama / vLLM / OpenRouter)' },
  { id: 'heuristic', label: 'Offline Heuristic (zero API cost)' },
];

const STAGES = ['enqueue', 'parse', 'extract', 'validate', 'done'];

function UploadPageContent() {
  const { pushToast } = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [provider, setProvider] = useState('auto');
  const [model, setModel] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [results, setResults] = useState<UploadedResult[]>([]);
  const [rejected, setRejected] = useState<RejectedResult[]>([]);
  const [error, setError] = useState<string | null>(null);

  const activeDocIds = useMemo(
    () =>
      results
        .filter((r) => r.status === 'queued' || r.status === 'processing')
        .map((r) => r.documentId)
        .sort()
        .join(','),
    [results],
  );

  // Warn before closing tab while HTTP upload is in flight
  useEffect(() => {
    if (!uploading) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [uploading]);

  // Subscribe to SSE progress for every active document in this batch without re-opening on every tick
  useEffect(() => {
    if (!activeDocIds) return;
    const ids = activeDocIds.split(',');

    const sources = ids.map((docId) => {
      const es = new EventSource(getEventsUrl(docId), { withCredentials: true });
      es.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data) as {
            stage: string;
            status: string;
            progress: number;
            message: string;
          };
          setResults((prev) =>
            prev.map((r) =>
              r.documentId === docId
                ? {
                    ...r,
                    stage: data.stage,
                    progress: data.progress,
                    message: data.message,
                    status:
                      data.stage === 'done'
                        ? data.status
                        : data.status === 'failed'
                          ? 'failed'
                          : 'processing',
                  }
                : r,
            ),
          );
          if (data.stage === 'done' || data.status === 'failed') es.close();
        } catch {
          // ignore parse error
        }
      };
      return es;
    });

    return () => sources.forEach((s) => s.close());
  }, [activeDocIds]);

  const addCandidateFiles = (incoming: File[]) => {
    setError(null);
    const accepted: File[] = [];
    const clientRejects: RejectedResult[] = [];
    const seenKeys = new Set(files.map((f) => `${f.name}:${f.size}:${f.lastModified}`));

    for (const f of incoming) {
      const ext = f.name.includes('.') ? f.name.split('.').pop()?.toLowerCase() || '' : '';
      const key = `${f.name}:${f.size}:${f.lastModified}`;

      if (f.size === 0) {
        clientRejects.push({
          filename: f.name,
          code: 'EMPTY_FILE',
          message: 'File is empty (0 B) and cannot be processed.',
        });
        continue;
      }
      if (!SUPPORTED_EXTENSIONS.has(ext)) {
        clientRejects.push({
          filename: f.name,
          code: 'UNSUPPORTED_TYPE',
          message: `Unsupported format (.${ext || 'unknown'}). Allowed: PDF, JPG, PNG, TIFF, XLSX, XLS, CSV.`,
        });
        continue;
      }
      if (f.size > MAX_FILE_SIZE_BYTES) {
        clientRejects.push({
          filename: f.name,
          code: 'FILE_TOO_LARGE',
          message: `File is ${formatBytes(f.size)}, which exceeds the 200 MB per-file limit.`,
        });
        continue;
      }
      if (seenKeys.has(key)) {
        clientRejects.push({
          filename: f.name,
          code: 'DUPLICATE_IN_BATCH',
          message: 'This exact file is already queued in your current selection.',
        });
        continue;
      }
      if (files.length + accepted.length >= MAX_BATCH_FILES) {
        clientRejects.push({
          filename: f.name,
          code: 'BATCH_LIMIT',
          message: `Maximum ${MAX_BATCH_FILES} files per upload batch. Upload the current batch first, then add remaining files.`,
        });
        continue;
      }
      seenKeys.add(key);
      accepted.push(f);
    }

    if (accepted.length > 0) {
      setFiles((prev) => [...prev, ...accepted]);
    }
    if (clientRejects.length > 0) {
      setRejected((prev) => [...clientRejects, ...prev]);
      pushToast({
        tone: 'wn',
        message: `${clientRejects.length} file${clientRejects.length === 1 ? '' : 's'} skipped before upload — see details in "This batch".`,
      });
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files);
    addCandidateFiles(dropped);
  };

  const handleUpload = async () => {
    if (files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      files.forEach((f) => form.append('files', f));
      if (provider !== 'auto') form.append('provider', provider);
      if (model.trim()) form.append('model', model.trim());

      const res = await apiFetch<{ uploaded: UploadedResult[]; rejected?: RejectedResult[] }>('/documents', {
        method: 'POST',
        body: form,
      });
      setResults((prev) => [...res.uploaded, ...prev]);
      if (res.rejected?.length) {
        setRejected((prev) => [...res.rejected!, ...prev]);
      }
      setFiles([]);
      const acceptedCount = res.uploaded.length;
      const rejectedCount = res.rejected?.length ?? 0;
      pushToast({
        tone: rejectedCount > 0 ? 'wn' : 'ok',
        message:
          rejectedCount > 0
            ? `${acceptedCount} file(s) queued for processing; ${rejectedCount} rejected.`
            : `${acceptedCount} file${acceptedCount === 1 ? '' : 's'} queued for background processing.`,
      });
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      pushToast({ tone: 'er', message: `Upload failed: ${msg}` });
    } finally {
      setUploading(false);
    }
  };

  const batchSummary = useMemo(() => {
    const completed = results.filter((r) => r.status === 'completed' || r.status === 'approved').length;
    const needsReview = results.filter((r) => r.status === 'needs_review').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    const inProgress = results.filter((r) => r.status === 'queued' || r.status === 'processing').length;
    const firstReview = results.find((r) => r.status === 'needs_review');
    return { completed, needsReview, failed, inProgress, firstReview };
  }, [results]);

  return (
    <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1220px] mx-auto space-y-6">
      <header>
        <div className="ll-lbl">New batch</div>
        <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">Feed the ledger.</h1>
        <p className="text-sm text-ink2 mt-1 max-w-[640px]">
          Drop anything that looks like an invoice. Ledgerlens reads it in the background, so you can leave
          this page once uploading finishes.
        </p>
      </header>

      {
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Dropzone + Advanced LLM Config + Trust Cards */}
          <div className="lg:col-span-7 space-y-4">
            <div
              role="button"
              tabIndex={0}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
              className={`rounded-2xl border-2 border-dashed p-8 md:p-11 cursor-pointer text-center space-y-4 transition-all ${
                dragActive
                  ? 'border-accent bg-accent-soft ring-4 ring-accent/15'
                  : 'border-accent/30 bg-accent-soft/35 hover:border-accent hover:bg-accent-soft/60'
              }`}
            >
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) {
                    addCandidateFiles(Array.from(e.target.files));
                    e.target.value = '';
                  }
                }}
              />
              <div className="w-14 h-14 rounded-2xl bg-card border border-accent/20 shadow-card mx-auto flex items-center justify-center text-accent-text">
                <FileUp className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <div className="font-display font-bold text-2xl text-ink">
                  {dragActive ? 'Release to add files' : 'Drop files or a whole batch'}
                </div>
                <div className="text-sm text-ink2 mt-1">
                  or choose them from your device · up to {MAX_BATCH_FILES} files per batch · 200 MB max each
                </div>
              </div>
              <div className="flex flex-wrap gap-2 justify-center">
                {['PDF', 'JPG', 'PNG', 'TIFF', 'XLSX', 'XLS', 'CSV'].map((ext) => (
                  <span
                    key={ext}
                    className="inline-flex h-7 items-center px-2.5 rounded-lg bg-card border border-line font-mono text-xs font-medium text-ink2"
                  >
                    {ext}
                  </span>
                ))}
              </div>
            </div>

            {/* Collapsible Advanced AI Provider & Model Override */}
            <details className="ll-card group">
              <summary className="px-4 py-3.5 flex items-center justify-between gap-2 cursor-pointer list-none text-xs font-semibold text-ink">
                <div>
                  <span>Advanced: AI provider &amp; model override</span>
                  <span className="ml-2 font-normal text-mute">
                    ({provider === 'auto' ? 'Default: Auto fallback chain' : provider}
                    {model.trim() ? ` · ${model.trim()}` : ''})
                  </span>
                </div>
                <ChevronDown
                  className="w-4 h-4 text-mute transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="px-4 pb-4 pt-2 border-t border-line space-y-3">
                <p className="text-xs text-mute">
                  By default, Auto routes through your configured AI providers and falls back to the offline
                  heuristic extractor if no API key is set.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="llm-provider-select" className="ll-lbl block mb-1.5">
                      LLM Provider
                    </label>
                    <select
                      id="llm-provider-select"
                      aria-label="LLM Provider"
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                      className="w-full h-10 px-3 rounded-btn border border-line bg-field text-xs"
                    >
                      {LLM_PROVIDERS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="llm-model-override" className="ll-lbl block mb-1.5">
                      Model override (optional)
                    </label>
                    <input
                      id="llm-model-override"
                      type="text"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="e.g. gemini-2.5-flash, qwen2.5:14b"
                      className="w-full h-10 px-3 rounded-btn border border-line bg-field text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
            </details>

            {/* 3 Trust Cards (upload-d.dc.html) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-ink2 leading-relaxed">
              <div className="ll-card p-3.5">
                <b className="text-ink font-semibold block mb-0.5">Checked by content</b>
                We inspect magic bytes, not just the filename extension.
              </div>
              <div className="ll-card p-3.5">
                <b className="text-ink font-semibold block mb-0.5">Up to 200 MB each</b>
                Large PDFs fan out in page batches; OCR runs only where needed.
              </div>
              <div className="ll-card p-3.5">
                <b className="text-ink font-semibold block mb-0.5">Duplicates flagged</b>
                Identical SHA-256 hashes are flagged automatically.
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="ll-card p-4 bg-er-bg border-er/30 text-er text-sm flex items-center gap-2"
              >
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {files.length > 0 && (
              <section className="ll-card overflow-hidden">
                <div className="px-5 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
                  <span className="ll-lbl">
                    Ready to upload ({files.length}/{MAX_BATCH_FILES})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => setFiles([])}
                      className="ll-btn h-9 text-xs"
                    >
                      Clear all
                    </button>
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={handleUpload}
                      className="ll-btn ll-btn-primary h-9 text-xs"
                    >
                      {uploading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                      {uploading ? 'Uploading…' : `Upload & process (${files.length})`}
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-line">
                  {files.map((f, idx) => (
                    <div
                      key={`${f.name}-${f.size}-${idx}`}
                      className="px-5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileTypeChip filename={f.name} />
                        <span className="text-xs font-medium truncate">{f.name}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono ll-num text-xs text-mute">{formatBytes(f.size)}</span>
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-xs text-er hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right Column: "This batch" Live Progress & Inline Rejections (upload-d.dc.html) */}
          <section className="ll-card overflow-hidden lg:col-span-5 flex flex-col">
            <div className="px-5 py-4 border-b border-line flex items-center justify-between">
              <h2 className="font-display font-semibold text-xl">This batch</h2>
              <span className="font-mono ll-num text-xs text-mute">
                {results.length + rejected.length} file(s)
              </span>
            </div>

            {(results.length > 0 || rejected.length > 0) && (
              <div className="px-5 py-3 bg-paper/60 border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 font-mono ll-num">
                  {batchSummary.inProgress > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-info-bg text-info font-semibold">
                      {batchSummary.inProgress} running
                    </span>
                  )}
                  {batchSummary.completed > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-ok-bg text-ok font-semibold">
                      {batchSummary.completed} ready
                    </span>
                  )}
                  {batchSummary.needsReview > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-wn-bg text-wn-strong font-semibold">
                      {batchSummary.needsReview} needs review
                    </span>
                  )}
                  {(batchSummary.failed > 0 || rejected.length > 0) && (
                    <span className="px-2 py-0.5 rounded-full bg-er-bg text-er font-semibold">
                      {batchSummary.failed + rejected.length} issue(s)
                    </span>
                  )}
                </div>
                {batchSummary.firstReview && (
                  <Link
                    href={`/documents/${batchSummary.firstReview.documentId}`}
                    className="font-semibold text-ink underline underline-offset-4"
                  >
                    Open first review →
                  </Link>
                )}
              </div>
            )}

            {results.length === 0 && rejected.length === 0 ? (
              <div className="p-8 text-center text-xs text-mute">
                Uploaded files and live pipeline stages will appear here.
              </div>
            ) : (
              <div className="divide-y divide-line">
                {results.map((r) => {
                  const stageIdx = STAGES.indexOf(r.stage || 'enqueue');
                  return (
                    <div key={r.documentId} className="p-4 flex items-start gap-3">
                      <FileTypeChip filename={r.filename} mime={r.mime} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            href={`/documents/${r.documentId}`}
                            className="text-sm font-medium truncate hover:underline"
                          >
                            {r.filename}
                          </Link>
                          <StatusBadge status={r.status} />
                        </div>
                        {/* 5-dot stage stepper */}
                        <div
                          className="flex items-center mt-2"
                          aria-label={`Processing stage: ${r.stage || 'enqueue'}`}
                        >
                          {STAGES.map((st, idx) => (
                            <React.Fragment key={st}>
                              <span
                                className={`w-2.5 h-2.5 rounded-full ${
                                  idx < stageIdx || r.status === 'completed' || r.status === 'needs_review'
                                    ? 'bg-ok'
                                    : idx === stageIdx
                                      ? 'bg-highlighter ring-2 ring-highlighter/40'
                                      : 'bg-line'
                                }`}
                              />
                              {idx < STAGES.length - 1 && <span className="w-4 h-0.5 bg-line" />}
                            </React.Fragment>
                          ))}
                        </div>
                        <div className="text-xs text-mute mt-1.5">
                          {r.message || `${formatBytes(r.size)} · Job ${r.jobId}`}
                          {r.duplicateOf ? ' · Duplicate SHA-256 detected' : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {rejected.map((rej, i) => (
                  <div key={`${rej.filename}-${i}`} className="p-4 bg-er-bg flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg bg-er-bg text-er flex items-center justify-center font-mono font-bold shrink-0">
                      !
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate">{rej.filename}</span>
                        <StatusBadge status="rejected" />
                      </div>
                      <div className="text-xs text-er-strong mt-1 leading-relaxed">{rej.message}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="p-4 border-t border-line flex gap-2.5 mt-auto">
              <Link href="/jobs" className="ll-btn flex-1 h-10 text-xs">
                See job details
              </Link>
              <Link href="/documents" className="ll-btn ll-btn-primary flex-1 h-10 text-xs">
                Go to documents
              </Link>
            </div>
          </section>
        </div>
      }
    </div>
  );
}

export default function UploadPage() {
  return (
    <AppShell>
      <UploadPageContent />
    </AppShell>
  );
}
