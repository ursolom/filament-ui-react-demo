import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '../src/index.css';
export const metadata: Metadata = { title: 'Filament Demo', description: 'Filament Demo recreated with the filament-ui-react package' };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><body>{children}</body></html>;
}
