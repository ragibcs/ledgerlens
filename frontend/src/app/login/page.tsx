'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useState } from 'react';
import { apiFetch, setAuth, UserProfile } from '@/lib/api';

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionExpired = searchParams.get('reason') === 'expired';
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [mustChange, setMustChange] = useState(false);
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
      const res = await apiFetch<{ user: UserProfile & { mustChangePassword?: boolean } }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuth(undefined, res.user);
      if (res.user.mustChangePassword) {
        setMustChange(true);
        return;
      }
      router.replace('/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: password, newPassword }),
      });
      router.replace('/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-paper">
      {/* Left Desktop Ledger Showcase (login-d.dc.html) */}
      <section className="hidden lg:flex flex-1 min-w-0 bg-ledger text-card p-14 flex-col relative overflow-hidden">
        <div className="flex items-center gap-2.5">
          <svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="9" fill="#F6C945" />
            <path d="M8 10h11M8 16h8M8 22h6" stroke="#16201B" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="22" cy="20" r="4.5" fill="none" stroke="#16201B" strokeWidth="2.4" />
          </svg>
          <span className="font-display font-semibold text-[26px]">Ledgerlight</span>
        </div>

        <h1 className="font-display font-normal text-[52px] leading-[1.08] max-w-[560px] mt-16">
          Every number on an invoice, <span className="text-highlighter font-semibold">traced back</span> to the page it came from.
        </h1>
        <p className="text-[17px] leading-relaxed text-[#CFC8B5] max-w-[500px] mt-6">
          Read invoices from scans, PDFs and spreadsheets. Check the math. Fix what is wrong, with every change on the record.
        </p>

        <div className="mt-auto relative pt-12">
          <div className="w-[420px] -rotate-2 bg-white text-[#2A2F2C] rounded-md p-6 shadow-2xl text-xs">
            <div className="flex justify-between items-center">
              <b className="tracking-wider">ATLAS FREIGHT LTD</b>
              <span className="font-mono">INV-2291</span>
            </div>
            <div className="h-px bg-gray-200 my-3" />
            <div className="flex justify-between py-1"><span>Subtotal</span><span className="font-mono">4,490.00</span></div>
            <div className="flex justify-between py-1"><span>VAT 5%</span><span className="font-mono">224.50</span></div>
            <div className="flex justify-between py-1 font-bold text-sm">
              <span>Total</span>
              <span className="font-mono"><span className="ll-hl">4,714.50</span></span>
            </div>
          </div>

          <div className="absolute right-8 bottom-16 w-[200px] rotate-3 bg-highlighter text-ledger rounded-btn p-4 text-xs leading-snug shadow-xl">
            <b className="font-semibold">Total checked.</b>
            <br />
            Subtotal plus tax matches to the cent.
          </div>
        </div>
      </section>

      {/* Right Sign-in Panel */}
      <section className="w-full lg:w-[540px] flex-none flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-[400px] space-y-6">
          <div className="lg:hidden flex items-center gap-2.5">
            <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="9" fill="#F6C945" />
              <path d="M8 10h11M8 16h8M8 22h6" stroke="#16201B" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx="22" cy="20" r="4.5" fill="none" stroke="#16201B" strokeWidth="2.4" />
            </svg>
            <span className="font-display font-semibold text-2xl">Ledgerlight</span>
          </div>

          <div>
            <div className="ll-lbl">{mode === 'login' ? 'Welcome back' : 'New reviewer'}</div>
            <h2 className="font-display font-semibold text-3xl mt-1.5">
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </h2>
          </div>

          {sessionExpired && !error && !mustChange && (
            <div role="status" className="rounded-btn bg-wn-bg border border-wn/25 text-wn px-4 py-3 text-sm font-medium">
              Your session expired. Sign in again to continue.
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-btn bg-er-bg border border-er/25 text-er px-4 py-3 text-sm font-medium">
              {error}
            </div>
          )}

          {mustChange ? (
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div role="status" className="rounded-btn bg-wn-bg border border-wn/25 text-wn px-4 py-3 text-xs font-medium">
                You must set a new password (at least 12 characters) before continuing.
              </div>
              <div>
                <label htmlFor="npw" className="block text-xs font-medium mb-1.5">New password</label>
                <input
                  id="npw"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={12}
                  aria-invalid={Boolean(error)}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 12 characters"
                  className="ll-input h-12 px-3.5 text-sm"
                />
              </div>
              <button type="submit" disabled={loading} className="ll-btn ll-btn-primary w-full h-12 text-[15px]">
                {loading ? 'Updating…' : 'Update password & continue'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="fullname" className="block text-xs font-medium mb-1.5">Full name</label>
                <input
                  id="fullname"
                  type="text"
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="A. Karim"
                  className="ll-input h-12 px-3.5 text-sm"
                />
              </div>
            )}

            <div>
              <label htmlFor="em" className="block text-xs font-medium mb-1.5">Work email</label>
              <input
                id="em"
                type="email"
                autoComplete="email"
                required
                aria-invalid={Boolean(error)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="ll-input h-12 px-3.5 text-sm font-mono"
              />
            </div>

            <div>
              <label htmlFor="pw" className="block text-xs font-medium mb-1.5">Password</label>
              <input
                id="pw"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'register' ? 12 : 6}
                aria-invalid={Boolean(error)}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 12 characters' : undefined}
                className="ll-input h-12 px-3.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="ll-btn ll-btn-primary w-full h-12 text-[15px] disabled:opacity-50"
            >
              {loading ? 'Signing in…' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
            </form>
          )}

          <p className="text-xs text-mute leading-relaxed">
            Access is by invitation in production. Sessions expire automatically. Ask your admin if you need a role change.
          </p>

          <div className="pt-4 border-t border-line flex items-center justify-between text-xs text-ink2">
            <span>{mode === 'login' ? 'Local dev? Create a reviewer account' : 'Already have an account?'}</span>
            <button
              type="button"
              onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
              className="font-semibold text-ink underline underline-offset-4"
            >
              {mode === 'login' ? 'Register' : 'Sign in'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-paper" />}>
      <LoginPageContent />
    </Suspense>
  );
}
