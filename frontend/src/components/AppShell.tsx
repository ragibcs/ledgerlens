'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { FileText, History, LayoutGrid, Search, Settings, Star, Upload } from 'lucide-react';
import { apiFetch, GITHUB_REPO_URL } from '@/lib/api';
import { OnboardingModal } from '@/components/OnboardingModal';
import { ThemeCycleButton, ThemeToggle } from '@/components/ThemeProvider';

const NAV_ITEMS = [
  { href: '/', label: 'Overview', mobileLabel: 'Home', icon: LayoutGrid },
  { href: '/upload', label: 'Upload', mobileLabel: 'Upload', icon: Upload },
  { href: '/documents', label: 'Documents', mobileLabel: 'Docs', icon: FileText },
  { href: '/search', label: 'Search', mobileLabel: 'Search', icon: Search },
  { href: '/jobs', label: 'Jobs', mobileLabel: 'Jobs', icon: History },
  { href: '/settings', label: 'Settings', mobileLabel: 'Settings', icon: Settings },
];

function BrandMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0 drop-shadow-sm">
      <defs>
        <linearGradient id="llBrandGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#071633" />
          <stop offset="58%" stopColor="#1D63DC" />
          <stop offset="100%" stopColor="#FFD166" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#llBrandGrad)" />
      <path d="M8 10h11M8 16h8M8 22h6" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" />
      <circle cx="22" cy="20" r="4.5" fill="none" stroke="#FFD166" strokeWidth="2.3" />
    </svg>
  );
}

export function AppShell({
  children,
  reviewCount: reviewCountProp,
  queueHealthy: queueHealthyProp,
  workerCount: workerCountProp,
  stalledCount: stalledCountProp,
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

  const needsOwnStatus = reviewCountProp === undefined && queueHealthyProp === undefined;
  const [own, setOwn] = useState<{
    review?: number;
    healthy: boolean | null;
    workers: number | null;
    stalled: number | null;
  } | null>(null);
  useEffect(() => {
    if (!needsOwnStatus) return;
    let active = true;
    const load = () =>
      apiFetch<{
        counts: { needsReview: number };
        queue: { healthy: boolean; workers: number; stalled?: number };
      }>('/documents/stats/summary')
        .then((r) => {
          if (active)
            setOwn({
              review: r.counts.needsReview,
              healthy: r.queue.healthy,
              workers: r.queue.workers,
              stalled: r.queue.stalled ?? null,
            });
        })
        .catch(() => {
          if (active) setOwn(null);
        });
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 20000);
    return () => {
      active = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [needsOwnStatus]);

  const reviewCount = reviewCountProp ?? own?.review;
  const queueHealthy = queueHealthyProp !== undefined ? queueHealthyProp : (own?.healthy ?? null);
  const workerCount = workerCountProp !== undefined ? workerCountProp : (own?.workers ?? null);
  const stalledCount = stalledCountProp !== undefined ? stalledCountProp : (own?.stalled ?? null);
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  const queueLabel =
    queueHealthy === true
      ? 'Queue healthy'
      : queueHealthy === false
        ? 'Queue degraded'
        : 'Checking queue…';
  const queueDot =
    queueHealthy === true ? 'bg-ok' : queueHealthy === false ? 'bg-er' : 'bg-mute';

  return (
    <div className="min-h-screen flex flex-col md:flex-row text-ink">
      {/* WCAG 2.2 AA Skip Navigation Link */}
      <a href="#main-content" className="ll-skip-link">
        Skip to main content
      </a>

      {/* Mobile Top Bar */}
      <header className="md:hidden h-[60px] px-4 flex items-center justify-between ll-sidebar-glass border-b border-line sticky top-0 z-30">
        <Link href="/" className="flex items-center gap-2.5 min-h-[44px]" aria-label="Ledgerlens home">
          <BrandMark size={28} />
          <span className="font-display font-bold text-lg tracking-tight text-sideInk">Ledgerlens</span>
        </Link>
        <div className="flex items-center gap-2">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border border-line bg-chip text-xs font-semibold text-ink hover:bg-hover transition-colors"
          >
            <Star className="w-3.5 h-3.5 text-wn fill-wn" aria-hidden="true" />
            <span>Star</span>
          </a>
          <ThemeToggle compact />
        </div>
      </header>

      {/* Desktop Glass Blueprint Sidebar (72px rail on Review, 248px full elsewhere) */}
      <aside
        aria-label="Sidebar"
        className={`hidden md:flex md:flex-none ll-sidebar-glass text-sideInk flex-col sticky top-0 h-screen border-r border-line ${
          collapsed ? 'md:w-[72px] p-3 items-center' : 'md:w-[248px] p-4'
        }`}
      >
        <Link
          href="/"
          className={`flex items-center gap-2.5 rounded-btn transition-opacity hover:opacity-90 ${
            collapsed ? 'justify-center pb-6 pt-1' : 'px-2 pb-6 pt-1'
          }`}
          title="Ledgerlens"
          aria-label={collapsed ? 'Ledgerlens' : undefined}
        >
          <BrandMark size={32} />
          {!collapsed && (
            <div className="flex flex-col leading-none">
              <span className="font-display font-bold text-[19px] tracking-tight text-sideInk">
                Ledgerlens
              </span>
              <span className="text-[10px] font-medium text-mute tracking-wide uppercase mt-0.5">
                Doc Intelligence
              </span>
            </div>
          )}
        </Link>

        <nav
          aria-label="Main navigation"
          className={`flex flex-col gap-1 ${collapsed ? 'items-center' : 'w-full'}`}
        >
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                title={label}
                aria-label={collapsed ? label : undefined}
                aria-current={active ? 'page' : undefined}
                className={`relative flex items-center transition-all duration-150 ${
                  collapsed
                    ? 'w-11 h-11 rounded-xl justify-center'
                    : 'gap-3 h-10 px-3 rounded-btn text-[13.5px] font-medium'
                } ${
                  active
                    ? 'bg-ledgerActive text-sideActiveFg font-semibold shadow-sm'
                    : 'text-sideFg hover:bg-hover hover:text-sideInk'
                }`}
              >
                {active && !collapsed && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-accent"
                  />
                )}
                <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.85} aria-hidden="true" />
                {!collapsed && <span className="truncate">{label}</span>}
                {!collapsed &&
                  href === '/documents' &&
                  typeof reviewCount === 'number' &&
                  reviewCount > 0 && (
                    <span
                      aria-label={`${reviewCount} needing review`}
                      className="ml-auto font-mono ll-num text-[11px] font-semibold bg-accent text-accent-on rounded-full px-2 py-0.5 whitespace-nowrap shrink-0"
                    >
                      {reviewCount}
                    </span>
                  )}
              </Link>
            );
          })}
        </nav>

        <div className={`mt-auto flex flex-col gap-3 w-full ${collapsed ? 'items-center' : ''}`}>
          {!collapsed ? (
            <div className="ll-neo-well rounded-2xl p-3.5 text-ink2 text-xs leading-snug">
              <div className="flex items-center gap-2 text-ink font-semibold">
                <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                  {queueHealthy === true && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-ok opacity-50" />
                  )}
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${queueDot}`} />
                </span>
                <span>{queueLabel}</span>
              </div>
              <div className="mt-1.5 font-mono ll-num text-[11px] text-mute">
                {typeof workerCount === 'number'
                  ? `${workerCount} worker${workerCount === 1 ? '' : 's'} online${
                      typeof stalledCount === 'number' ? ` · ${stalledCount} stalled` : ''
                    }`
                  : 'Connecting to workers…'}
              </div>
            </div>
          ) : (
            <span
              role="img"
              aria-label={queueLabel}
              title={queueLabel}
              className={`w-2.5 h-2.5 rounded-full ${queueDot}`}
            />
          )}

          {collapsed ? (
            <>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="Star Ledgerlens on GitHub"
                aria-label="Star Ledgerlens on GitHub"
                className="w-10 h-10 rounded-btn bg-chip border border-line hover:bg-hover flex items-center justify-center text-wn transition-colors"
              >
                <Star className="w-4 h-4 fill-wn" aria-hidden="true" />
              </a>
              <ThemeCycleButton />
            </>
          ) : (
            <>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-btn bg-chip hover:bg-hover border border-line text-xs font-semibold text-ink transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Star className="w-3.5 h-3.5 text-wn fill-wn" aria-hidden="true" />
                  <span>Star on GitHub</span>
                </span>
                <span className="font-mono text-[10px] text-mute">ragibcs ↗</span>
              </a>
              <div className="flex items-center justify-between gap-2 px-0.5">
                <ThemeToggle compact />
                <span className="font-mono text-[11px] text-mute">v3.6</span>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* Main Content with Mobile Safe-Area Bottom Clearance */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-w-0 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10 focus:outline-none"
      >
        {children}
      </main>

      <OnboardingModal />

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 ll-sidebar-glass text-sideInk border-t border-line flex justify-around px-1.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] z-40"
      >
        {NAV_ITEMS.map(({ href, mobileLabel, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center min-w-[50px] min-h-[44px] rounded-xl px-1.5 text-[10.5px] font-medium transition-colors ${
                active ? 'text-sideActiveFg bg-ledgerActive font-semibold' : 'text-sideFg'
              }`}
            >
              <Icon className="w-[18px] h-[18px] mb-0.5 shrink-0" strokeWidth={active ? 2.2 : 1.85} aria-hidden="true" />
              <span className="whitespace-nowrap">{mobileLabel}</span>
              {href === '/documents' && typeof reviewCount === 'number' && reviewCount > 0 && (
                <span
                  aria-label={`${reviewCount} needing review`}
                  className="absolute top-0.5 right-0.5 font-mono ll-num text-[9px] leading-none font-bold bg-accent text-accent-on rounded-full px-1.5 py-0.5"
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
