'use client';

import { usePathname } from 'next/navigation';
import React, { useEffect, useRef, useState } from 'react';

/**
 * Smooth top-of-viewport loading progress bar that pulses during route transitions
 * and link clicks, providing instant visual feedback across the app.
 */
export function RouteProgressBar() {
  const pathname = usePathname();
  const prevPathRef = useRef(pathname);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest('a');
      if (!target) return;
      const href = target.getAttribute('href');
      if (
        !href ||
        href.startsWith('http') ||
        href.startsWith('#') ||
        target.target === '_blank' ||
        target.hasAttribute('download')
      ) {
        return;
      }
      if (href !== pathname) {
        setVisible(true);
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [pathname]);

  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      const done = setTimeout(() => setVisible(false), 260);
      return () => clearTimeout(done);
    }
    if (!visible) return;
    const safety = setTimeout(() => setVisible(false), 2500);
    return () => clearTimeout(safety);
  }, [pathname, visible]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 inset-x-0 h-[3px] z-[90] overflow-hidden bg-accent/15 pointer-events-none"
    >
      <div className="h-full w-full bg-gradient-to-r from-accent via-[#06B6D4] to-accent ll-route-bar-inner" />
    </div>
  );
}
