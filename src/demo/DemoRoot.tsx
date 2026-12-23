/**
 * Phase 7 QA — lazy Demo root. Store (with seed data) and
 * notification providers live in the Demo chunk so gallery routes
 * do not pay for them in the initial bundle.
 */

// Register every icon glyph the demo passes by name (plus the
// library's own set) before any panel renders — unregistered names
// render as invisible placeholders. See ./icons.
import './icons';
import { NotificationProvider } from 'filament-ui-react/components/notifications';
import { StoreProvider } from 'filament-ui-react/state/react';
import type { Navigate } from 'filament-ui-react/layout';
import { DemoApp } from './DemoApp';
import { buildSeedState } from './lib/seed';

export function DemoRoot({
  pathname,
  navigate,
}: {
  pathname: string;
  navigate: Navigate;
}) {
  return (
    <StoreProvider buildSeed={buildSeedState}>
      <NotificationProvider>
        <DemoApp pathname={pathname} navigate={navigate} />
      </NotificationProvider>
    </StoreProvider>
  );
}
