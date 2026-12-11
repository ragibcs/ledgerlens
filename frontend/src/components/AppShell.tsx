'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  FileText,
  History,
  LayoutGrid,
  LogOut,
  Search,
  Upload,
} from 'lucide-react';
import { apiFetch, clearAuth, getStoredUser, setAuth, UserProfile } from '@/lib/api';

const CurrentUserContext = createContext<UserProfile | null>(null);

export function useCurrentUser(): UserProfile | null {
  return useContext(CurrentUserContext);
}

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
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      const cached = getStoredUser();
      if (cached) {
        setUser(cached);
        setAuthReady(true);
        return;
      }
      apiFetch<{ user: UserProfile }>('/auth/me')
        .then((res) => {
          if (!active) return;
          setAuth(undefined, res.user);
          setUser(res.user);
          setAuthReady(true);
        })
        .catch(() => {
          if (!active) return;
          router.replace('/login');
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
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
  const visibleNavItems = NAV_ITEMS.filter((item) => !(user?.role === 'viewer' && item.href === '/upload'));

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-paper text-ink">
      {/* WCAG 2.2 AA Skip Navigation Link */}
      <a href="#main-content" className="ll-skip-link">
        Skip to main content
      </a>

      {/* Mobile Top Bar */}
      <header className="md:hidden h-[60px] px-4 flex items-center justify-between bg-paper/95 backdrop-blur-sm border-b border-line sticky top-0 z-30">
        <Link href="/" className="flex items-center gap-2.5 min-h-[44px]">
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
            <rect width="32" height="32" rx="9" fill="#F6C945" />
            <path d="M8 10h11M8 16h8M8 22h6" stroke="#16201B" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="22" cy="20" r="4.5" fill="none" stroke="#16201B" strokeWidth="2.4" />
          </svg>
          <span className="font-display font-semibold text-xl tracking-tight">Ledgerlight</span>
        </Link>
        <div className="flex items-center gap-2">
          <div
            aria-hidden="true"
            className="w-8 h-8 rounded-full bg-highlighter text-ledger flex items-center justify-center font-semibold text-xs shrink-0"
          >
            {initials}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 rounded-btn border border-line bg-card text-xs font-medium text-ink hover:bg-chip cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      {/* Desktop Sidebar: 72px icon rail on Review, 232px full sidebar elsewhere */}
      <aside
        aria-label="Sidebar"
        className={`hidden md:flex md:flex-none bg-ledger text-card flex-col sticky top-0 h-screen border-r border-ledgerActive/80 ${
          collapsed ? 'md:w-[72px] p-3 items-center' : 'md:w-[232px] p-4'
        }`}
      >
        <Link
          href="/"
          className={`flex items-center gap-2.5 rounded-btn transition-opacity hover:opacity-90 ${
            collapsed ? 'justify-center pb-6 pt-1' : 'px-1.5 pb-7 pt-1'
          }`}
          title="Ledgerlight"
          aria-label="Ledgerlight Home"
        >
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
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
          {visibleNavItems.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                title={label}
                aria-label={collapsed ? label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`relative flex items-center transition-colors duration-150 ${
                  collapsed
                    ? 'w-12 h-12 rounded-[14px] justify-center'
                    : 'gap-3 h-11 px-3.5 rounded-btn text-sm font-medium'
                } ${
                  active
                    ? 'bg-ledgerActive text-card shadow-sm'
                    : 'text-[#CFC8B5] hover:bg-ledgerActive/60 hover:text-card'
                }`}
              >
                {active && !collapsed && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-highlighter"
                  />
                )}
                <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={1.9} aria-hidden="true" />
                {!collapsed && <span className="truncate">{label}</span>}
                {!collapsed && href === '/documents' && typeof reviewCount === 'number' && reviewCount > 0 && (
                  <span
                    aria-label={`${reviewCount} needing review`}
                    className="ml-auto font-mono ll-num text-xs font-semibold bg-highlighter text-ledger rounded-full px-2 py-0.5 whitespace-nowrap shrink-0"
                  >
                    {reviewCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-3.5 w-full">
          {!collapsed && (
            <div className="bg-[#1E2B25] border border-white/5 rounded-[14px] p-3.5 text-[#CFC8B5] text-[13px] leading-snug">
              <div className="flex items-center gap-2 text-card font-medium">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    queueHealthy === true ? 'bg-[#6FCB9F]' : queueHealthy === false ? 'bg-er' : 'bg-[#CFC8B5]'
                  }`}
                />
                <span>
                  {queueHealthy === true
                    ? 'Queue healthy'
                    : queueHealthy === false
                    ? 'Queue degraded'
                    : 'Queue status unknown'}
                </span>
              </div>
              <div className="mt-1.5 font-mono ll-num text-xs text-[#CFC8B5]/90">
                {typeof workerCount === 'number'
                  ? `${workerCount} worker${workerCount === 1 ? '' : 's'} online${
                      typeof stalledCount === 'number' ? ` · ${stalledCount} stalled` : ''
                    }`
                  : 'Status unavailable'}
              </div>
            </div>
          )}

          <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between gap-2 px-1'}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                aria-hidden="true"
                className="w-9 h-9 rounded-full bg-highlighter text-ledger flex items-center justify-center font-semibold text-xs shrink-0"
              >
                {initials}
              </div>
              {!collapsed && (
                <div className="truncate text-xs">
                  <div className="text-card font-medium truncate">{user?.fullName || 'User'}</div>
                  <div className="text-[#CFC8B5] capitalize truncate">{user?.role || '—'}</div>
                </div>
              )}
            </div>
            {!collapsed && (
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-ledgerActive text-[#CFC8B5] hover:text-card transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content with Mobile Safe-Area Bottom Clearance */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-w-0 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10 focus:outline-none"
      >
        <CurrentUserContext.Provider value={user}>
          {authReady ? (
            children
          ) : (
            <div
              role="status"
              aria-label="Verifying session"
              className="p-6 sm:p-10 max-w-[1280px] mx-auto space-y-5"
            >
              <div className="h-8 w-48 rounded-lg bg-line/60 animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="h-28 rounded-card bg-card border border-line animate-pulse" />
                <div className="h-28 rounded-card bg-card border border-line animate-pulse" />
                <div className="h-28 rounded-card bg-card border border-line animate-pulse" />
              </div>
              <div className="h-64 rounded-card bg-card border border-line animate-pulse" />
            </div>
          )}
        </CurrentUserContext.Provider>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 bg-ledger/95 backdrop-blur-sm text-card border-t border-ledgerActive flex justify-around px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] z-40"
      >
        {visibleNavItems.map(({ href, mobileLabel, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center min-w-[56px] min-h-[44px] rounded-lg px-2 text-[11px] font-medium transition-colors ${
                active ? 'text-highlighter bg-ledgerActive/70' : 'text-[#CFC8B5]'
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span className="whitespace-nowrap">{mobileLabel}</span>
              {href === '/documents' && typeof reviewCount === 'number' && reviewCount > 0 && (
                <span
                  aria-label={`${reviewCount} needing review`}
                  className="absolute top-0.5 right-1 font-mono ll-num text-[10px] leading-none font-bold bg-highlighter text-ledger rounded-full px-1.5 py-0.5"
                >
                  {reviewCount > 99 ? '99+' : reviewCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
