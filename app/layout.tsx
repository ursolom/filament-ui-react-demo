import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '../src/index.css';
import { themeInitScript } from 'filament-ui-react/tokens';

// Seed 'system' when no explicit choice exists so the installed
// package's switcher (0.1.0, light default) reads system on mount
// instead of flipping OS-dark back to light. Explicit choices
// overwrite it; remove once demo is on filament-ui-react >=0.1.1.
const THEME_INIT_SCRIPT =
  "try{if(!localStorage.getItem('filament:theme:mode'))localStorage.setItem('filament:theme:mode','system')}catch(_){}" +
  themeInitScript('system');

export const metadata: Metadata = {
  title: 'filament-ui-react Demo',
  description:
    'Live demo of filament-ui-react 0.1.0 — the Filament UI system recreated in React + TypeScript',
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
