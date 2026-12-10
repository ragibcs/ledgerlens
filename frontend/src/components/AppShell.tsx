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
import { clearAuth, getStoredUser, getToken, UserProfile } from '@/lib/api';

const NAV_ITEMS = [
  { href: '/', label: 'Overview', icon: LayoutGrid },
  { href: '/upload', label: 'Upload', icon: Upload },
  { href: '/documents', label: 'Documents', icon: FileText },
  { href: '/search', label: 'Search', icon: Search },
  { href: '/jobs', label: 'Jobs', icon: History },
];

export function AppShell({
  children,
  reviewCount,
  queueHealthy = true,
  workerCount = 4,
}: {
  children: React.ReactNode;
  reviewCount?: number;
  queueHealthy?: boolean;
  workerCount?: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    const tok = getToken();
    if (!tok) {
      router.replace('/login');
      return;
    }
    setUser(getStoredUser());
  }, [router]);

  const handleLogout = () => {
    clearAuth();
    router.replace('/login');
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-paper text-ink">
      {/* Desktop 232px Ledger Sidebar */}
      <aside className="hidden md:flex md:w-[232px] md:flex-none bg-ledger text-card flex-col p-4 sticky top-0 h-screen">
        <Link href="/" className="flex items-center gap-2.5 px-1.5 pb-7 pt-1">
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="9" fill="#F6C945" />
            <path d="M8 10h11M8 16h8M8 22h6" stroke="#16201B" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="22" cy="20" r="4.5" fill="none" stroke="#16201B" strokeWidth="2.4" />
          </svg>
          <span className="font-display font-semibold text-[22px] tracking-tight text-card">
            Ledgerlight
          </span>
        </Link>

        <nav className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-3 h-11 px-3.5 rounded-btn text-sm font-medium transition-colors ${
                  active ? 'bg-ledgerActive text-card' : 'text-[#CFC8B5] hover:bg-ledgerActive/60 hover:text-card'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span>{label}</span>
                {href === '/documents' && typeof reviewCount === 'number' && reviewCount > 0 && (
                  <span className="ml-auto font-mono text-xs font-medium bg-highlighter text-ledger rounded-full px-2 py-0.5">
                    {reviewCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-3.5">
          <div className="bg-[#1E2B25] rounded-[14px] p-3.5 text-[#CFC8B5] text-[13px] leading-snug">
            <div className="flex items-center gap-2 text-card font-medium">
              <span className={`w-2 h-2 rounded-full ${queueHealthy ? 'bg-[#6FCB9F]' : 'bg-er'}`} />
              {queueHealthy ? 'Queue healthy' : 'Queue degraded'}
            </div>
            <div className="mt-1.5">{workerCount} workers online · 0 stalled</div>
          </div>

          <div className="flex items-center justify-between px-2 py-1 text-xs text-[#CFC8B5]">
            <div className="truncate">
              <div className="text-card font-medium truncate">{user?.fullName || 'Reviewer'}</div>
              <div className="truncate opacity-75">{user?.email || ''}</div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="p-2 rounded-lg hover:bg-ledgerActive text-[#CFC8B5] hover:text-card"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-20 md:pb-8">{children}</main>

      {/* Mobile 390px Bottom Navigation Bar (44px touch targets) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-ledger text-card border-t border-ledgerActive flex justify-around px-2 py-1.5 z-40">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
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
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
