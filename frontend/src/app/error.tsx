'use client';

import React from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen bg-paper flex items-center justify-center p-6">
      <div className="ll-card max-w-md w-full p-8 space-y-4">
        <div className="ll-lbl text-er">Unexpected error</div>
        <h1 className="font-display font-semibold text-2xl">Something broke on our side</h1>
        <p className="text-sm text-ink2 leading-relaxed">
          {error.message || 'An unexpected interface error occurred. Your documents are safe.'}
        </p>
        <button type="button" onClick={reset} className="ll-btn ll-btn-primary">
          Try again
        </button>
      </div>
    </div>
  );
}
