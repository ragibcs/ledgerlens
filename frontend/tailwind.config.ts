import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F5F0E6',
        card: '#FFFCF6',
        line: '#E3DAC8',
        lineStrong: '#CDBF9F',
        ink: '#17201C',
        ink2: '#4A544E',
        mute: '#5A6259',
        ledger: '#16201B',
        ledgerActive: '#26332C',
        highlighter: '#F6C945',
        ok: { DEFAULT: '#1F6B52', bg: '#DCEBDD' },
        wn: { DEFAULT: '#7A4304', bg: '#FBE7BD' },
        er: { DEFAULT: '#A8321F', bg: '#F7D9D0' },
        info: { DEFAULT: '#2B559A', bg: '#DCE6F5' },
        chip: '#EDE5D3',
      },
      fontFamily: {
        display: ['Fraunces', 'Georgia', '"Times New Roman"', 'serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: {
        card: '18px',
        btn: '12px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(23, 32, 28, 0.04), 0 4px 12px rgba(23, 32, 28, 0.03)',
        'card-hover': '0 4px 16px rgba(23, 32, 28, 0.08)',
      },
    },
  },
  plugins: [],
};

export default config;
