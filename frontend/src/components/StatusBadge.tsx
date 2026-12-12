'use client';

import React from 'react';

const STATUS_MAP: Record<string, { label: string; cls: string }> = {
  approved: { label: 'Approved', cls: 'bg-ok-bg text-ok ring-ok/20' },
  completed: { label: 'Completed', cls: 'bg-ok-bg text-ok ring-ok/20' },
  needs_review: { label: 'Needs review', cls: 'bg-wn-bg text-wn ring-wn/25' },
  failed: { label: 'Failed', cls: 'bg-er-bg text-er ring-er/25' },
  processing: { label: 'Processing', cls: 'bg-info-bg text-info ring-info/20' },
  queued: { label: 'Queued', cls: 'bg-chip text-ink2 ring-ink/10' },
  rejected: { label: 'Rejected', cls: 'bg-er-bg text-er ring-er/25' },
};

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_MAP[status] || { label: status, cls: 'bg-chip text-ink2 ring-ink/10' };
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ring-1 ring-inset ${cfg.cls}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

export function FileTypeChip({ mime, filename }: { mime?: string; filename?: string }) {
  const ext = (filename?.split('.').pop() || mime?.split('/').pop() || 'DOC').toUpperCase().slice(0, 4);
  return (
    <span className="inline-flex h-7 items-center px-2.5 rounded-lg bg-chip ring-1 ring-inset ring-lineStrong/50 font-mono text-[11px] font-semibold text-ink2 whitespace-nowrap shrink-0">
      {ext}
    </span>
  );
}

export function ConfidenceMeter({ value }: { value: number | null | undefined }) {
  const pct = Math.round(Math.max(0, Math.min(1, value ?? 0)) * 100);
  const color = pct >= 85 ? 'bg-ok' : pct >= 60 ? 'bg-wn' : 'bg-er';
  return (
    <div
      className="flex items-center gap-2 shrink-0"
      role="meter"
      aria-label="Extraction confidence"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <div className="w-16 h-1.5 rounded-full bg-line overflow-hidden" aria-hidden="true">
        <div
          className={`h-full rounded-full transition-all duration-200 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="font-mono ll-num text-xs text-ink2 w-9 text-right">{pct}%</span>
    </div>
  );
}
