'use client';

import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { apiFetch, setAuth, UserProfile } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('admin@ledgerlight.local');
  const [password, setPassword] = useState('ChangeMe123!');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const body = mode === 'login' ? { email, password } : { email, password, fullName };
      const res = await apiFetch<{ accessToken: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuth(res.accessToken, res.user);
      router.replace('/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-paper px-4 py-8">
      <div className="w-full max-w-[440px] ll-card p-8 md:p-10 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="9" fill="#F6C945" />
            <path d="M8 10h11M8 16h8M8 22h6" stroke="#16201B" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="22" cy="20" r="4.5" fill="none" stroke="#16201B" strokeWidth="2.4" />
          </svg>
          <div>
            <div className="font-display font-semibold text-2xl leading-none">Ledgerlight</div>
            <div className="text-xs text-mute mt-1">A ledger, lit from the side.</div>
          </div>
        </div>

        <h1 className="font-display font-semibold text-[28px] leading-tight mb-2">
          {mode === 'login' ? 'Sign in to your ledger' : 'Create reviewer account'}
        </h1>
        <p className="text-sm text-ink2 mb-6">
          Multi-LLM invoice extraction, exact decimal validation, and source-grounded review.
        </p>

        {error && (
          <div className="mb-4 rounded-btn bg-er-bg text-er px-4 py-3 text-sm font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="ll-lbl block mb-1.5">Full name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Amina Rahman"
                className="w-full h-11 px-3.5 rounded-btn border border-line bg-white text-sm focus:outline-none focus:border-ink"
              />
            </div>
          )}

          <div>
            <label className="ll-lbl block mb-1.5">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-11 px-3.5 rounded-btn border border-line bg-white text-sm font-mono focus:outline-none focus:border-ink"
            />
          </div>

          <div>
            <label className="ll-lbl block mb-1.5">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-11 px-3.5 rounded-btn border border-line bg-white text-sm focus:outline-none focus:border-ink"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="ll-btn ll-btn-primary w-full mt-2 disabled:opacity-50"
          >
            {loading ? 'Authenticating…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-line flex items-center justify-between text-xs text-ink2">
          <span>{mode === 'login' ? 'Need an account?' : 'Already have an account?'}</span>
          <button
            type="button"
            onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
            className="font-semibold text-ink underline underline-offset-4"
          >
            {mode === 'login' ? 'Register' : 'Sign in'}
          </button>
        </div>
      </div>
    </div>
  );
}
