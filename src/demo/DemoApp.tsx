/**
 * Phase 6 — Demo application mount.
 *
 * Routes (admin panel prefixed /admin per Phase 4 routing decision;
 * original slugs preserved exactly — DEMO-NAV-001):
 * - /admin/login, /admin (Welcome), /admin/shop, /admin/hr dashboards
 * - /admin/{slug}[/create|/{id}|/{id}/edit|/{id}/comments] resources
 * - /admin/profile (edit profile)
 * - /app/login|register|password-reset[/{token}]|email-verification
 * - /app/new (RegisterTeam), /app/{tenant}/settings (empty per spec)
 *
 * Chrome data is live from the store: nav badges (DEMO-NAV-001
 * predicates), global search over the 5 searchable resources
 * (DEMO_RESOURCE_INDEX §3), database notifications, session user,
 * tenants. Seed/reset is exposed in the user menu.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Navigate } from 'filament-ui-react/layout';
import { usePersistenceStatus, useStore } from 'filament-ui-react/state/react';
import { flushMutations } from 'filament-ui-react/state';
import { ensureDemoUser, type AuthUser } from './auth/auth-session';
import { useDemoCtx } from './hooks/useDemoCtx';
import { fetchCounts } from './lib/data-api';
import { loadRouteData } from './lib/route-data';
import { AdminPanel } from './panels/admin/AdminPanel';
import { AppPanel } from './panels/app/AppPanel';
import { applyThemeVariant } from 'filament-ui-react/tokens';
import { type DemoCtx } from './types';

// Panels mount directly (not lazy chunks): the shell — sidebar,
// header, footer — is part of the server-rendered first paint.
// Code splitting lives one level down, where each panel lazy-loads
// its routes (dashboards, resources, auth pages) behind
// content-region skeletons inside the mounted shell.

/** Go API origin; empty = same origin (mirrors src/state/apiSync.ts). */
const API_BASE =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_BASE) || '';

export function DemoApp({
  pathname,
  navigate,
}: {
  pathname: string;
  navigate: Navigate;
}) {
  const ctx = useDemoCtx(navigate);
  // Panel theme variant follows the route on every page, not
  // only auth screens: crossing /admin -> /app used to keep the
  // demo variant (and vice versa) until a login page remounted.
  useEffect(() => {
    applyThemeVariant(
      pathname === '/app' || pathname.startsWith('/app/')
        ? 'production'
        : 'demo',
    );
  }, [pathname]);
  const persistence = usePersistenceStatus();
  const store = useStore();

  // Real-auth reconciliation: the demo_session cookie (verified by
  // the Go API) is the source of truth, the store session is its
  // local mirror. On mount, adopt the server user or drop a stale
  // local session; a network failure keeps the local state so an
  // offline/static deploy is not locked out by this check alone.
  useEffect(() => {
    // No one-shot ref guard: under StrictMode the first effect run
    // is cleaned up (cancelled) and re-run, so a guard set on the
    // first run would discard the only session check. The
    // reconciliation below is idempotent, so re-running is safe.
    let cancelled = false;
    fetch(`${API_BASE}/api/auth/session`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { user: AuthUser | null } | null) => {
        if (cancelled || !data) return;
        if (data.user) {
          const user = ensureDemoUser(ctx, data.user);
          const session = store.getState().session;
          const panel = pathname.startsWith('/app') ? 'app' : 'admin';
          // Adopt the server user AND its organization: a stale
          // local tenantId (seed team_1) must not scope a Globex
          // or registered session to the demo tenant. In the app
          // panel tenantId is the viewed team, so only replace
          // it when it names a different seeded organization.
          const tenantId =
            panel === 'admin'
              ? (data.user.organizationId ?? session.tenantId)
              : session.tenantId === 'team_1' ||
                  session.tenantId === 'team_2'
                ? data.user.organizationId === session.tenantId
                  ? session.tenantId
                  : ((user.teamIds as string[] | undefined)?.[0] ?? null)
                : session.tenantId;
          if (session.userId !== user.id || session.tenantId !== tenantId) {
            store.setSession({ userId: user.id, panel, tenantId });
          }
        } else if (store.getState().session.userId) {
          store.logout();
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Mount-only: ctx/pathname are the values at first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  // Every logout surface (user menu, account widget, email
  // verification) clears the store session; mirror that to the
  // server so the demo_session cookie is cleared too.
  const sessionUserId = ctx.state.session.userId;
  const prevSessionUserId = useRef(sessionUserId);
  useEffect(() => {
    const prev = prevSessionUserId.current;
    prevSessionUserId.current = sessionUserId;
    if (prev && !sessionUserId) {
      fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      }).catch(() => undefined);
    }
  }, [sessionUserId]);

  // Route-scoped data loading: dashboards stats only, list pages
  // fetch their own single page (DataTable dataSource), record pages the
  // single record, chrome counts + notifications. No route fetches
  // a whole collection. Failures are silent — local seed /
  // localStorage data stays on screen.
  useEffect(() => {
    // Defer one tick: DemoRoot's post-hydration reloadFromStorage
    // (parent effect, runs after this child effect) must land
    // before getApiClient snapshots its diff baseline, otherwise
    // the reloaded seed diffs against the SSR seed and every
    // record PATCHes on load (team_2 cross-tenant 404/409).
    const timer = setTimeout(() => {
      loadRouteData(pathname, store).catch(() => undefined);
    }, 0);
    return () => clearTimeout(timer);
  }, [pathname, store]);

  // Sidebar badges from the counts endpoint (local predicates are
  // the offline fallback). Refetch on navigation AND after local
  // mutations (debounced, after the mutation sync flushes) —
  // badges used to stay stale until the next navigation.
  const [serverBadges, setServerBadges] = useState<Record<
    string,
    number
  > | null>(null);
  const stateForBadges = ctx.state;
  useEffect(() => {
    if (pathname.endsWith('/login')) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      flushMutations()
        .catch(() => undefined)
        .then(() => fetchCounts())
        .then((counts) => {
          if (!cancelled && counts) setServerBadges(counts.badges);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pathname, stateForBadges]);

  useEffect(() => {
    const onPageHide = () => store.flush();
    const onStorage = () => {
      store.reloadFromStorage();
      void import('filament-ui-react/state').then((m) =>
        (m as { resetApiBaseline?: () => void }).resetApiBaseline?.(),
      );
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('storage', onStorage);
    };
  }, [store]);

  const notice = persistence.notice ? (
    <div className="fi-demo-notice" role="status">
      {persistence.notice}
    </div>
  ) : null;

  if (pathname === '/app' || pathname.startsWith('/app/')) {
    return (
      <AppPanel ctx={ctx} pathname={pathname} navigate={navigate} notice={notice} />
    );
  }
  return (
    <AdminPanel
      ctx={ctx}
      pathname={pathname}
      navigate={navigate}
      notice={notice}
      serverBadges={serverBadges}
    />
  );
}
