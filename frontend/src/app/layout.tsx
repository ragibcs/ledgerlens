import type { Metadata, Viewport } from 'next';
import { RouteProgressBar } from '@/components/RouteProgressBar';
import { ThemeProvider, THEME_INIT_SCRIPT } from '@/components/ThemeProvider';
import { ToastProvider } from '@/components/ToastProvider';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Ledgerlens — AI Document Intelligence', template: '%s · Ledgerlens' },
  description:
    'Modern AI document intelligence for invoices: multi-LLM extraction, exact Decimal validation, Source Pins, and hybrid search.',
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23071633'/%3E%3Cstop offset='55%25' stop-color='%231D63DC'/%3E%3Cstop offset='100%25' stop-color='%23FFD166'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='32' height='32' rx='9' fill='url(%23g)'/%3E%3Cpath d='M8 10h11M8 16h8M8 22h6' stroke='%23FFFFFF' stroke-width='2.4' stroke-linecap='round'/%3E%3Ccircle cx='22' cy='20' r='4.5' fill='none' stroke='%23FFD166' stroke-width='2.4'/%3E%3C/svg%3E",
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F2F5FB' },
    { media: '(prefers-color-scheme: dark)', color: '#071633' },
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
          <ToastProvider>
            <RouteProgressBar />
            {children}
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
