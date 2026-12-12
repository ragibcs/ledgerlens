'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  Eye,
  FileText,
  History,
  Keyboard,
  RefreshCw,
  RotateCw,
  Save,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { SkeletonReviewPane } from '@/components/States';
import { ConfidenceMeter, StatusBadge } from '@/components/StatusBadge';
import { useToast } from '@/components/ToastProvider';
import { apiFetch, DocumentItem, ExtractionDetail, getEventsUrl, getFileUrl } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { formatDecimalString, formatMoneyInput, sumDecimalStrings } from '@/lib/money';

interface DocumentDetailResponse {
  document: DocumentItem & { sha256: string; last_job_id: string | null };
  pages: Array<{
    page_no: number;
    text: string;
    ocr_used: boolean;
    ocr_confidence: number | null;
    sheet_name: string | null;
  }>;
  history: Array<{
    id: string;
    stage: string;
    status: string;
    duration_ms: number | null;
    error: string | null;
    created_at: string;
  }>;
  segments?: Array<{
    id: string;
    segment_index: number;
    invoice_no: string | null;
    supplier: string | null;
    total: string | null;
  }>;
}

interface ExtractionVersionItem {
  id: string;
  version: number;
  is_current: boolean;
  invoice_no: string | null;
  invoice_date: string | null;
  supplier: string | null;
  total: string | null;
  currency: string | null;
  llm_provider: string | null;
  created_at: string;
}

const PIN_FIELDS: Array<{
  key: keyof ExtractionDetail['fields'];
  pin: number;
  label: string;
  mono?: boolean;
}> = [
  { key: 'invoice_number', pin: 1, label: 'Invoice number', mono: true },
  { key: 'invoice_date', pin: 2, label: 'Invoice date', mono: true },
  { key: 'supplier_name', pin: 3, label: 'Supplier' },
  { key: 'customer_name', pin: 4, label: 'Customer (Bill To)' },
  { key: 'subtotal', pin: 5, label: 'Subtotal', mono: true },
  { key: 'tax', pin: 6, label: 'Tax / VAT', mono: true },
  { key: 'total', pin: 7, label: 'Total due', mono: true },
  { key: 'currency', pin: 8, label: 'Currency', mono: true },
];

/**
 * Safe, pure React Source Pin highlighter (zero dangerouslySetInnerHTML, zero tag collisions).
 */
function renderPinnedText(
  text: string,
  snippets: Array<{ key: keyof ExtractionDetail['fields']; pin: number; snippet: string; isError: boolean }>,
  activeField: keyof ExtractionDetail['fields'] | null,
  onSelectPin: (fieldKey: keyof ExtractionDetail['fields']) => void,
): React.ReactNode[] {
  if (!snippets.length || !text) return [text];

  const lower = text.toLowerCase();
  const spans: Array<{
    start: number;
    end: number;
    key: keyof ExtractionDetail['fields'];
    pin: number;
    isError: boolean;
  }> = [];

  for (const s of snippets) {
    const needle = s.snippet.trim().toLowerCase();
    if (needle.length < 2) continue;
    const idx = lower.indexOf(needle);
    if (idx === -1) continue;
    const end = idx + needle.length;
    const overlaps = spans.some((sp) => idx < sp.end && end > sp.start);
    if (!overlaps) {
      spans.push({ start: idx, end, key: s.key, pin: s.pin, isError: s.isError });
    }
  }

  if (spans.length === 0) return [text];
  spans.sort((a, b) => a.start - b.start);

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (const sp of spans) {
    if (sp.start > cursor) {
      nodes.push(text.slice(cursor, sp.start));
    }
    const isActive = activeField === sp.key;
    nodes.push(
      <button
        key={`${sp.start}-${sp.pin}`}
        type="button"
        data-pin-field={sp.key}
        onClick={() => onSelectPin(sp.key)}
        title={`Jump to field #${sp.pin}`}
        className={`inline text-left cursor-pointer rounded transition-all ${
          isActive ? 'ring-2 ring-ink ring-offset-1' : 'hover:opacity-85'
        }`}
      >
        <span className={`ll-pin mr-1 ${sp.isError ? 'll-pin-error' : ''}`}>{sp.pin}</span>
        <mark className={sp.isError ? 'll-hl-error' : 'll-hl'}>{text.slice(sp.start, sp.end)}</mark>
      </button>,
    );
    cursor = sp.end;
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

function DocumentReviewContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { pushToast } = useToast();
  const docId = params.id;

  const [detail, setDetail] = useState<DocumentDetailResponse | null>(null);
  const [extraction, setExtraction] = useState<ExtractionDetail | null>(null);
  const [segmentIdx, setSegmentIdx] = useState(0);
  const [pendingSegmentIdx, setPendingSegmentIdx] = useState<number | null>(null);
  const [formState, setFormState] = useState<Record<string, string>>({});
  const [dirtyFields, setDirtyFields] = useState<Set<string>>(new Set());
  const [lineItemsForm, setLineItemsForm] = useState<
    Array<{ description: string; quantity: string; unit_price: string; amount: string }>
  >([]);
  const [lineItemsDirty, setLineItemsDirty] = useState(false);
  const [showPins, setShowPins] = useState(true);
  const [viewerMode, setViewerMode] = useState<'pins' | 'original'>('pins');
  const [rightTab, setRightTab] = useState<'fields' | 'lines' | 'issues' | 'history'>('fields');
  const [mobileTab, setMobileTab] = useState<'document' | 'fields' | 'lines' | 'issues' | 'history'>(
    'fields',
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [reprocessing, setReprocessing] = useState(false);
  const [liveStage, setLiveStage] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'er'; text: string } | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveReason, setApproveReason] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [activeField, setActiveField] = useState<keyof ExtractionDetail['fields'] | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [versions, setVersions] = useState<ExtractionVersionItem[]>([]);
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null);
  const [pendingRestoreVersion, setPendingRestoreVersion] = useState<number | null>(null);

  const hasUnsavedChanges = dirtyFields.size > 0 || lineItemsDirty;
  const dirtyCount = dirtyFields.size + (lineItemsDirty ? 1 : 0);

  const dirtyFieldsRef = React.useRef(dirtyFields);
  const lineItemsDirtyRef = React.useRef(lineItemsDirty);

  useEffect(() => {
    dirtyFieldsRef.current = dirtyFields;
    lineItemsDirtyRef.current = lineItemsDirty;
  }, [dirtyFields, lineItemsDirty]);

  // Warn before leaving page with unsaved edits
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  const loadData = useCallback(async () => {
    try {
      const docData = await apiFetch<DocumentDetailResponse>(`/documents/${docId}`);
      setDetail(docData);
      try {
        const extData = await apiFetch<ExtractionDetail>(
          `/documents/${docId}/extraction?segment=${segmentIdx}`,
        );
        setExtraction(extData);
        apiFetch<{ versions: ExtractionVersionItem[] }>(
          `/documents/${docId}/extraction/versions?segment=${segmentIdx}`,
        )
          .then((vRes) => setVersions(vRes.versions || []))
          .catch(() => setVersions([]));
        const curCode = extData.fields.currency?.value;
        setFormState((prev) => {
          const next = { ...prev };
          for (const f of PIN_FIELDS) {
            if (!dirtyFieldsRef.current.has(f.key)) {
              const rawVal = extData.fields[f.key]?.value ?? '';
              const isMoney = f.key === 'subtotal' || f.key === 'tax' || f.key === 'total';
              next[f.key] = isMoney && rawVal ? formatMoneyInput(rawVal, curCode) : rawVal;
            }
          }
          return next;
        });
        if (!lineItemsDirtyRef.current) {
          setLineItemsForm(
            extData.lineItems.map((li) => ({
              description: li.description ?? '',
              quantity: li.quantity ?? '',
              unit_price: li.unit_price ? formatMoneyInput(li.unit_price, curCode) : '',
              amount: li.amount ? formatMoneyInput(li.amount, curCode) : '',
            })),
          );
        }
      } catch {
        setExtraction(null);
      }
    } catch (err) {
      setBanner({ type: 'er', text: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }, [docId, segmentIdx]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  // Live SSE progress subscription with automatic reload on completion
  useEffect(() => {
    const status = detail?.document.status;
    if (status !== 'queued' && status !== 'processing') return;

    const es = new EventSource(getEventsUrl(docId), { withCredentials: true });
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as {
          stage: string;
          status: string;
          message: string;
          progress: number;
        };
        setLiveStage(`${data.stage}: ${data.message} (${data.progress}%)`);
        if (data.stage === 'done' || data.status === 'failed') {
          es.close();
          setLiveStage(null);
          loadData();
        }
      } catch {
        // ignore parse error
      }
    };
    const poll = setInterval(loadData, 4000);
    return () => {
      es.close();
      clearInterval(poll);
    };
  }, [docId, detail?.document.status, loadData]);

  const errorFields = useMemo(() => {
    const set = new Set<string>();
    extraction?.validationIssues
      .filter((i) => i.severity === 'error' && !i.resolved)
      .forEach((i) => set.add(i.field));
    return set;
  }, [extraction]);

  const pinSnippets = useMemo(() => {
    if (!showPins || !extraction) return [];
    const list: Array<{
      key: keyof ExtractionDetail['fields'];
      pin: number;
      snippet: string;
      isError: boolean;
    }> = [];
    for (const f of PIN_FIELDS) {
      const field = extraction.fields[f.key];
      // LL-N10: Never show stale AI pin for manually edited fields
      if (field?.confidence === null || field?.editedBy) continue;
      const snip = field?.source || field?.value;
      if (snip && snip.trim().length >= 2) {
        list.push({ key: f.key, pin: f.pin, snippet: snip.trim(), isError: errorFields.has(f.key) });
      }
    }
    return list;
  }, [showPins, extraction, errorFields]);

  const handleSelectPin = useCallback((fieldKey: keyof ExtractionDetail['fields']) => {
    setActiveField(fieldKey);
    setRightTab('fields');
    setMobileTab('fields');
    const el = document.getElementById(`field-${fieldKey}`);
    if (el) {
      el.focus();
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, []);

  const handleFocusField = useCallback((fieldKey: keyof ExtractionDetail['fields']) => {
    setActiveField(fieldKey);
    const pinEl = document.querySelector(`[data-pin-field="${fieldKey}"]`);
    if (pinEl) {
      pinEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, []);

  const handleSegmentSelect = (targetIdx: number) => {
    if (targetIdx === segmentIdx) return;
    if (hasUnsavedChanges) {
      setPendingSegmentIdx(targetIdx);
      return;
    }
    setSaveState('idle');
    setSegmentIdx(targetIdx);
  };

  const confirmSegmentSwitch = () => {
    if (pendingSegmentIdx === null) return;
    const nextIdx = pendingSegmentIdx;
    setPendingSegmentIdx(null);
    setDirtyFields(new Set());
    setLineItemsDirty(false);
    setSaveState('idle');
    setSegmentIdx(nextIdx);
  };

  const handleRestoreVersion = async (targetVersion: number) => {
    setPendingRestoreVersion(null);
    setRestoringVersion(targetVersion);
    setBanner(null);
    try {
      const restored = await apiFetch<ExtractionDetail>(
        `/documents/${docId}/extraction/restore/${targetVersion}?segment=${segmentIdx}`,
        { method: 'POST' },
      );
      setExtraction(restored);
      setDirtyFields(new Set());
      setLineItemsDirty(false);
      setSaveState('saved');
      const msg = `Restored extraction values from v${targetVersion} (now v${restored.version}).`;
      setBanner({ type: 'ok', text: msg });
      pushToast({ tone: 'ok', message: msg });
      void loadData();
    } catch (err) {
      const msg = (err as Error).message;
      setBanner({ type: 'er', text: msg });
      pushToast({ tone: 'er', message: msg });
    } finally {
      setRestoringVersion(null);
    }
  };

  const saveFields = async (overrides?: Record<string, string | null>, reason?: string) => {
    setSaving(true);
    setSaveState('saving');
    setBanner(null);
    try {
      const payload: Record<string, unknown> = {};
      if (extraction?.version) {
        payload.expectedVersion = extraction.version;
      }
      // LL-U01 & LL-D03: Diff-only PATCH — send ONLY changed or explicitly overridden fields
      for (const f of PIN_FIELDS) {
        if (overrides && f.key in overrides) {
          payload[f.key] = overrides[f.key];
        } else if (dirtyFields.has(f.key)) {
          payload[f.key] = formState[f.key]?.trim() || null;
        }
      }
      if (lineItemsDirty) {
        payload.line_items = lineItemsForm;
      }
      if (reason) payload.reason = reason;

      const updated = await apiFetch<ExtractionDetail>(
        `/documents/${docId}/extraction?segment=${segmentIdx}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      );
      setExtraction(updated);
      setDirtyFields(new Set());
      setLineItemsDirty(false);
      setSaveState('saved');
      const msg = 'Corrections saved, audited, and re-validated.';
      setBanner({ type: 'ok', text: msg });
      pushToast({ tone: 'ok', message: msg });
      loadData();
    } catch (err) {
      const msg = (err as Error).message;
      setSaveState('failed');
      setBanner({ type: 'er', text: msg });
      pushToast({
        tone: 'er',
        message: `Save failed: ${msg}`,
        actionLabel: 'Retry',
        onAction: () => void saveFields(overrides, reason),
      });
    } finally {
      setSaving(false);
    }
  };

  const openErrorIssues = useMemo(
    () => (extraction?.validationIssues || []).filter((i) => !i.resolved && i.severity === 'error'),
    [extraction],
  );

  const lineItemsTotal = useMemo(
    () =>
      sumDecimalStrings(
        lineItemsForm.map((li) => li.amount),
        formState.currency || extraction?.fields.currency?.value,
      ),
    [lineItemsForm, formState.currency, extraction?.fields.currency?.value],
  );

  const submitApprove = async (acknowledgedIssueIds?: string[], reason?: string) => {
    setBanner(null);
    try {
      const res = await apiFetch<{ nextReviewId?: string | null }>(`/documents/${docId}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          ...(acknowledgedIssueIds?.length ? { acknowledgedIssueIds } : {}),
          ...(reason ? { reason } : {}),
          ...(extraction?.version ? { expectedVersion: extraction.version } : {}),
        }),
      });
      setApproveOpen(false);
      setApproveReason('');
      if (res.nextReviewId) {
        pushToast({ tone: 'ok', message: 'Document approved. Opening next review item.' });
        router.push(`/documents/${res.nextReviewId}`);
      } else {
        const msg = 'Document approved. All review items complete.';
        setBanner({ type: 'ok', text: msg });
        pushToast({ tone: 'ok', message: msg });
        void loadData();
      }
    } catch (err) {
      const msg = (err as Error).message;
      setBanner({ type: 'er', text: msg });
      pushToast({ tone: 'er', message: msg });
    }
  };

  const handleApproveAndNext = async () => {
    if (hasUnsavedChanges) {
      const msg = 'Save your unsaved edits before approving this document.';
      setBanner({ type: 'er', text: msg });
      pushToast({ tone: 'wn', message: msg, actionLabel: 'Save now', onAction: () => void saveFields() });
      return;
    }
    if (openErrorIssues.length > 0) {
      setApproveOpen(true);
      setRejectOpen(false);
      return;
    }
    await submitApprove();
  };

  const handleConfirmApproveWithErrors = async () => {
    const trimmed = approveReason.trim();
    if (trimmed.length < 3) {
      setBanner({
        type: 'er',
        text: 'Please enter a reason to acknowledge the unresolved validation issues.',
      });
      return;
    }
    await submitApprove(
      openErrorIssues.map((i) => i.id),
      trimmed,
    );
  };

  const handleReject = async () => {
    const trimmed = rejectReason.trim();
    if (trimmed.length < 3) {
      setBanner({ type: 'er', text: 'Please enter a rejection reason (at least 3 characters).' });
      return;
    }
    setBanner(null);
    try {
      await apiFetch(`/documents/${docId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: trimmed }),
      });
      setRejectOpen(false);
      setRejectReason('');
      const msg = 'Document marked as rejected.';
      setBanner({ type: 'er', text: msg });
      pushToast({ tone: 'wn', message: msg });
      void loadData();
    } catch (err) {
      const msg = (err as Error).message;
      setBanner({ type: 'er', text: msg });
      pushToast({ tone: 'er', message: msg });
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
      const msg = 'Reprocessing job queued. Live status will update automatically.';
      setBanner({ type: 'ok', text: msg });
      pushToast({ tone: 'info', message: msg });
      loadData();
    } catch (err) {
      const msg = (err as Error).message;
      setBanner({ type: 'er', text: msg });
      pushToast({ tone: 'er', message: msg });
    } finally {
      setReprocessing(false);
    }
  };

  const doc = detail?.document;
  const fileUrl = getFileUrl(docId);

  // High-throughput HITL keyboard shortcuts (Ctrl/Cmd+S, Ctrl/Cmd+Enter, Alt+N, ?, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (e.key === 'Escape') {
        setApproveOpen(false);
        setRejectOpen(false);
        setShortcutsOpen(false);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!saving && extraction) void saveFields();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleApproveAndNext();
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        const flagged = PIN_FIELDS.find((f) => errorFields.has(f.key)) || PIN_FIELDS[0];
        if (flagged) handleSelectPin(flagged.key);
        return;
      }
      if (!inInput && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="flex flex-col min-h-screen">
      {/* Top Review Header (LL-N18: title gets its own row on mobile) */}
      <header className="bg-card border-b border-line px-4 md:px-6 py-3.5 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Link
            href="/documents"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink2 hover:text-ink shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Documents
          </Link>
          <div className="hidden sm:block w-px h-6 bg-line shrink-0" />
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-semibold text-lg md:text-2xl break-words sm:truncate">
              {doc?.filename || 'Loading document…'}
            </h1>
            {doc && (
              <div className="font-mono text-xs text-mute truncate">
                {doc.source_type} · {doc.page_count} page(s) · {formatBytes(doc.size)}
                {doc.processing_ms ? ` · read in ${(doc.processing_ms / 1000).toFixed(1)}s` : ''}
                {doc.ocr_used ? ' · OCR used' : ' · text layer found, no OCR needed'}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          {doc && <StatusBadge status={doc.status} />}
          {
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium whitespace-nowrap ${
                saveState === 'saving'
                  ? 'bg-info-bg text-info'
                  : saveState === 'failed'
                    ? 'bg-er-bg text-er'
                    : hasUnsavedChanges
                      ? 'bg-wn-bg text-wn-strong'
                      : saveState === 'saved'
                        ? 'bg-ok-bg text-ok'
                        : 'bg-chip text-ink2'
              }`}
            >
              {saveState === 'saving'
                ? 'Saving…'
                : saveState === 'failed'
                  ? 'Save failed'
                  : hasUnsavedChanges
                    ? `Unsaved changes (${dirtyCount})`
                    : saveState === 'saved'
                      ? 'Saved'
                      : 'All changes saved'}
            </span>
          }
          <button
            type="button"
            onClick={() => setShortcutsOpen((v) => !v)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="ll-btn h-10 px-2.5 text-xs"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>
          {
            <>
              <button
                type="button"
                onClick={handleReprocess}
                disabled={reprocessing}
                className="ll-btn h-10 text-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reprocessing ? 'animate-spin' : ''}`} />
                Reprocess
              </button>
              <button
                type="button"
                onClick={() => {
                  setRejectOpen(true);
                  setApproveOpen(false);
                }}
                className="ll-btn h-10 text-xs border-er text-er hover:bg-er-bg"
              >
                <X className="w-3.5 h-3.5" />
                Reject
              </button>
              <button
                type="button"
                onClick={handleApproveAndNext}
                title="Approve and advance (Ctrl/Cmd+Enter)"
                className="ll-btn ll-btn-primary h-10 text-xs whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                Approve and next
              </button>
            </>
          }
        </div>
      </header>

      {shortcutsOpen && (
        <div
          className="mx-4 md:mx-6 mt-3 ll-card p-4 bg-card border-ink/20 space-y-2"
          role="dialog"
          aria-label="Keyboard shortcuts"
        >
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold">Keyboard shortcuts</div>
            <button
              type="button"
              onClick={() => setShortcutsOpen(false)}
              className="text-xs text-mute hover:text-ink"
            >
              Close (Esc)
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 text-xs text-ink2">
            <div>
              <kbd className="px-1.5 py-0.5 rounded bg-chip font-mono">Ctrl/⌘ + S</kbd> Save edits
            </div>
            <div>
              <kbd className="px-1.5 py-0.5 rounded bg-chip font-mono">Ctrl/⌘ + ↵</kbd> Approve &amp; next
            </div>
            <div>
              <kbd className="px-1.5 py-0.5 rounded bg-chip font-mono">Alt + N</kbd> Jump to flagged field
            </div>
            <div>
              <kbd className="px-1.5 py-0.5 rounded bg-chip font-mono">?</kbd> Toggle shortcuts
            </div>
          </div>
        </div>
      )}

      {approveOpen && (
        <div
          className="mx-4 md:mx-6 mt-3 ll-card p-4 border-wn/50 bg-wn-bg/50 space-y-3"
          role="dialog"
          aria-label="Acknowledge unresolved validation issues"
        >
          <div className="text-sm font-semibold text-wn-strong">
            Acknowledge {openErrorIssues.length} unresolved error{openErrorIssues.length === 1 ? '' : 's'} to
            approve
          </div>
          <ul className="list-disc pl-5 text-xs text-ink2 space-y-1">
            {openErrorIssues.map((iss) => (
              <li key={iss.id}>
                <span className="font-mono font-semibold text-er">{iss.code}</span>: {iss.message}
              </li>
            ))}
          </ul>
          <label htmlFor="approve-reason-input" className="block text-xs text-ink2">
            Required acknowledgement reason (recorded in audit log):
          </label>
          <input
            id="approve-reason-input"
            type="text"
            value={approveReason}
            onChange={(e) => setApproveReason(e.target.value)}
            placeholder="e.g. Verified manually against supplier invoice"
            className="w-full h-10 px-3 rounded-btn border border-line bg-field text-sm"
          />
          <div className="flex items-center gap-2 justify-end">
            <button type="button" onClick={() => setApproveOpen(false)} className="ll-btn h-9 text-xs">
              Cancel &amp; fix fields
            </button>
            <button
              type="button"
              onClick={handleConfirmApproveWithErrors}
              className="ll-btn ll-btn-primary h-9 text-xs"
            >
              Acknowledge &amp; Approve
            </button>
          </div>
        </div>
      )}

      {rejectOpen && (
        <div
          className="mx-4 md:mx-6 mt-3 ll-card p-4 border-er/40 bg-er-bg/40 space-y-3"
          role="dialog"
          aria-label="Confirm document rejection"
        >
          <div className="text-sm font-semibold text-er">Reject this document</div>
          <label htmlFor="reject-reason-input" className="block text-xs text-ink2">
            Required reason (recorded in audit log):
          </label>
          <input
            id="reject-reason-input"
            type="text"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="e.g. Illegible scan — requested clean copy from supplier"
            className="w-full h-10 px-3 rounded-btn border border-line bg-field text-sm"
          />
          <div className="flex items-center gap-2 justify-end">
            <button type="button" onClick={() => setRejectOpen(false)} className="ll-btn h-9 text-xs">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleReject}
              className="ll-btn h-9 text-xs bg-er text-er-on border-er"
            >
              Confirm reject
            </button>
          </div>
        </div>
      )}

      {liveStage && (
        <div
          role="status"
          aria-live="polite"
          className="mx-4 md:mx-6 mt-3 px-4 py-2.5 rounded-btn bg-info-bg text-info text-xs font-mono"
        >
          Live pipeline · {liveStage}
        </div>
      )}

      {banner && (
        <div
          role={banner.type === 'er' ? 'alert' : 'status'}
          aria-live={banner.type === 'er' ? 'assertive' : 'polite'}
          className={`mx-4 md:mx-6 mt-3 px-4 py-3 rounded-btn text-sm font-medium border ${
            banner.type === 'ok' ? 'bg-ok-bg text-ok border-ok/20' : 'bg-er-bg text-er border-er/25'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Multi-segment switcher when PDF/Excel split into multiple invoices */}
      {detail?.segments && detail.segments.length > 1 && (
        <div className="mx-4 md:mx-6 mt-3 flex items-center gap-2 overflow-x-auto">
          <span className="ll-lbl shrink-0">Invoices in file ({detail.segments.length}):</span>
          {detail.segments.map((seg) => (
            <button
              key={seg.id}
              type="button"
              onClick={() => handleSegmentSelect(seg.segment_index)}
              className={`h-8 px-3 rounded-full text-xs font-mono border shrink-0 cursor-pointer transition-colors ${
                segmentIdx === seg.segment_index
                  ? 'bg-accent text-accent-on border-accent shadow-sm'
                  : 'bg-card border-line text-ink2 hover:bg-hover'
              }`}
            >
              #{seg.segment_index + 1} {seg.invoice_no || seg.supplier || 'Invoice'}
            </button>
          ))}
        </div>
      )}

      {/* Mobile 390px Tab Switcher */}
      <div className="lg:hidden px-4 pt-3">
        <div
          className="flex h-12 rounded-[14px] bg-chip p-1 gap-1 overflow-x-auto"
          role="tablist"
          aria-label="Document review sections"
        >
          {(
            [
              { id: 'document', label: 'Document' },
              { id: 'fields', label: 'Fields' },
              { id: 'lines', label: `Lines (${lineItemsForm.length})` },
              { id: 'issues', label: `Issues (${extraction?.validationIssues.length ?? 0})` },
              { id: 'history', label: `History (${extraction?.corrections.length ?? 0})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mobileTab === tab.id}
              onClick={() => setMobileTab(tab.id)}
              className={`flex-1 min-w-[72px] px-2 rounded-[10px] text-xs font-semibold whitespace-nowrap transition-colors ${
                mobileTab === tab.id ? 'bg-accent text-accent-on shadow-sm' : 'text-ink2'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <SkeletonReviewPane />
      ) : (
        <div className="flex-1 p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Pane: Document Viewer (Source Pins Text OR Original PDF/Image) */}
          <section
            className={`ll-card overflow-hidden lg:col-span-6 ${
              mobileTab !== 'document' ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1 bg-chip rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setViewerMode('pins')}
                  className={`px-2.5 py-1 rounded-md font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    viewerMode === 'pins' ? 'bg-accent text-accent-on shadow-sm' : 'text-ink2 hover:text-ink'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Source pins
                </button>
                <button
                  type="button"
                  onClick={() => setViewerMode('original')}
                  className={`px-2.5 py-1 rounded-md font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    viewerMode === 'original' ? 'bg-accent text-accent-on shadow-sm' : 'text-ink2 hover:text-ink'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Original file
                </button>
              </div>

              {viewerMode === 'pins' && (
                <button
                  type="button"
                  onClick={() => setShowPins((v) => !v)}
                  className="inline-flex items-center gap-2 font-medium select-none"
                >
                  <span
                    className={`w-9 h-5 rounded-full relative transition-colors ${
                      showPins ? 'bg-ink' : 'bg-line'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full absolute top-0.5 transition-all ${
                        showPins ? 'right-0.5 bg-highlighter' : 'left-0.5 bg-card'
                      }`}
                    />
                  </span>
                  Show where each value came from
                </button>
              )}
            </div>

            {viewerMode === 'original' && doc ? (
              <div className="bg-chip flex flex-col h-[72vh]">
                <div className="px-3 py-2 bg-card/90 border-b border-line flex flex-wrap items-center justify-between gap-2 text-xs">
                  {doc.mime.startsWith('image/') ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setZoomPct((z) => Math.max(50, z - 25))}
                        aria-label="Zoom out"
                        className="ll-btn h-7 px-2 text-xs"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setZoomPct(100);
                          setRotationDeg(0);
                        }}
                        className="font-mono text-xs px-2 h-7 rounded bg-chip text-ink2"
                      >
                        {zoomPct}%
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomPct((z) => Math.min(250, z + 25))}
                        aria-label="Zoom in"
                        className="ll-btn h-7 px-2 text-xs"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                        aria-label="Rotate image 90 degrees"
                        className="ll-btn h-7 px-2 text-xs"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        Rotate
                      </button>
                    </div>
                  ) : (
                    <span className="font-mono text-mute">{doc.mime}</span>
                  )}
                  <a
                    href={fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ll-btn h-7 px-2.5 text-xs inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Open / Download
                  </a>
                </div>
                <div className="flex-1 overflow-auto flex items-center justify-center p-3">
                  {doc.mime === 'application/pdf' ? (
                    <iframe
                      src={fileUrl}
                      title={doc.filename}
                      className="w-full h-full rounded-lg bg-field shadow"
                    />
                  ) : doc.mime.startsWith('image/') ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={fileUrl}
                      alt={doc.filename}
                      style={{
                        transform: `scale(${zoomPct / 100}) rotate(${rotationDeg}deg)`,
                        transformOrigin: 'center center',
                      }}
                      className="max-h-full max-w-full object-contain rounded shadow transition-transform duration-150"
                    />
                  ) : (
                    <div className="bg-field rounded-lg p-6 text-center space-y-3">
                      <div className="text-sm text-ink2">Inline preview not supported for {doc.mime}.</div>
                      <a
                        href={fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="ll-btn ll-btn-primary text-xs"
                      >
                        Download original file
                      </a>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-chip p-4 md:p-6 max-h-[75vh] overflow-y-auto space-y-4">
                {!detail?.pages.length ? (
                  <div className="bg-field rounded-lg p-8 text-sm text-mute text-center shadow">
                    No parsed text pages available yet.
                  </div>
                ) : (
                  detail.pages.map((pg) => (
                    <div key={pg.page_no} className="bg-field rounded-lg shadow-md p-5 md:p-6">
                      <div className="flex items-center justify-between text-[11px] font-mono text-mute border-b border-line pb-2 mb-3">
                        <span>
                          Page {pg.page_no}
                          {pg.sheet_name ? ` · ${pg.sheet_name}` : ''}
                        </span>
                        <span>
                          {pg.ocr_used
                            ? `OCR (${Math.round((pg.ocr_confidence || 0) * 100)}%)`
                            : 'Digital text'}
                        </span>
                      </div>
                      <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-ink">
                        {renderPinnedText(pg.text, pinSnippets, activeField, handleSelectPin)}
                      </pre>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>

          {/* Right Pane: Sub-tabs (Fields | Line items | Issues | History) */}
          <section className="lg:col-span-6 space-y-4">
            <div className="hidden lg:flex items-center gap-1.5">
              {(
                [
                  { id: 'fields', label: 'Fields' },
                  { id: 'lines', label: `Line items (${lineItemsForm.length})` },
                  { id: 'issues', label: `Issues (${extraction?.validationIssues.length ?? 0})` },
                  { id: 'history', label: `History (${extraction?.corrections.length ?? 0})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRightTab(t.id)}
                  className={`h-9 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    rightTab === t.id ? 'bg-accent text-accent-on shadow-sm' : 'text-ink2 hover:bg-chip hover:text-ink'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              {extraction && (
                <div className="ml-auto flex items-center gap-2 text-xs text-mute">
                  <span>Overall</span>
                  <ConfidenceMeter value={extraction.overallConfidence} />
                </div>
              )}
            </div>

            {/* Fields Tab */}
            <div
              className={`space-y-4 ${
                mobileTab !== 'fields' ? 'hidden lg:block' : 'block'
              } ${rightTab !== 'fields' ? 'lg:hidden' : ''}`}
            >
              {!extraction ? (
                <div className="ll-card p-6 text-sm text-mute">Extraction not available yet.</div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {PIN_FIELDS.map((f) => {
                      const fieldData = extraction.fields[f.key];
                      const isManualEdit = fieldData?.confidence === null || Boolean(fieldData?.editedBy);
                      const pct = isManualEdit ? null : Math.round((fieldData?.confidence ?? 0) * 100);
                      const barColor =
                        pct === null ? 'bg-info' : pct >= 85 ? 'bg-ok' : pct >= 60 ? 'bg-wn' : 'bg-er';
                      const fieldIssue = extraction.validationIssues.find(
                        (iss) => !iss.resolved && iss.severity === 'error' && iss.field === f.key,
                      );
                      const hasErr = Boolean(fieldIssue) || errorFields.has(f.key);
                      const isDirty = dirtyFields.has(f.key);
                      return (
                        <div
                          key={f.key}
                          className={`rounded-[14px] p-3.5 bg-card border space-y-2 transition-colors ${
                            isDirty ? 'border-2 border-ink' : hasErr ? 'border-er bg-er-bg/15' : 'border-line'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs">
                            <label htmlFor={`field-${f.key}`} className={`ll-lbl ${hasErr ? 'text-er' : ''}`}>
                              {f.label} {isDirty ? '· editing' : ''}
                            </label>
                            {isManualEdit ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-info-bg text-info whitespace-nowrap">
                                Edited by you
                              </span>
                            ) : (
                              <span
                                className={`font-mono ll-num text-xs ${hasErr ? 'text-er font-semibold' : 'text-ink2'}`}
                              >
                                {pct}%
                              </span>
                            )}
                          </div>
                          {isDirty && fieldData?.value && (
                            <div className="font-mono ll-num text-xs line-through text-mute">
                              {fieldData.value}
                            </div>
                          )}
                          <input
                            id={`field-${f.key}`}
                            type="text"
                            value={formState[f.key] ?? ''}
                            aria-invalid={hasErr || undefined}
                            aria-describedby={fieldIssue ? `err-${f.key}` : undefined}
                            onFocus={() => handleFocusField(f.key)}
                            onChange={(e) => {
                              const v = e.target.value;
                              setFormState((prev) => ({ ...prev, [f.key]: v }));
                              setDirtyFields((prev) => new Set(prev).add(f.key));
                              setSaveState('idle');
                            }}
                            placeholder="null"
                            className={`w-full h-9 px-2.5 rounded-lg border text-sm transition-colors ${'bg-field'} ${
                              f.mono ? 'font-mono ll-num' : ''
                            } ${isDirty ? 'bg-highlighter/25 border-ink font-medium' : activeField === f.key ? 'border-ink ring-2 ring-ink/15' : hasErr ? 'border-er' : 'border-line'}`}
                          />
                          {fieldIssue && (
                            <p id={`err-${f.key}`} className="text-[11px] font-medium text-er leading-snug">
                              {fieldIssue.message}
                            </p>
                          )}
                          {!isManualEdit && pct !== null && (
                            <div className="h-1 rounded-full bg-line overflow-hidden">
                              <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
                            </div>
                          )}
                          <div className="flex items-center gap-1.5 text-[11px] text-mute truncate">
                            {isManualEdit ? (
                              <span className="truncate">Manual edit (AI source pin cleared)</span>
                            ) : (
                              <>
                                <span className={`ll-pin ${hasErr ? 'll-pin-error' : ''}`}>{f.pin}</span>
                                <span className="truncate">
                                  {fieldData?.source ? `"${fieldData.source}"` : 'Not found in source'}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-mute bg-chip/50 rounded-lg px-3 py-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-ok" aria-hidden="true" />≥ 85% high
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-wn" aria-hidden="true" />
                        60–84% review
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-er" aria-hidden="true" />
                        &lt; 60% low
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-info" aria-hidden="true" />
                        Manual edit
                      </span>
                    </div>
                    <span>Saved with full audit trail</span>
                  </div>

                  {/* V2.0 Extended Invoice Metadata (Due Date, Discount, Addresses, Payment Info) */}
                  {extraction &&
                    [
                      { key: 'due_date' as const, label: 'Due date' },
                      { key: 'discount' as const, label: 'Discount' },
                      { key: 'supplier_address' as const, label: 'Supplier address' },
                      { key: 'customer_address' as const, label: 'Customer address' },
                      { key: 'payment_info' as const, label: 'Payment info' },
                    ].some(({ key }) => extraction.fields[key]?.value) && (
                      <div className="pt-3 border-t border-line space-y-2">
                        <div className="ll-lbl">Extended invoice fields (V2)</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {(
                            [
                              { key: 'due_date' as const, label: 'Due date' },
                              { key: 'discount' as const, label: 'Discount' },
                              { key: 'supplier_address' as const, label: 'Supplier address' },
                              { key: 'customer_address' as const, label: 'Customer address' },
                              { key: 'payment_info' as const, label: 'Payment info' },
                            ] as const
                          ).map(({ key, label }) => {
                            const f = extraction.fields[key];
                            if (!f?.value) return null;
                            return (
                              <div key={key} className="ll-neo-well rounded-xl px-3 py-2 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] font-semibold uppercase tracking-wide text-mute">
                                    {label}
                                  </span>
                                  {typeof f.confidence === 'number' && (
                                    <span className="font-mono text-[10px] text-accent-text">
                                      {Math.round(f.confidence * 100)}%
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-xs text-ink break-words">{f.value}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-mute">
                        {hasUnsavedChanges
                          ? `${dirtyCount} unsaved change${dirtyCount === 1 ? '' : 's'} — press Ctrl/⌘+S to save.`
                          : 'Saved as an audit entry: old value, new value, who, when.'}
                      </span>
                      <button
                        type="button"
                        disabled={saving || (!hasUnsavedChanges && saveState !== 'failed')}
                        onClick={() => saveFields()}
                        className="ll-btn ll-btn-primary h-10 text-xs disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {saving ? 'Saving…' : saveState === 'failed' ? 'Retry save' : 'Save corrections'}
                      </button>
                    </div>
                  }
                </>
              )}
            </div>

            {/* Line Items Editable Tab */}
            <div
              className={`ll-card p-5 space-y-3 ${
                mobileTab !== 'lines' ? 'hidden lg:block' : 'block'
              } ${rightTab !== 'lines' ? 'lg:hidden' : ''}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="ll-lbl">Line items ({lineItemsForm.length})</div>
                  <div className="text-xs text-mute font-mono ll-num mt-0.5">
                    Line sum: {formState.currency || extraction?.fields.currency?.value || ''}{' '}
                    {lineItemsTotal}
                  </div>
                </div>
                {
                  <button
                    type="button"
                    onClick={() => {
                      setLineItemsForm((prev) => [
                        ...prev,
                        { description: '', quantity: '1', unit_price: '0.00', amount: '0.00' },
                      ]);
                      setLineItemsDirty(true);
                      setSaveState('idle');
                    }}
                    className="ll-btn h-8 px-3 text-xs"
                  >
                    + Add row
                  </button>
                }
              </div>

              {lineItemsForm.length === 0 ? (
                <div className="text-xs text-mute py-4 text-center border border-dashed border-line rounded-lg">
                  No line items extracted for this invoice.
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-1 text-[11px] font-medium text-mute">
                    <span className="col-span-5">Description</span>
                    <span className="col-span-2 text-right">Qty</span>
                    <span className="col-span-2 text-right">Unit price</span>
                    <span className="col-span-2 text-right">Amount</span>
                    <span className="col-span-1 text-right">Action</span>
                  </div>
                  {lineItemsForm.map((li, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center p-2.5 sm:p-0 rounded-lg border border-line sm:border-0 bg-paper/40 sm:bg-transparent"
                    >
                      <div className="col-span-2 sm:col-span-5">
                        <label
                          className="sm:hidden block text-[10px] text-mute mb-0.5"
                          htmlFor={`li-desc-${idx}`}
                        >
                          Description
                        </label>
                        <input
                          id={`li-desc-${idx}`}
                          value={li.description}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLineItemsForm((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, description: val } : r)),
                            );
                            setLineItemsDirty(true);
                            setSaveState('idle');
                          }}
                          placeholder="Description"
                          className="w-full h-9 px-2.5 rounded-lg border border-line bg-field text-xs"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <label
                          className="sm:hidden block text-[10px] text-mute mb-0.5"
                          htmlFor={`li-qty-${idx}`}
                        >
                          Quantity
                        </label>
                        <input
                          id={`li-qty-${idx}`}
                          value={li.quantity}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLineItemsForm((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, quantity: val } : r)),
                            );
                            setLineItemsDirty(true);
                            setSaveState('idle');
                          }}
                          placeholder="Qty"
                          className="w-full h-9 px-2 rounded-lg border border-line bg-field text-xs font-mono ll-num text-right"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <label
                          className="sm:hidden block text-[10px] text-mute mb-0.5"
                          htmlFor={`li-unit-${idx}`}
                        >
                          Unit price
                        </label>
                        <input
                          id={`li-unit-${idx}`}
                          value={li.unit_price}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLineItemsForm((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, unit_price: val } : r)),
                            );
                            setLineItemsDirty(true);
                            setSaveState('idle');
                          }}
                          placeholder="Unit"
                          className="w-full h-9 px-2 rounded-lg border border-line bg-field text-xs font-mono ll-num text-right"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-2">
                        <label
                          className="sm:hidden block text-[10px] text-mute mb-0.5"
                          htmlFor={`li-amt-${idx}`}
                        >
                          Amount
                        </label>
                        <input
                          id={`li-amt-${idx}`}
                          value={li.amount}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLineItemsForm((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, amount: val } : r)),
                            );
                            setLineItemsDirty(true);
                            setSaveState('idle');
                          }}
                          placeholder="Amount"
                          className="w-full h-9 px-2 rounded-lg border border-line bg-field text-xs font-mono ll-num text-right"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-1 flex justify-end self-end sm:self-center">
                        {
                          <button
                            type="button"
                            aria-label={`Remove line item ${idx + 1}`}
                            title={`Remove line item ${idx + 1}`}
                            onClick={() => {
                              setLineItemsForm((prev) => prev.filter((_, i) => i !== idx));
                              setLineItemsDirty(true);
                              setSaveState('idle');
                            }}
                            className="w-9 h-9 rounded-lg border border-line hover:border-er hover:text-er hover:bg-er-bg flex items-center justify-center text-mute transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        }
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                  <span className="text-xs text-mute">
                    {lineItemsDirty ? 'Unsaved line-item changes' : 'Line items synced with extraction'}
                  </span>
                  <button
                    type="button"
                    disabled={saving || !lineItemsDirty}
                    onClick={() => saveFields(undefined, 'Line items updated')}
                    className="ll-btn ll-btn-primary h-9 text-xs disabled:opacity-50"
                  >
                    {saving ? 'Saving…' : 'Save line items'}
                  </button>
                </div>
              }
            </div>

            {/* Validation Issues Panel (always visible below Fields on desktop, or dedicated tab) */}
            <div
              className={`ll-card p-5 space-y-3 ${
                mobileTab !== 'issues' ? 'hidden lg:block' : 'block'
              } ${rightTab === 'lines' || rightTab === 'history' ? 'lg:hidden' : ''}`}
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-lg">
                  {extraction?.validationIssues.length ?? 0} issue(s) to resolve
                </h2>
                <span className="text-xs text-mute">Decimal precision · 11 rules</span>
              </div>
              {!extraction || extraction.validationIssues.length === 0 ? (
                <div className="text-sm text-ok font-medium">
                  All math, format, and duplicate checks passed.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {extraction.validationIssues.map((iss) => {
                    const expectedTotal =
                      iss.code === 'TOTAL_MISMATCH' && typeof iss.details?.expected_total === 'string'
                        ? formatDecimalString(iss.details.expected_total, 2).replace(/,/g, '')
                        : null;
                    const isCrossDoc = iss.code === 'CROSS_DOC_MISMATCH';
                    const matchedDocId =
                      isCrossDoc && typeof iss.details?.reference_document_id === 'string'
                        ? iss.details.reference_document_id
                        : isCrossDoc && typeof iss.details?.other_document_id === 'string'
                          ? iss.details.other_document_id
                          : isCrossDoc && typeof iss.details?.matched_document_id === 'string'
                            ? iss.details.matched_document_id
                            : null;
                    const currentVal =
                      isCrossDoc && iss.details?.actual_total !== undefined && iss.details?.actual_total !== null
                        ? String(iss.details.actual_total)
                        : isCrossDoc && iss.details?.current_total !== undefined
                          ? String(iss.details.current_total)
                          : isCrossDoc && iss.details?.current_value !== undefined
                            ? String(iss.details.current_value)
                            : null;
                    const otherVal =
                      isCrossDoc && iss.details?.reference_total !== undefined && iss.details?.reference_total !== null
                        ? String(iss.details.reference_total)
                        : isCrossDoc && iss.details?.other_total !== undefined
                          ? String(iss.details.other_total)
                          : isCrossDoc && iss.details?.matched_value !== undefined
                            ? String(iss.details.matched_value)
                            : null;
                    const crossMismatches =
                      isCrossDoc && Array.isArray(iss.details?.mismatches)
                        ? (iss.details.mismatches as Array<{
                            field: string;
                            original_value: string | null;
                            compared_value: string | null;
                            difference: string | null;
                            explanation: string;
                          }>)
                        : [];
                    const refFilename =
                      isCrossDoc && typeof iss.details?.reference_filename === 'string'
                        ? iss.details.reference_filename
                        : null;
                    const refPage =
                      isCrossDoc && typeof iss.details?.reference_page_no === 'number'
                        ? iss.details.reference_page_no
                        : 1;
                    const refStatus =
                      isCrossDoc && typeof iss.details?.reference_review_status === 'string'
                        ? iss.details.reference_review_status
                        : null;
                    return (
                      <div
                        key={iss.id}
                        className={`p-3 rounded-btn text-xs space-y-2 ${
                          iss.severity === 'error' ? 'bg-er-bg text-er-strong' : 'bg-wn-bg text-wn-strong'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                          <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-field font-mono font-semibold shrink-0 self-start sm:self-center">
                            <AlertTriangle className="w-3 h-3" />
                            {iss.code}
                          </span>
                          <div className="flex-1 leading-relaxed">{iss.message}</div>
                          {expectedTotal && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() =>
                                saveFields(
                                  { total: expectedTotal },
                                  `Quick-fix TOTAL_MISMATCH to ${expectedTotal}`,
                                )
                              }
                              className="ll-btn ll-btn-primary h-8 px-3 text-xs shrink-0"
                            >
                              Use {expectedTotal}
                            </button>
                          )}
                        </div>
                        {isCrossDoc && (crossMismatches.length > 0 || currentVal || otherVal || matchedDocId) && (
                          <div className="rounded-xl bg-field/85 border border-line p-3 space-y-2.5 text-[11px] text-ink">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="font-mono text-[11px] text-ink2">
                                Peer: <strong className="text-ink">{refFilename || 'Linked document'}</strong> · p.
                                {refPage}
                                {refStatus ? ` · status: ${refStatus}` : ''}
                              </div>
                              {matchedDocId && (
                                <Link
                                  href={`/documents/${matchedDocId}`}
                                  className="ll-btn h-7 px-2.5 text-[11px]"
                                >
                                  Inspect peer doc →
                                </Link>
                              )}
                            </div>
                            {crossMismatches.length > 0 ? (
                              <div className="divide-y divide-line border border-line rounded-lg overflow-hidden">
                                {crossMismatches.map((m, mi) => (
                                  <div
                                    key={`${m.field}-${mi}`}
                                    className="px-2.5 py-2 grid grid-cols-1 sm:grid-cols-3 gap-1.5 bg-paper/40"
                                  >
                                    <div>
                                      <span className="ll-lbl block">{m.field}</span>
                                      <span className="text-[11px] text-mute">{m.explanation}</span>
                                    </div>
                                    <div>
                                      <span className="ll-lbl block">Original vs Peer</span>
                                      <span className="font-mono ll-num font-semibold">
                                        {m.original_value ?? '—'} →{' '}
                                        <span className="text-er">{m.compared_value ?? '—'}</span>
                                      </span>
                                    </div>
                                    <div className="sm:text-right">
                                      <span className="ll-lbl block">Difference</span>
                                      <span className="font-mono ll-num font-bold text-er">
                                        {m.difference ?? 'mismatch'}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <span className="ll-lbl block">This document</span>
                                  <span className="font-mono ll-num font-semibold">{currentVal || '—'}</span>
                                </div>
                                <div>
                                  <span className="ll-lbl block">Cross-checked peer</span>
                                  <span className="font-mono ll-num font-semibold text-er">{otherVal || '—'}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Audit Trail & Extraction Versions Tab */}
            <div
              className={`ll-card p-5 space-y-5 ${
                mobileTab !== 'history' ? 'hidden lg:block' : 'block'
              } ${rightTab !== 'history' ? 'lg:hidden' : ''}`}
            >
              <div className="space-y-2.5">
                <div className="ll-lbl flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  Extraction versions ({versions.length})
                </div>
                {versions.length === 0 ? (
                  <div className="text-xs text-mute">Single version only.</div>
                ) : (
                  <div className="divide-y divide-line text-xs">
                    {versions.map((v) => (
                      <div key={v.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold">v{v.version}</span>
                          {v.is_current && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-ok-bg text-ok text-[10px] font-semibold">
                              current
                            </span>
                          )}
                          <span className="ml-2 text-ink2">
                            {v.invoice_no || '—'} · {v.total ? `${v.currency || ''} ${v.total}` : '—'}
                          </span>
                          <div className="text-[11px] text-mute font-mono">
                            {v.llm_provider || 'manual'} · {new Date(v.created_at).toLocaleString()}
                          </div>
                        </div>
                        {!v.is_current && (
                          <button
                            type="button"
                            disabled={restoringVersion !== null}
                            onClick={() => setPendingRestoreVersion(v.version)}
                            className="ll-btn h-8 px-2.5 text-xs"
                          >
                            {restoringVersion === v.version ? 'Restoring…' : `Restore v${v.version}`}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5 border-t border-line pt-4">
                <div className="ll-lbl">Audit log ({extraction?.corrections.length ?? 0})</div>
                {!extraction?.corrections.length ? (
                  <div className="text-xs text-mute">No manual edits recorded yet.</div>
                ) : (
                  <div className="divide-y divide-line text-xs">
                    {extraction.corrections.map((c) => (
                      <div key={c.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold">{c.field}</span>:{' '}
                          <span className="line-through text-mute">{c.old_value ?? 'null'}</span> →{' '}
                          <span className="font-mono font-semibold text-ok">{c.new_value ?? 'null'}</span>
                          {c.reason ? <div className="text-mute mt-0.5">{c.reason}</div> : null}
                        </div>
                        <span className="font-mono text-mute">{c.user_email || 'reviewer'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={pendingSegmentIdx !== null}
        title="Discard unsaved changes?"
        description={`You have ${dirtyCount} unsaved change${dirtyCount === 1 ? '' : 's'} on invoice #${segmentIdx + 1}. Switching to invoice #${(pendingSegmentIdx ?? 0) + 1} will discard those edits unless you save first.`}
        confirmLabel="Discard & switch"
        cancelLabel="Stay here"
        destructive
        onConfirm={confirmSegmentSwitch}
        onCancel={() => setPendingSegmentIdx(null)}
      />

      <ConfirmDialog
        open={pendingRestoreVersion !== null}
        title={`Restore extraction v${pendingRestoreVersion ?? ''}?`}
        description={`This creates a new current version populated with the values from v${pendingRestoreVersion ?? ''}. All prior versions and audit entries remain preserved in History.`}
        confirmLabel={`Restore v${pendingRestoreVersion ?? ''}`}
        cancelLabel="Cancel"
        busy={restoringVersion !== null}
        onConfirm={() => {
          if (pendingRestoreVersion !== null) void handleRestoreVersion(pendingRestoreVersion);
        }}
        onCancel={() => setPendingRestoreVersion(null)}
      />
    </div>
  );
}

export default function DocumentReviewPage() {
  return (
    <AppShell collapsed>
      <DocumentReviewContent />
    </AppShell>
  );
}
