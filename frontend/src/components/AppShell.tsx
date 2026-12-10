'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import {
  FileText,
  History,
  LayoutGrid,
  LogOut,
  Search,
  Upload,
} from 'lucide-react';
import { apiFetch, clearAuth, getStoredUser, UserProfile } from '@/lib/api';

const NAV_ITEMS = [
  { href: '/', label: 'Overview', mobileLabel: 'Home', icon: LayoutGrid },
  { href: '/upload', label: 'Upload', mobileLabel: 'Upload', icon: Upload },
  { href: '/documents', label: 'Documents', mobileLabel: 'Docs', icon: FileText },
  { href: '/search', label: 'Search', mobileLabel: 'Search', icon: Search },
  { href: '/jobs', label: 'Jobs', mobileLabel: 'Jobs', icon: History },
];

function getInitials(name?: string): string {
  if (!name) return 'LL';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase();
}

export function AppShell({
  children,
  reviewCount,
  queueHealthy,
  workerCount,
  stalledCount,
  collapsed = false,
}: {
  children: React.ReactNode;
  reviewCount?: number;
  queueHealthy?: boolean | null;
  workerCount?: number | null;
  stalledCount?: number | null;
  collapsed?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    const cached = getStoredUser();
    if (cached) {
      setUser(cached);
    } else {
      apiFetch<{ user: UserProfile }>('/auth/me')
        .then((res) => setUser(res.user))
        .catch(() => router.replace('/login'));
    }
  }, [router]);

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore network failure on logout
    }
    clearAuth();
    router.replace('/login');
  };

  const initials = getInitials(user?.fullName);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-paper text-ink">
      {/* Mobile 390px Top Bar */}
      <header className="md:hidden h-[60px] px-4 flex items-center justify-between bg-paper border-b border-line/60 sticky top-0 z-30">
        <Link href="/" className="flex items-center gap-2">
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="9" fill="#F6C945" />
            <path d="M8 10h11M8 16h8M8 22h6" stroke="#16201B" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="22" cy="20" r="4.5" fill="none" stroke="#16201B" strokeWidth="2.4" />
          </svg>
          <span className="font-display font-semibold text-xl">Ledgerlight</span>
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          title="Sign out"
          className="w-9 h-9 rounded-full bg-highlighter text-ledger flex items-center justify-center font-semibold text-xs"
        >
          {initials}
        </button>
      </header>

      {/* Desktop Sidebar: 72px icon rail on Review, 232px full sidebar elsewhere */}
      <aside
        className={`hidden md:flex md:flex-none bg-ledger text-card flex-col sticky top-0 h-screen ${
          collapsed ? 'md:w-[72px] p-3 items-center' : 'md:w-[232px] p-4'
        }`}
      >
        <Link
          href="/"
          className={`flex items-center gap-2.5 ${collapsed ? 'justify-center pb-6 pt-1' : 'px-1.5 pb-7 pt-1'}`}
          title="Ledgerlight"
        >
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="9" fill="#F6C945" />
            <path d="M8 10h11M8 16h8M8 22h6" stroke="#16201B" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="22" cy="20" r="4.5" fill="none" stroke="#16201B" strokeWidth="2.4" />
          </svg>
          {!collapsed && (
            <span className="font-display font-semibold text-[22px] tracking-tight text-card">
              Ledgerlight
            </span>
          )}
        </Link>

        <nav aria-label="Main navigation" className={`flex flex-col gap-1 ${collapsed ? 'items-center' : 'w-full'}`}>
          {NAV_ITEMS.filter((item) => !(user?.role === 'viewer' && item.href === '/upload')).map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                title={label}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center transition-colors ${
                  collapsed
                    ? 'w-12 h-12 rounded-[14px] justify-center'
                    : 'gap-3 h-11 px-3.5 rounded-btn text-sm font-medium'
                } ${active ? 'bg-ledgerActive text-card' : 'text-[#CFC8B5] hover:bg-ledgerActive/60 hover:text-card'}`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {!collapsed && <span>{label}</span>}
                {!collapsed && href === '/documents' && typeof reviewCount === 'number' && reviewCount > 0 && (
                  <span className="ml-auto font-mono text-xs font-medium bg-highlighter text-ledger rounded-full px-2 py-0.5">
                    {reviewCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-3.5 w-full">
          {!collapsed && (
            <div className="bg-[#1E2B25] rounded-[14px] p-3.5 text-[#CFC8B5] text-[13px] leading-snug">
              <div className="flex items-center gap-2 text-card font-medium">
                <span
                  className={`w-2 h-2 rounded-full ${
                    queueHealthy === true ? 'bg-[#6FCB9F]' : queueHealthy === false ? 'bg-er' : 'bg-[#CFC8B5]'
                  }`}
                />
                {queueHealthy === true
                  ? 'Queue healthy'
                  : queueHealthy === false
                  ? 'Queue degraded'
                  : 'Queue status unknown'}
              </div>
              <div className="mt-1.5">
                {typeof workerCount === 'number'
                  ? `${workerCount} worker${workerCount === 1 ? '' : 's'} online${
                      typeof stalledCount === 'number' ? ` · ${stalledCount} stalled` : ''
                    }`
                  : 'Status unavailable'}
              </div>
            </div>
          )}

          <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between px-1'}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-highlighter text-ledger flex items-center justify-center font-semibold text-xs shrink-0">
                {initials}
              </div>
              {!collapsed && (
                <div className="truncate text-xs">
                  <div className="text-card font-medium truncate">{user?.fullName || 'User'}</div>
                  <div className="text-[#CFC8B5] truncate">{user?.role || '—'}</div>
                </div>
              )}
            </div>
            {!collapsed && (
              <button
                onClick={handleLogout}
                title="Sign out"
                className="p-2 rounded-lg hover:bg-ledgerActive text-[#CFC8B5] hover:text-card"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-20 md:pb-8">{children}</main>

      {/* Mobile 390px Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-ledger text-card border-t border-ledgerActive flex justify-around px-2 py-1.5 z-40">
        {NAV_ITEMS.map(({ href, mobileLabel, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex flex-col items-center justify-center min-w-[56px] min-h-[44px] rounded-lg px-2 text-[11px] font-medium ${
                active ? 'text-highlighter' : 'text-[#CFC8B5]'
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span>{mobileLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
