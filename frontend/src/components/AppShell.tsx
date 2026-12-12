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
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="9" fill="#F6C945" />
      <path d="M8 10h11M8 16h8M8 22h6" stroke="#16201B" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="22" cy="20" r="4.5" fill="none" stroke="#16201B" strokeWidth="2.4" />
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

  // Pages that already poll the overview pass these props; every other page gets them from a light background poll
  // so the review badge and queue status are never "unknown".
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
        : 'Queue status unknown';
  const queueDot =
    queueHealthy === true ? 'bg-[#6FCB9F]' : queueHealthy === false ? 'bg-[#F28B77]' : 'bg-sideFg/60';

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-paper text-ink">
      {/* WCAG 2.2 AA Skip Navigation Link */}
      <a href="#main-content" className="ll-skip-link">
        Skip to main content
      </a>

      {/* Mobile Top Bar */}
      <header className="md:hidden h-[60px] px-4 flex items-center justify-between bg-paper/95 backdrop-blur-sm border-b border-line sticky top-0 z-30">
        <Link href="/" className="flex items-center gap-2.5 min-h-[44px]" aria-label="Ledgerlens home">
          <BrandMark size={28} />
          <span className="font-display font-semibold text-xl tracking-tight">Ledgerlens</span>
        </Link>
        <div className="flex items-center gap-2">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 h-9 px-2.5 rounded-btn border border-line bg-card text-xs font-medium text-ink hover:bg-hover"
          >
            <Star className="w-3.5 h-3.5 text-highlighter fill-highlighter" aria-hidden="true" />
            <span>Star</span>
          </a>
          <ThemeToggle compact />
        </div>
      </header>

      {/* Desktop Sidebar: 72px icon rail on Review, 232px full sidebar elsewhere */}
      <aside
        aria-label="Sidebar"
        className={`hidden md:flex md:flex-none bg-ledger text-white flex-col sticky top-0 h-screen border-r border-white/5 ${
          collapsed ? 'md:w-[72px] p-3 items-center' : 'md:w-[232px] p-4'
        }`}
      >
        <Link
          href="/"
          className={`flex items-center gap-2.5 rounded-btn transition-opacity hover:opacity-90 ${
            collapsed ? 'justify-center pb-6 pt-1' : 'px-1.5 pb-6 pt-1'
          }`}
          title="Ledgerlens"
          aria-label="Ledgerlens Home"
        >
          <BrandMark size={32} />
          {!collapsed && (
            <span className="font-display font-semibold text-[22px] tracking-tight">Ledgerlens</span>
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
                className={`relative flex items-center transition-colors duration-150 ${
                  collapsed
                    ? 'w-12 h-12 rounded-[14px] justify-center'
                    : 'gap-3 h-11 px-3.5 rounded-btn text-sm font-medium'
                } ${
                  active
                    ? 'bg-ledgerActive text-white shadow-sm'
                    : 'text-sideFg hover:bg-ledgerActive/60 hover:text-white'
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
                {!collapsed &&
                  href === '/documents' &&
                  typeof reviewCount === 'number' &&
                  reviewCount > 0 && (
                    <span
                      aria-label={`${reviewCount} needing review`}
                      className="ml-auto font-mono ll-num text-xs font-semibold bg-highlighter text-onHl rounded-full px-2 py-0.5 whitespace-nowrap shrink-0"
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
            <div className="bg-white/[0.06] border border-white/5 rounded-[14px] p-3.5 text-sideFg text-[13px] leading-snug">
              <div className="flex items-center gap-2 text-white font-medium">
                <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${queueDot}`} />
                <span>{queueLabel}</span>
              </div>
              <div className="mt-1.5 font-mono ll-num text-xs text-sideFg/90">
                {typeof workerCount === 'number'
                  ? `${workerCount} worker${workerCount === 1 ? '' : 's'} online${
                      typeof stalledCount === 'number' ? ` · ${stalledCount} stalled` : ''
                    }`
                  : 'Status unavailable'}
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
                className="w-10 h-10 rounded-btn bg-white/[0.06] hover:bg-ledgerActive flex items-center justify-center text-highlighter transition-colors"
              >
                <Star className="w-4 h-4 fill-highlighter" aria-hidden="true" />
              </a>
              <ThemeCycleButton onDark />
            </>
          ) : (
            <>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-btn bg-white/[0.06] hover:bg-ledgerActive border border-white/10 text-xs font-medium text-white transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Star className="w-3.5 h-3.5 text-highlighter fill-highlighter" aria-hidden="true" />
                  <span>Star on GitHub</span>
                </span>
                <span className="font-mono text-[10px] text-sideFg/80">ragibcs ↗</span>
              </a>
              <div className="flex items-center justify-between gap-2 px-0.5">
                <ThemeToggle compact onDark />
                <span className="font-mono text-[11px] text-sideFg/70">v3.5</span>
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
        className="md:hidden fixed bottom-0 inset-x-0 bg-ledger/95 backdrop-blur-sm text-white border-t border-white/10 flex justify-around px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] z-40"
      >
        {NAV_ITEMS.map(({ href, mobileLabel, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center min-w-[56px] min-h-[44px] rounded-lg px-2 text-[11px] font-medium transition-colors ${
                active ? 'text-highlighter bg-ledgerActive/70' : 'text-sideFg'
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span className="whitespace-nowrap">{mobileLabel}</span>
              {href === '/documents' && typeof reviewCount === 'number' && reviewCount > 0 && (
                <span
                  aria-label={`${reviewCount} needing review`}
                  className="absolute top-0.5 right-1 font-mono ll-num text-[10px] leading-none font-bold bg-highlighter text-onHl rounded-full px-1.5 py-0.5"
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
