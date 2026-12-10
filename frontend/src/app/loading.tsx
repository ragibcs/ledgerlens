import React from 'react';
import { SkeletonRows } from '@/components/States';

export default function Loading() {
  return (
    <div className="min-h-screen bg-paper p-8 max-w-[1100px] mx-auto">
      <div className="ll-card">
        <SkeletonRows rows={6} />
      </div>
    </div>
  );
}
