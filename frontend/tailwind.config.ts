import type { Config } from 'tailwindcss';

/** Every colour is a CSS variable holding "R G B" channels so Tailwind opacity modifiers keep working
 *  and the entire UI flips cleanly between Blueprint Light and Deep Navy Dark modes via globals.css. */
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: v('paper'),
        paperDeep: v('paper-deep'),
        card: v('card'),
        field: v('field'),
        line: v('line'),
        lineStrong: v('line-strong'),
        ink: v('ink'),
        ink2: v('ink2'),
        mute: v('mute'),
        accent: {
          DEFAULT: v('accent'),
          hover: v('accent-hover'),
          soft: v('accent-soft'),
          text: v('accent-text'),
          on: v('on-accent'),
        },
        gold: v('gold'),
        sky: v('sky'),
        ledger: v('side'),
        ledgerActive: v('side-active'),
        sideInk: v('side-ink'),
        sideFg: v('side-fg'),
        sideActiveFg: v('side-active-fg'),
        highlighter: v('hl'),
        onHl: v('on-hl'),
        ok: { DEFAULT: v('ok'), bg: v('okb') },
        wn: { DEFAULT: v('wn'), bg: v('wnb'), strong: v('wn-strong'), mid: v('wn-mid'), edge: v('wn-edge') },
        er: { DEFAULT: v('er'), bg: v('erb'), strong: v('er-strong'), on: v('on-er') },
        info: { DEFAULT: v('in'), bg: v('inb') },
        chip: v('chip'),
        hover: v('hover'),
        scrim: v('scrim'),
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        card: '18px',
        btn: '12px',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        'card-hover': 'var(--shadow-card-hover)',
        glow: 'var(--shadow-glow)',
        inset: 'var(--shadow-inset)',
      },
    },
  },
  plugins: [],
};

export default config;
