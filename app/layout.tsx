import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '../src/index.css';
import { THEME_INIT_SCRIPT } from 'filament-ui-react/tokens';

export const metadata: Metadata = {
  title: 'filament-ui-react Demo',
  description:
    'Live demo of filament-ui-react 0.1.10 — the Filament UI system recreated in React + TypeScript',
  icons: { icon: '/logo.svg', apple: '/logo.svg' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Pre-paint theme: stored explicit choice, else system applied before first paint — no flash, and
            opening the user menu never flips dark. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Albert Sans (official Filament demo font), self-hosted
            variable woff2; preloaded so first paint already uses
            it instead of flashing the fallback stack. */}
        <link
          rel="preload"
          href="/fonts/albert-sans-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/albert-sans-latin-italic.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
