'use client';

import React from 'react';

const STATUS_MAP: Record<string, { label: string; cls: string; pulse?: boolean }> = {
  approved: { label: 'Approved', cls: 'bg-ok-bg text-ok ring-ok/25' },
  completed: { label: 'Completed', cls: 'bg-ok-bg text-ok ring-ok/25' },
  needs_review: { label: 'Needs review', cls: 'bg-wn-bg text-wn ring-wn/30' },
  failed: { label: 'Failed', cls: 'bg-er-bg text-er ring-er/30' },
  processing: { label: 'Processing', cls: 'bg-info-bg text-info ring-info/25', pulse: true },
  queued: { label: 'Queued', cls: 'bg-chip text-ink2 ring-lineStrong/60', pulse: true },
  rejected: { label: 'Rejected', cls: 'bg-er-bg text-er ring-er/30' },
};

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_MAP[status] || { label: status, cls: 'bg-chip text-ink2 ring-lineStrong/60' };
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ring-1 ring-inset ${cfg.cls}`}
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        {cfg.pulse && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-60" />
        )}
        <span className="relative inline-flex rounded-full h-2 w-2 bg-current" />
      </span>
      {cfg.label}
    </span>
  );
}

export function FileTypeChip({ mime, filename }: { mime?: string; filename?: string }) {
  const ext = (filename?.split('.').pop() || mime?.split('/').pop() || 'DOC').toUpperCase().slice(0, 4);
  return (
    <span className="inline-flex h-7 items-center px-2.5 rounded-lg bg-accent-soft ring-1 ring-inset ring-accent/20 font-mono text-[11px] font-semibold text-accent-text whitespace-nowrap shrink-0">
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
          className={`h-full rounded-full transition-all duration-300 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="font-mono ll-num text-xs text-ink2 w-9 text-right">{pct}%</span>
    </div>
  );
}
