'use client';

import React, { useEffect, useRef, useState } from 'react';

/**
 * ReactBits / MagicUI-inspired Glass-Neomorph card with cursor-tracking radial spotlight.
 * Updates CSS custom properties directly on the DOM node so mouse movement triggers zero React re-renders.
 */
export function SpotlightCard({
  children,
  className = '',
  interactive = false,
  beam = false,
  as: Tag = 'div',
}: {
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
  beam?: boolean;
  as?: 'div' | 'section' | 'article';
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };

  const base = interactive ? 'll-card-interactive ll-spotlight' : 'll-card ll-spotlight';

  if (beam) {
    return (
      <div className="ll-beam-ring rounded-[19px] p-[1.5px] shadow-card">
        <Tag
          ref={ref as never}
          onMouseMove={handleMouseMove}
          className={`relative z-[1] ${base} border-0 shadow-none ${className}`}
        >
          {children}
        </Tag>
      </div>
    );
  }

  return (
    <Tag ref={ref as never} onMouseMove={handleMouseMove} className={`${base} ${className}`}>
      {children}
    </Tag>
  );
}

/**
 * MagicUI-inspired smooth count-up numeric ticker that respects prefers-reduced-motion.
 */
export function NumberTicker({
  value,
  suffix = '',
  decimals = 0,
  className = '',
}: {
  value: number;
  suffix?: string;
  decimals?: number;
  className?: string;
}) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const from = prevRef.current;
    const to = value;
    prevRef.current = to;
    if (from === to) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const duration = prefersReduced ? 0 : 520;
    const start = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(from + (to - from) * eased);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setDisplay(to);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value]);

  const formatted = decimals > 0 ? display.toFixed(decimals) : Math.round(display).toString();
  return (
    <span className={`ll-num ${className}`}>
      {formatted}
      {suffix}
    </span>
  );
}

/**
 * Crisp Blueprint status/kicker pill badge with optional live pulse dot.
 */
export function BlueprintPill({
  children,
  pulse = false,
  tone = 'accent',
  className = '',
}: {
  children: React.ReactNode;
  pulse?: boolean;
  tone?: 'accent' | 'ok' | 'wn' | 'neutral';
  className?: string;
}) {
  const toneClass =
    tone === 'ok'
      ? 'bg-ok-bg text-ok border-ok/30'
      : tone === 'wn'
        ? 'bg-wn-bg text-wn-strong border-wn-edge/60'
        : tone === 'neutral'
          ? 'bg-chip/80 text-ink2 border-line'
          : 'bg-accent-soft text-accent-text border-accent/25';

  return (
    <span
      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full border text-[11px] font-semibold tracking-wide backdrop-blur-sm ${toneClass} ${className}`}
    >
      {pulse && (
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-55" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-current" />
        </span>
      )}
      {children}
    </span>
  );
}
