'use client';

import React from 'react';

const STATUS_MAP: Record<string, { label: string; cls: string }> = {
  approved: { label: 'Approved', cls: 'bg-ok-bg text-ok' },
  completed: { label: 'Completed', cls: 'bg-ok-bg text-ok' },
  needs_review: { label: 'Needs review', cls: 'bg-wn-bg text-wn' },
  failed: { label: 'Failed', cls: 'bg-er-bg text-er' },
  processing: { label: 'Processing', cls: 'bg-info-bg text-info' },
  queued: { label: 'Queued', cls: 'bg-chip text-ink2' },
  rejected: { label: 'Rejected', cls: 'bg-er-bg text-er' },
};

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_MAP[status] || { label: status, cls: 'bg-chip text-ink2' };
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-xs font-semibold whitespace-nowrap ${cfg.cls}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {cfg.label}
    </span>
  );
}

export function FileTypeChip({ mime, filename }: { mime?: string; filename?: string }) {
  const ext = (filename?.split('.').pop() || mime?.split('/').pop() || 'DOC').toUpperCase().slice(0, 4);
  return (
    <span className="inline-flex h-7 items-center px-2.5 rounded-lg bg-chip font-mono text-xs font-medium text-ink2">
      {ext}
    </span>
  );
}

export function ConfidenceMeter({ value }: { value: number | null | undefined }) {
  const pct = Math.round(Math.max(0, Math.min(1, value ?? 0)) * 100);
  const color = pct >= 85 ? 'bg-ok' : pct >= 60 ? 'bg-wn' : 'bg-er';
  return (
    <div className="flex items-center gap-2">
      <div className="w-16 h-1.5 rounded-full bg-line overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="font-mono text-xs text-ink2">{pct}%</span>
    </div>
  );
}
