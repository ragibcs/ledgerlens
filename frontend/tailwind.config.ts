import type { Config } from 'tailwindcss';

/** Every colour is a CSS variable holding "R G B" channels so Tailwind opacity modifiers (bg-er/30) keep working
 *  and the whole UI flips between light and dark by changing variables only (see globals.css). */
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: v('paper'),
        card: v('card'),
        field: v('field'),
        line: v('line'),
        lineStrong: v('line-strong'),
        ink: v('ink'),
        ink2: v('ink2'),
        mute: v('mute'),
        ledger: v('side'),
        ledgerActive: v('side-active'),
        sideFg: v('side-fg'),
        highlighter: v('hl'),
        onHl: v('on-hl'),
        ok: { DEFAULT: v('ok'), bg: v('okb') },
        wn: { DEFAULT: v('wn'), bg: v('wnb'), strong: v('wn-strong'), mid: v('wn-mid'), edge: v('wn-edge') },
        er: { DEFAULT: v('er'), bg: v('erb'), strong: v('er-strong'), on: v('on-er') },
        info: { DEFAULT: v('in'), bg: v('inb') },
        chip: v('chip'),
      },
      fontFamily: {
        display: ['Fraunces', 'Georgia', '"Times New Roman"', 'serif'],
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
      },
    },
  },
  plugins: [],
};

export default config;
