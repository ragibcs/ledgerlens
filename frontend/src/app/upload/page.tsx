'use client';

import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';
import { FileUp, XCircle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { apiFetch, getEventsUrl } from '@/lib/api';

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

export default function UploadPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [provider, setProvider] = useState('auto');
  const [model, setModel] = useState('');
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<UploadedResult[]>([]);
  const [rejected, setRejected] = useState<RejectedResult[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Subscribe to SSE progress for every uploaded document in this batch
  useEffect(() => {
    const active = results.filter((r) => r.status === 'queued' || r.status === 'processing');
    if (active.length === 0) return;

    const sources = active.map((item) => {
      const es = new EventSource(getEventsUrl(item.documentId), { withCredentials: true });
      es.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data) as { stage: string; status: string; progress: number; message: string };
          setResults((prev) =>
            prev.map((r) =>
              r.documentId === item.documentId
                ? {
                    ...r,
                    stage: data.stage,
                    progress: data.progress,
                    message: data.message,
                    status: data.stage === 'done' ? data.status : data.status === 'failed' ? 'failed' : 'processing',
                  }
                : r,
            ),
          );
          if (data.stage === 'done' || data.status === 'failed') es.close();
        } catch {
          // ignore
        }
      };
      return es;
    });

    return () => sources.forEach((s) => s.close());
  }, [results]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const dropped = Array.from(e.dataTransfer.files);
    setFiles((prev) => [...prev, ...dropped]);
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
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <AppShell>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1220px] mx-auto space-y-6">
        <header>
          <div className="ll-lbl">New batch</div>
          <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">Feed the ledger.</h1>
          <p className="text-sm text-ink2 mt-1 max-w-[640px]">
            Drop anything that looks like an invoice. Ledgerlight reads it in the background, so you can leave this page and come back.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Dropzone + LLM Config + Trust Cards */}
          <div className="lg:col-span-7 space-y-4">
            <div
              role="button"
              tabIndex={0}
              aria-label="Drop files or choose from your device"
              onDragOver={(e) => e.preventDefault()}
              onDrop={onDrop}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
              className="rounded-[24px] border-2 border-dashed border-[#B8A87F] bg-[#FBF6EA] hover:border-ink p-8 md:p-10 cursor-pointer text-center space-y-4 transition-colors"
            >
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,.xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) {
                    setFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
                  }
                }}
              />
              <div className="w-14 h-14 rounded-2xl bg-card border border-line shadow-sm mx-auto flex items-center justify-center">
                <FileUp className="w-6 h-6 text-ink" />
              </div>
              <div>
                <div className="font-display font-semibold text-2xl">Drop files or a whole batch</div>
                <div className="text-sm text-ink2 mt-1">or choose them from your device</div>
              </div>
              <div className="flex flex-wrap gap-2 justify-center">
                {['PDF', 'JPG', 'PNG', 'TIFF', 'XLSX', 'XLS', 'CSV'].map((ext) => (
                  <span key={ext} className="inline-flex h-7 items-center px-2.5 rounded-lg bg-chip font-mono text-xs text-ink2">
                    {ext}
                  </span>
                ))}
              </div>
            </div>

            {/* Multi-LLM Provider Selection */}
            <section className="ll-card p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="llm-provider-select" className="ll-lbl block mb-1.5">
                  LLM Provider
                </label>
                <select
                  id="llm-provider-select"
                  aria-label="LLM Provider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  className="w-full h-10 px-3 rounded-btn border border-line bg-white text-xs"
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
                  className="w-full h-10 px-3 rounded-btn border border-line bg-white text-xs font-mono"
                />
              </div>
            </section>

            {/* 3 Trust Cards (upload-d.dc.html) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-ink2 leading-relaxed">
              <div className="ll-card p-3.5">
                <b className="text-ink font-semibold block mb-0.5">Checked by content</b>
                We inspect magic bytes, not the filename extension.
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
              <div className="ll-card p-4 bg-er-bg text-er text-sm flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}

            {files.length > 0 && (
              <section className="ll-card overflow-hidden">
                <div className="px-5 py-3 border-b border-line flex items-center justify-between">
                  <span className="ll-lbl">Ready to upload ({files.length})</span>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={handleUpload}
                    className="ll-btn ll-btn-primary h-9 text-xs"
                  >
                    {uploading ? 'Uploading…' : `Upload & process (${files.length})`}
                  </button>
                </div>
                <div className="divide-y divide-line">
                  {files.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="px-5 py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileTypeChip filename={f.name} />
                        <span className="text-xs font-medium truncate">{f.name}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs text-mute">{(f.size / 1024).toFixed(1)} KB</span>
                        <button
                          type="button"
                          onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-xs text-er hover:underline"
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
              <span className="font-mono text-xs text-mute">
                {results.length + rejected.length} file(s)
              </span>
            </div>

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
                          <Link href={`/documents/${r.documentId}`} className="text-sm font-medium truncate hover:underline">
                            {r.filename}
                          </Link>
                          <StatusBadge status={r.status} />
                        </div>
                        {/* 5-dot stage stepper */}
                        <div className="flex items-center mt-2">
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
                          {r.message || `${(r.size / 1024).toFixed(1)} KB · Job ${r.jobId}`}
                          {r.duplicateOf ? ' · Duplicate SHA-256 detected' : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {rejected.map((rej, i) => (
                  <div key={`${rej.filename}-${i}`} className="p-4 bg-[#FBEAE4] flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg bg-er-bg text-er flex items-center justify-center font-mono font-bold shrink-0">
                      !
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate">{rej.filename}</span>
                        <StatusBadge status="rejected" />
                      </div>
                      <div className="text-xs text-[#5A1A0D] mt-1 leading-relaxed">{rej.message}</div>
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
      </div>
    </AppShell>
  );
}
