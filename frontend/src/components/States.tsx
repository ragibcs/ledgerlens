'use client';

import Link from 'next/link';
import React from 'react';
import { FileText, Upload } from 'lucide-react';

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="p-6 space-y-4" role="status" aria-busy="true" aria-label="Loading content">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="h-14 rounded-btn ll-shimmer" />
        <div className="h-14 rounded-btn ll-shimmer" />
        <div className="h-14 rounded-btn ll-shimmer" />
      </div>
      <div className="space-y-3 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3.5 py-1">
            <div className="w-10 h-10 rounded-xl ll-shimmer shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 rounded-md ll-shimmer w-3/5" />
              <div className="h-2.5 rounded-md ll-shimmer w-2/5" />
            </div>
            <div className="hidden sm:block h-6 rounded-full ll-shimmer w-20" />
            <div className="h-3.5 rounded-md ll-shimmer w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonKpiGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" role="status" aria-busy="true" aria-label="Loading metrics">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="ll-card p-5 space-y-3">
          <div className="h-3 w-24 rounded ll-shimmer" />
          <div className="h-8 w-20 rounded-md ll-shimmer" />
          <div className="h-2.5 w-28 rounded ll-shimmer" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonReviewPane() {
  return (
    <div className="p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5" role="status" aria-busy="true" aria-label="Loading document review">
      <div className="ll-card p-5 lg:col-span-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="h-8 w-44 rounded-lg ll-shimmer" />
          <div className="h-6 w-32 rounded-full ll-shimmer" />
        </div>
        <div className="h-[56vh] rounded-xl ll-shimmer" />
      </div>
      <div className="lg:col-span-6 space-y-4">
        <div className="flex gap-2">
          <div className="h-9 w-20 rounded-full ll-shimmer" />
          <div className="h-9 w-24 rounded-full ll-shimmer" />
          <div className="h-9 w-20 rounded-full ll-shimmer" />
          <div className="h-9 w-20 rounded-full ll-shimmer" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="ll-card p-4 space-y-2.5">
              <div className="flex justify-between">
                <div className="h-3 w-24 rounded ll-shimmer" />
                <div className="h-3 w-10 rounded ll-shimmer" />
              </div>
              <div className="h-9 w-full rounded-lg ll-shimmer" />
              <div className="h-1.5 w-full rounded-full ll-shimmer" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function EmptyDocumentsState({
  title = 'No documents yet',
  description = 'Upload your first invoice PDF, scan, or spreadsheet and every extracted value will be traced directly to its source.',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="p-10 md:p-14 flex flex-col items-center justify-center text-center gap-4">
      <div className="relative">
        <div className="w-16 h-16 rounded-2xl bg-accent-soft border border-accent/20 flex items-center justify-center text-accent-text shadow-sm">
          <FileText className="w-8 h-8" strokeWidth={1.7} aria-hidden="true" />
        </div>
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-accent text-accent-on flex items-center justify-center shadow"
        >
          <Upload className="w-3 h-3" />
        </span>
      </div>
      <h3 className="font-display font-semibold text-2xl tracking-tight text-ink">{title}</h3>
      <p className="text-sm text-ink2 max-w-[380px] leading-relaxed">{description}</p>
      <Link href="/upload" className="ll-btn ll-btn-primary">
        <Upload className="w-4 h-4" aria-hidden="true" />
        Upload invoices
      </Link>
    </div>
  );
}
