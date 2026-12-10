'use client';

import Link from 'next/link';
import React, { useRef, useState } from 'react';
import { CheckCircle2, FileUp, XCircle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { apiFetch } from '@/lib/api';

interface UploadedResult {
  documentId: string;
  jobId: string;
  filename: string;
  mime: string;
  size: number;
  status: string;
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

export default function UploadPage() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [provider, setProvider] = useState('auto');
  const [model, setModel] = useState('');
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<UploadedResult[]>([]);
  const [error, setError] = useState<string | null>(null);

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

      const res = await apiFetch<{ uploaded: UploadedResult[] }>('/documents', {
        method: 'POST',
        body: form,
      });
      setResults(res.uploaded);
      setFiles([]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <AppShell>
      <div className="px-4 md:px-10 py-6 md:py-8 max-w-[960px] mx-auto space-y-6">
        <header>
          <div className="ll-lbl">Ingest</div>
          <h1 className="font-display font-semibold text-3xl md:text-4xl mt-1">Upload documents</h1>
          <p className="text-sm text-ink2 mt-1">
            Supports PDF (digital or scanned), JPG, PNG, multi-page TIFF, XLSX, XLS, and CSV. Validated strictly by magic bytes.
          </p>
        </header>

        {/* Multi-LLM Provider Selection */}
        <section className="ll-card p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="ll-lbl block mb-1.5">LLM Extraction Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full h-11 px-3 rounded-btn border border-line bg-white text-sm"
            >
              {LLM_PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="ll-lbl block mb-1.5">Model override (optional)</label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="e.g. claude-3-5-sonnet-latest, gemini-2.5-flash, qwen2.5:14b"
              className="w-full h-11 px-3.5 rounded-btn border border-line bg-white text-sm font-mono"
            />
          </div>
        </section>

        {/* Dropzone */}
        <section
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          className="ll-card p-10 border-2 border-dashed border-line hover:border-ink cursor-pointer text-center space-y-3 transition-colors"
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
          <div className="w-12 h-12 rounded-2xl bg-chip mx-auto flex items-center justify-center">
            <FileUp className="w-6 h-6 text-ink" />
          </div>
          <div className="font-display font-semibold text-xl">Drop invoices or spreadsheets here</div>
          <div className="text-xs text-mute font-mono">PDF · JPG · PNG · TIFF · XLSX · XLS · CSV · Max 50 MB each</div>
        </section>

        {error && (
          <div className="ll-card p-4 bg-er-bg text-er text-sm flex items-center gap-2">
            <XCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {files.length > 0 && (
          <section className="ll-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
              <span className="ll-lbl">Queued for upload ({files.length})</span>
              <button
                type="button"
                disabled={uploading}
                onClick={handleUpload}
                className="ll-btn ll-btn-primary h-10 text-sm"
              >
                {uploading ? 'Uploading & enqueueing…' : `Start processing (${files.length})`}
              </button>
            </div>
            <div className="divide-y divide-line">
              {files.map((f, idx) => (
                <div key={`${f.name}-${idx}`} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileTypeChip filename={f.name} />
                    <span className="text-sm font-medium truncate">{f.name}</span>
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

        {results.length > 0 && (
          <section className="ll-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line flex items-center gap-2 text-ok font-medium text-sm">
              <CheckCircle2 className="w-4 h-4" />
              Enqueued {results.length} background job(s)
            </div>
            <div className="divide-y divide-line">
              {results.map((r) => (
                <div key={r.documentId} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{r.filename}</div>
                    <div className="font-mono text-xs text-mute">Job {r.jobId}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={r.status} />
                    <Link href={`/documents/${r.documentId}`} className="ll-btn h-9 text-xs">
                      Open review
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
