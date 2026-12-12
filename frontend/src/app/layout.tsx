import type { Metadata, Viewport } from 'next';
import { ThemeProvider, THEME_INIT_SCRIPT } from '@/components/ThemeProvider';
import { ToastProvider } from '@/components/ToastProvider';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Ledgerlens — AI Document Intelligence', template: '%s · Ledgerlens' },
  description:
    'A ledger, in sharp focus. Multi-LLM invoice extraction, exact Decimal validation, Source Pins, and hybrid search.',
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='9' fill='%23F5C43A'/%3E%3Cpath d='M8 10h11M8 16h8M8 22h6' stroke='%23121D19' stroke-width='2.4' stroke-linecap='round'/%3E%3Ccircle cx='22' cy='20' r='4.5' fill='none' stroke='%23121D19' stroke-width='2.4'/%3E%3C/svg%3E",
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F4EC' },
    { media: '(prefers-color-scheme: dark)', color: '#0B110F' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="font-sans bg-paper text-ink min-h-screen">
        <ThemeProvider>
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
