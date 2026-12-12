'use client';

import Link from 'next/link';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Cpu,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FileTypeChip, StatusBadge } from '@/components/StatusBadge';
import { useToast } from '@/components/ToastProvider';
import { BlueprintPill, SpotlightCard } from '@/components/ui/GlassPrimitives';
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

const STAGES = [
  { key: 'enqueue', label: 'Queue' },
  { key: 'parse', label: 'OCR / Read' },
  { key: 'extract', label: 'AI Extract' },
  { key: 'validate', label: 'Validate' },
  { key: 'done', label: 'Ready' },
];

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

  const totalStagedBytes = useMemo(() => files.reduce((acc, f) => acc + f.size, 0), [files]);

  const batchSummary = useMemo(() => {
    const completed = results.filter((r) => r.status === 'completed' || r.status === 'approved').length;
    const needsReview = results.filter((r) => r.status === 'needs_review').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    const inProgress = results.filter((r) => r.status === 'queued' || r.status === 'processing').length;
    const firstReview = results.find((r) => r.status === 'needs_review' || r.status === 'completed');
    return { completed, needsReview, failed, inProgress, firstReview };
  }, [results]);

  // Dynamic 3-step visual guide indicator
  const activeStep = results.length > 0 ? 3 : files.length > 0 ? 2 : 1;

  return (
    <div className="px-4 md:px-10 py-6 md:py-8 max-w-[1260px] mx-auto space-y-6 ll-fade-up">
      {/* Header + Quick Settings shortcut */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <BlueprintPill pulse={batchSummary.inProgress > 0}>
              {batchSummary.inProgress > 0
                ? `${batchSummary.inProgress} processing live`
                : 'Upload Studio'}
            </BlueprintPill>
            <span className="font-mono text-[11px] text-mute">
              Up to {MAX_BATCH_FILES} files · 200 MB each
            </span>
          </div>
          <h1 className="font-display font-bold text-3xl md:text-4xl tracking-tight text-ink">
            Drop invoices, <span className="ll-bp-gradient">we handle the rest.</span>
          </h1>
          <p className="text-sm text-ink2 mt-1.5 max-w-[640px]">
            Select PDFs, scanned photos, or spreadsheets. Extraction runs asynchronously in background workers
            with OCR, multi-LLM routing, and 11 exact Decimal validation rules.
          </p>
        </div>
        <Link href="/settings" className="ll-btn h-10 text-xs self-start sm:self-auto">
          <Cpu className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
          Configure AI keys
        </Link>
      </header>

      {/* Guided 3-Step Horizontal Bento Strip */}
      <nav aria-label="Upload workflow steps" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          {
            step: 1,
            title: '1. Choose or drop files',
            desc: 'PDF, PNG/JPG scans, or XLSX/CSV',
          },
          {
            step: 2,
            title: '2. Start AI extraction',
            desc: 'Background OCR + structured fields',
          },
          {
            step: 3,
            title: '3. Inspect & approve',
            desc: 'Source Pins & instant CSV/JSON export',
          },
        ].map((item) => {
          const isCurrent = activeStep === item.step;
          const isDone = activeStep > item.step;
          return (
            <div
              key={item.step}
              className={`ll-card px-4 py-3.5 flex items-center gap-3 transition-all ${
                isCurrent
                  ? 'border-accent/60 ring-2 ring-accent/20'
                  : isDone
                    ? 'border-ok/40'
                    : ''
              }`}
            >
              <span
                className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                  isDone
                    ? 'bg-ok text-card'
                    : isCurrent
                      ? 'bg-accent text-accent-on shadow-glow'
                      : 'll-neo-well text-mute'
                }`}
              >
                {isDone ? <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> : `0${item.step}`}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-ink truncate">{item.title}</div>
                <div className="text-[11px] text-mute truncate">{item.desc}</div>
              </div>
            </div>
          );
        })}
      </nav>

      {/* Main 12-Col Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (7 cols): Animated Beam Dropzone + Staged Queue + AI Override + Trust Bento */}
        <div className="lg:col-span-7 space-y-5">
          {/* Interactive Glass Dropzone inside Animated Border Beam */}
          <div
            className={`ll-beam-ring rounded-[20px] p-[1.5px] transition-transform duration-200 ${
              dragActive ? 'scale-[1.01]' : ''
            }`}
          >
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
              className={`relative z-[1] rounded-[18.5px] p-7 md:p-10 cursor-pointer text-center space-y-5 transition-all ll-card-solid border-0 shadow-none ${
                dragActive ? 'ring-4 ring-accent/25' : ''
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

              {/* Floating Neomorph-Glass Upload Emblem */}
              <div className="mx-auto w-16 h-16 rounded-2xl ll-neo-well flex items-center justify-center text-accent-text ll-float">
                <FileUp className="w-7 h-7" strokeWidth={2.1} aria-hidden="true" />
              </div>

              <div className="space-y-1.5">
                <div className="font-display font-bold text-2xl md:text-[26px] text-ink">
                  {dragActive ? 'Release to drop your files' : 'Drag & drop invoices here'}
                </div>
                <p className="text-sm text-ink2 max-w-[440px] mx-auto">
                  Drop a single receipt or up to {MAX_BATCH_FILES} invoices at once — digital PDFs, camera
                  scans, or Excel spreadsheets.
                </p>
              </div>

              {/* Explicit Browse Button so users immediately see click action */}
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <span className="ll-btn ll-btn-primary h-11 px-5 text-sm pointer-events-none">
                  <FolderOpen className="w-4 h-4" aria-hidden="true" />
                  Browse files from device
                </span>
              </div>

              {/* Categorised Format Chips */}
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-ink2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ll-neo-well">
                  <FileText className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
                  PDF (1–1,000+ pages)
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ll-neo-well">
                  <ImageIcon className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
                  PNG · JPG · TIFF (OCR)
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ll-neo-well">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
                  XLSX · XLS · CSV
                </span>
              </div>
            </div>
          </div>

          {/* Staged Files Queue — immediately visible right below dropzone! */}
          {files.length > 0 && (
            <SpotlightCard as="section" className="overflow-hidden border-accent/40 ll-fade-up">
              <div className="px-5 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="ll-lbl text-accent-text">
                    Ready to extract ({files.length}/{MAX_BATCH_FILES})
                  </div>
                  <div className="font-mono ll-num text-xs text-mute mt-0.5">
                    Total batch size: {formatBytes(totalStagedBytes)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => setFiles([])}
                    className="ll-btn h-10 text-xs"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={handleUpload}
                    className="ll-btn ll-btn-primary h-10 px-4 text-xs"
                  >
                    {uploading ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                    )}
                    {uploading ? 'Uploading batch…' : `Upload & process (${files.length})`}
                  </button>
                </div>
              </div>
              <div className="divide-y divide-line max-h-[300px] overflow-y-auto">
                {files.map((f, idx) => (
                  <div
                    key={`${f.name}-${f.size}-${idx}`}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-hover/60 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileTypeChip filename={f.name} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink truncate">{f.name}</div>
                        <div className="font-mono ll-num text-[11px] text-mute">{formatBytes(f.size)}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove ${f.name}`}
                      className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-xs font-semibold text-er hover:bg-er-bg transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </SpotlightCard>
          )}

          {error && (
            <div
              role="alert"
              className="ll-card p-4 bg-er-bg border-er/30 text-er text-sm flex items-center gap-2.5"
            >
              <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Collapsible Advanced AI Provider & Model Override */}
          <details className="ll-card group">
            <summary className="px-5 py-3.5 flex items-center justify-between gap-2 cursor-pointer list-none text-xs font-semibold text-ink">
              <div className="flex flex-wrap items-center gap-2">
                <Cpu className="w-4 h-4 text-accent-text shrink-0" aria-hidden="true" />
                <span>AI Engine Override</span>
                <span className="font-mono text-[11px] font-normal px-2 py-0.5 rounded-full ll-neo-well text-ink2">
                  {provider === 'auto' ? 'Auto fallback chain' : provider}
                  {model.trim() ? ` · ${model.trim()}` : ''}
                </span>
              </div>
              <ChevronDown
                className="w-4 h-4 text-mute transition-transform group-open:rotate-180 shrink-0"
                aria-hidden="true"
              />
            </summary>
            <div className="px-5 pb-5 pt-3 border-t border-line space-y-3">
              <p className="text-xs text-ink2 leading-relaxed">
                Leave on <strong>Auto</strong> to use your configured LLM chain from{' '}
                <Link href="/settings" className="text-accent-text underline underline-offset-2 font-semibold">
                  Settings
                </Link>
                , or override a specific provider &amp; model for this batch only.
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
                    className="ll-input h-10 px-3 text-xs"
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
                    className="ll-input h-10 px-3 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
          </details>

          {/* 3 Glass-Neomorph Trust Bento Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-ink2 leading-relaxed">
            <SpotlightCard className="p-4 space-y-1.5">
              <div className="w-8 h-8 rounded-xl ll-neo-well flex items-center justify-center text-accent-text">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <b className="text-ink font-semibold block">Verified by magic bytes</b>
              <span>Inspects real binary headers, never blindly trusts extensions.</span>
            </SpotlightCard>
            <SpotlightCard className="p-4 space-y-1.5">
              <div className="w-8 h-8 rounded-xl ll-neo-well flex items-center justify-center text-accent-text">
                <Layers className="w-4 h-4" aria-hidden="true" />
              </div>
              <b className="text-ink font-semibold block">Large PDF streaming</b>
              <span>Up to 200 MB per file; smart OCR triggers only on scanned pages.</span>
            </SpotlightCard>
            <SpotlightCard className="p-4 space-y-1.5">
              <div className="w-8 h-8 rounded-xl ll-neo-well flex items-center justify-center text-accent-text">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </div>
              <b className="text-ink font-semibold block">Zero-hallucination check</b>
              <span>11 exact Decimal math rules &amp; automatic SHA-256 dedupe.</span>
            </SpotlightCard>
          </div>
        </div>

        {/* Right Column (5 cols): Sticky Live Progress Studio ("This batch") */}
        <SpotlightCard as="section" className="overflow-hidden lg:col-span-5 lg:sticky lg:top-6 flex flex-col">
          <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-lg text-ink">This batch</h2>
              <p className="text-[11px] text-mute">Real-time SSE worker progress</p>
            </div>
            <span className="font-mono ll-num text-xs px-2.5 py-1 rounded-full ll-neo-well text-ink2 font-semibold">
              {results.length + rejected.length} file(s)
            </span>
          </div>

          {(results.length > 0 || rejected.length > 0) && (
            <div className="px-5 py-3 bg-paperDeep/40 border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 font-mono ll-num">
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
                    {batchSummary.needsReview} review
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
                  className="font-semibold text-accent-text inline-flex items-center gap-1 hover:underline"
                >
                  Open review <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>
          )}

          {results.length === 0 && rejected.length === 0 ? (
            <div className="p-6 space-y-4">
              <div className="ll-neo-well rounded-2xl p-5 text-center space-y-2">
                <div className="font-display font-semibold text-sm text-ink">
                  Waiting for your first file
                </div>
                <p className="text-xs text-mute leading-relaxed">
                  Once you click <strong>Upload &amp; process</strong>, each file streams live progress across
                  all 5 extraction stages right here.
                </p>
              </div>
              <div className="space-y-2">
                <div className="ll-lbl">Automatic pipeline stages</div>
                {STAGES.map((st, idx) => (
                  <div
                    key={st.key}
                    className="flex items-center justify-between text-xs px-3 py-2 rounded-xl border border-line/70 bg-paper/40"
                  >
                    <span className="flex items-center gap-2 font-medium text-ink2">
                      <span className="font-mono text-[10px] text-accent-text font-bold">0{idx + 1}</span>
                      {st.label}
                    </span>
                    <span className="text-[11px] text-mute">
                      {idx === 0
                        ? 'SHA-256 + magic bytes'
                        : idx === 1
                          ? 'PyMuPDF + Tesseract OCR'
                          : idx === 2
                            ? 'Multi-LLM JSON schema'
                            : idx === 3
                              ? '11 Decimal rules'
                              : 'Qdrant vector indexed'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-line max-h-[460px] overflow-y-auto">
              {results.map((r) => {
                const stageIdx = Math.max(
                  0,
                  STAGES.findIndex((s) => s.key === (r.stage || 'enqueue')),
                );
                const isFinished =
                  r.status === 'completed' || r.status === 'approved' || r.status === 'needs_review';
                const pct = isFinished ? 100 : Math.max(12, Math.min(95, r.progress ?? (stageIdx + 1) * 20));
                return (
                  <div key={r.documentId} className="p-4 space-y-2.5 hover:bg-hover/40 transition-colors">
                    <div className="flex items-start gap-3">
                      <FileTypeChip filename={r.filename} mime={r.mime} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            href={`/documents/${r.documentId}`}
                            className="text-sm font-semibold text-ink truncate hover:text-accent-text transition-colors"
                          >
                            {r.filename}
                          </Link>
                          <StatusBadge status={r.status} />
                        </div>

                        {/* Smooth animated progress bar */}
                        <div className="mt-2 h-1.5 w-full rounded-full ll-neo-well overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              r.status === 'failed'
                                ? 'bg-er'
                                : isFinished
                                  ? 'bg-ok'
                                  : 'bg-accent'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        {/* 5-stage visual dots */}
                        <div
                          className="flex items-center justify-between mt-2 text-[10px] font-mono text-mute"
                          aria-label={`Processing stage: ${r.stage || 'enqueue'}`}
                        >
                          {STAGES.map((st, idx) => {
                            const done = idx < stageIdx || isFinished;
                            const active = idx === stageIdx && !isFinished && r.status !== 'failed';
                            return (
                              <span
                                key={st.key}
                                className={`inline-flex items-center gap-1 ${
                                  done
                                    ? 'text-ok font-semibold'
                                    : active
                                      ? 'text-accent-text font-semibold'
                                      : 'text-mute'
                                }`}
                              >
                                <span
                                  className={`w-2 h-2 rounded-full ${
                                    done ? 'bg-ok' : active ? 'bg-accent animate-pulse' : 'bg-lineStrong'
                                  }`}
                                />
                                <span className="hidden sm:inline">{st.label}</span>
                              </span>
                            );
                          })}
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-2">
                          <div className="text-[11px] text-mute truncate">
                            {r.message || `${formatBytes(r.size)} · Job ${r.jobId}`}
                            {r.duplicateOf ? ' · Duplicate SHA-256 detected' : ''}
                          </div>
                          {isFinished && (
                            <Link
                              href={`/documents/${r.documentId}`}
                              className="text-xs font-semibold text-accent-text inline-flex items-center gap-1 hover:underline shrink-0"
                            >
                              Inspect <ArrowRight className="w-3 h-3" aria-hidden="true" />
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {rejected.map((rej, i) => (
                <div key={`${rej.filename}-${i}`} className="p-4 bg-er-bg/80 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-er-bg border border-er/30 text-er flex items-center justify-center font-mono font-bold shrink-0">
                    !
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink truncate">{rej.filename}</span>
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
        </SpotlightCard>
      </div>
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
