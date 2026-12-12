'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

export type ThemePreference = 'light' | 'dark' | 'system';
const STORAGE_KEY = 'll_theme';

/** Runs before first paint (inlined in <head>) so there is never a light flash in dark mode. */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem('${STORAGE_KEY}');var d=p==='dark'||((p!=='light')&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.setAttribute('data-theme',d?'dark':'light');}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: 'light' | 'dark';
  setPreference: (p: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  preference: 'system',
  resolved: 'light',
  setPreference: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function readStored(): ThemePreference {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [resolved, setResolved] = useState<'light' | 'dark'>('light');

  const apply = useCallback((pref: ThemePreference) => {
    const dark = pref === 'dark' || (pref === 'system' && systemPrefersDark());
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    setResolved(dark ? 'dark' : 'light');
  }, []);

  useEffect(() => {
    // Deferred so React state is synced from localStorage after hydration, not synchronously in the effect body
    const init = setTimeout(() => {
      const pref = readStored();
      setPreferenceState(pref);
      apply(pref);
    }, 0);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (readStored() === 'system') apply('system');
    };
    mq.addEventListener('change', onChange);
    return () => {
      clearTimeout(init);
      mq.removeEventListener('change', onChange);
    };
  }, [apply]);

  const setPreference = useCallback(
    (p: ThemePreference) => {
      setPreferenceState(p);
      try {
        if (p === 'system') localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, p);
      } catch {
        // storage unavailable (private mode): theme still applies for this session
      }
      apply(p);
    },
    [apply],
  );

  return (
    <ThemeContext.Provider value={{ preference, resolved, setPreference }}>{children}</ThemeContext.Provider>
  );
}

const OPTIONS: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

/** Segmented Light / Dark / System control. `compact` shows icons only. */
export function ThemeToggle({ compact = false, onDark = false }: { compact?: boolean; onDark?: boolean }) {
  const { preference, setPreference } = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className={`inline-flex items-center gap-0.5 p-0.5 rounded-full ${onDark ? 'bg-field/10' : 'bg-chip'}`}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} theme`}
            title={`${label} theme`}
            onClick={() => setPreference(value)}
            className={`h-8 ${compact ? 'w-8' : 'px-2.5 gap-1.5'} rounded-full inline-flex items-center justify-center text-xs font-medium cursor-pointer transition-colors ${
              active
                ? onDark
                  ? 'bg-highlighter text-onHl'
                  : 'bg-ink text-card'
                : onDark
                  ? 'text-sideFg hover:text-white'
                  : 'text-ink2 hover:text-ink'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
            {!compact && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Single icon button that cycles Light → Dark → System (used where space is tight, e.g. the 72px rail). */
export function ThemeCycleButton({ onDark = false }: { onDark?: boolean }) {
  const { preference, setPreference } = useTheme();
  const order: ThemePreference[] = ['light', 'dark', 'system'];
  const next = order[(order.indexOf(preference) + 1) % order.length];
  const current = OPTIONS.find((o) => o.value === preference) ?? OPTIONS[2];
  const Icon = current.icon;
  return (
    <button
      type="button"
      onClick={() => setPreference(next)}
      aria-label={`Theme: ${current.label}. Switch to ${next}`}
      title={`Theme: ${current.label} (click for ${next})`}
      className={`w-10 h-10 rounded-full inline-flex items-center justify-center cursor-pointer transition-colors ${
        onDark ? 'text-sideFg hover:bg-white/10 hover:text-white' : 'text-ink2 hover:bg-chip'
      }`}
    >
      <Icon className="w-4 h-4" strokeWidth={1.9} aria-hidden="true" />
    </button>
  );
}
