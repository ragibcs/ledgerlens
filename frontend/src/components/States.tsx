'use client';

import Link from 'next/link';
import React from 'react';

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="p-6 space-y-4 animate-pulse" role="status" aria-busy="true" aria-label="Loading content">
      <div className="grid grid-cols-3 gap-3">
        <div className="h-14 rounded-btn bg-chip/80" />
        <div className="h-14 rounded-btn bg-chip/80" />
        <div className="h-14 rounded-btn bg-chip/80" />
      </div>
      <div className="space-y-3 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-chip/80 shrink-0" />
            <div className="h-3.5 rounded bg-chip/80 flex-1" />
            <div className="h-3.5 rounded bg-chip/80 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyDocumentsState({
  title = 'Nothing read yet',
  description = 'Upload your first invoice and it will appear here, with every value traced to its source.',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="p-10 md:p-12 flex flex-col items-center justify-center text-center gap-4">
      <svg width="114" height="90" viewBox="0 0 140 110" aria-hidden="true">
        <rect
          x="30"
          y="22"
          width="80"
          height="80"
          rx="8"
          fill="#FFFCF6"
          stroke="#CDBF9F"
          strokeWidth="2"
          strokeDasharray="6 5"
          transform="rotate(-6 70 62)"
        />
        <rect x="30" y="14" width="80" height="80" rx="8" fill="#fff" stroke="#17201C" strokeWidth="2" />
        <rect x="44" y="30" width="36" height="6" rx="3" fill="#17201C" />
        <rect x="44" y="46" width="52" height="4" rx="2" fill="#E3DAC8" />
        <rect x="44" y="56" width="46" height="4" rx="2" fill="#E3DAC8" />
        <rect x="64" y="72" width="32" height="10" rx="3" fill="#F6C945" />
      </svg>
      <h3 className="font-display font-semibold text-2xl tracking-tight text-ink">{title}</h3>
      <p className="text-sm text-ink2 max-w-[360px] leading-relaxed">{description}</p>
      <Link href="/upload" className="ll-btn ll-btn-primary">
        Upload invoices
      </Link>
    </div>
  );
}
