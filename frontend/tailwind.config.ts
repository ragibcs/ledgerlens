import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F5F0E6',
        card: '#FFFCF6',
        line: '#E3DAC8',
        ink: '#17201C',
        ink2: '#4A544E',
        mute: '#5E655D',
        ledger: '#16201B',
        ledgerActive: '#26332C',
        highlighter: '#F6C945',
        ok: { DEFAULT: '#1F6B52', bg: '#DCEBDD' },
        wn: { DEFAULT: '#8F4F05', bg: '#FBE7BD' },
        er: { DEFAULT: '#A8321F', bg: '#F7D9D0' },
        info: { DEFAULT: '#2B559A', bg: '#DCE6F5' },
        chip: '#EDE5D3',
      },
      fontFamily: {
        display: ['Fraunces', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        card: '18px',
        btn: '12px',
      },
    },
  },
  plugins: [],
};

export default config;
