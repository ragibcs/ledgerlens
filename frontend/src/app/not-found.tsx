import Link from 'next/link';
import React from 'react';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-paper flex items-center justify-center p-6">
      <div className="ll-card max-w-md w-full p-8 text-center space-y-4">
        <div className="ll-lbl">404</div>
        <h1 className="font-display font-semibold text-3xl">Page not found</h1>
        <p className="text-sm text-ink2">The document or route you requested does not exist.</p>
        <Link href="/" className="ll-btn ll-btn-primary">
          Back to overview
        </Link>
      </div>
    </div>
  );
}
