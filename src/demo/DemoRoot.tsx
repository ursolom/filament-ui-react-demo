/**
 * Demo root: store + notification providers around the panels.
 *
 * First paint is server-rendered (sidebar + layout immediate,
 * content streaming), so the store must render the same seed
 * state on the server and on the client's first render. The
 * storage adapter therefore stays inert until mount: reads miss
 * (seed state, exactly what the server rendered) and writes are
 * dropped (never overwrite the stored envelope with the seed).
 * Right after mount it goes live and reloads the real envelope —
 * badges, session and records swap in inside the already-painted
 * shell. Async route/session loads resolve after this, so their
 * merges land on top of the reloaded state.
 */

// Register every icon glyph the demo passes by name (plus the
// library's own set) before any panel renders — unregistered names
// render as invisible placeholders. See ./icons.
import './icons';
import { useEffect, useState } from 'react';
import { NotificationProvider } from 'filament-ui-react/components/notifications';
import type { Navigate } from 'filament-ui-react/layout';
import { createStore, type StorageAdapter } from 'filament-ui-react/state';
import { StoreProvider } from 'filament-ui-react/state/react';
import { DemoApp } from './DemoApp';
import { buildSeedState } from './lib/seed';

interface DeferredStorage extends StorageAdapter {
  /** Go live against window.localStorage (post-hydration). */
  enable(): void;
}

function createDeferredStorage(): DeferredStorage {
  let enabled = false;
  return {
    enable() {
      enabled = true;
    },
    getItem(key) {
      if (!enabled) return null;
      return window.localStorage.getItem(key);
    },
    setItem(key, value) {
      if (!enabled) return;
      window.localStorage.setItem(key, value);
    },
    removeItem(key) {
      if (!enabled) return;
      window.localStorage.removeItem(key);
    },
  };
}

export function DemoRoot({
  pathname,
  navigate,
}: {
  pathname: string;
  navigate: Navigate;
}) {
  const [{ store, storage }] = useState(() => {
    const storage = createDeferredStorage();
    return {
      storage,
      store: createStore({ adapter: storage, buildSeed: buildSeedState }),
    };
  });
  useEffect(() => {
    storage.enable();
    store.reloadFromStorage();
  }, [store, storage]);
  return (
    <StoreProvider store={store}>
      <NotificationProvider>
        <DemoApp pathname={pathname} navigate={navigate} />
      </NotificationProvider>
    </StoreProvider>
  );
}
