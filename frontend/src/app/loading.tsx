import React from 'react';
import { SkeletonKpiGrid, SkeletonRows } from '@/components/States';

export default function Loading() {
  return (
    <div className="min-h-screen bg-paper px-4 md:px-10 py-8 max-w-[1220px] mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-accent to-[#06B6D4] flex items-center justify-center shadow-glow">
          <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
        </div>
        <div className="space-y-1.5">
          <div className="h-3 w-28 rounded ll-shimmer" />
          <div className="h-5 w-48 rounded-md ll-shimmer" />
        </div>
      </div>
      <SkeletonKpiGrid count={4} />
      <div className="ll-card">
        <SkeletonRows rows={5} />
      </div>
    </div>
  );
}
