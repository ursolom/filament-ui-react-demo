/**
 * Admin panel (DEMO-PANEL-001): login, the Welcome/Shop/HR
 * dashboards, profile, and the 15 resources.
 *
 * Code splitting: this module is the shell only. Dashboards,
 * profile, login and each resource (descriptor + thin pages +
 * engine) are lazy chunks loaded per route, so the initial admin
 * load no longer carries every resource — see resources/meta.ts
 * for the import-light routing metadata and resources/index.ts
 * for the per-resource loaders. The AppShell chrome stays mounted
 * while a route chunk loads; only the content area suspends.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { AppShell, type Navigate } from 'filament-ui-react/layout';
import { LazyRoute, lazyNamed } from '../../components/lazy-route';
import { MissingRecordRedirect } from '../../components/MissingRecordRedirect';
import { NotFoundPage } from '../../components/NotFoundPage';
import { BrandFooterLinks } from '../../branding';
import { type DemoCtx } from '../../types';
import { adminPanelWithBadges, chromeData } from '../shared/shell-chrome';
import { loadResourceEntry } from './resources/index';
import { matchAdminResource } from './resources/meta';
import { ResourceRoute } from './resources/ResourceRoute';
import { fetchRecord } from '../../lib/data-api';
import { RouteFallback } from '../../components/lazy-route';

const LoginRoute = lazyNamed<{
  ctx: DemoCtx;
  panel: 'admin' | 'app';
  navigate: Navigate;
  returnTo?: string;
}>(() => import('../../auth/LoginRoute'), 'LoginRoute');

const RequestPasswordResetRoute = lazyNamed<{ panel?: 'admin' | 'app' }>(
  () => import('../../auth/PasswordResetRoutes'),
  'RequestPasswordResetRoute',
);
const ResetPasswordRoute = lazyNamed<{
  navigate: Navigate;
  panel?: 'admin' | 'app';
}>(() => import('../../auth/PasswordResetRoutes'), 'ResetPasswordRoute');

const EditProfileRoute = lazyNamed<{
  ctx: DemoCtx;
  navigate: Navigate;
  panel: 'admin' | 'app';
}>(() => import('../../auth/EditProfileRoute'), 'EditProfileRoute');

const WelcomeDashboard = lazyNamed<{ ctx: DemoCtx }>(
  () => import('./pages/Welcome'),
  'WelcomeDashboard',
);
const ShopDashboard = lazyNamed<{ ctx: DemoCtx }>(
  () => import('./pages/ShopDashboard'),
  'ShopDashboard',
);
const HrDashboard = lazyNamed<{ ctx: DemoCtx }>(
  () => import('./pages/HrDashboard'),
  'HrDashboard',
);

/**
 * Prefetch a route chunk on navigation intent (hover/focus of a
 * shell link) so the click that follows renders the page — static
 * chrome first, data skeleton inside it — instead of suspending
 * the whole content area on a chunk download. Each target is
 * fetched at most once; failures are silent because the real
 * navigation retries through LazyRoute's error boundary.
 */
const prefetchedRoutes = new Set<string>();

function prefetchAdminRoute(path: string): void {
  if (prefetchedRoutes.has(path)) return;
  prefetchedRoutes.add(path);
  const load =
    path === '/admin' || path === '/admin/'
      ? () => import('./pages/Welcome')
      : path === '/admin/shop'
        ? () => import('./pages/ShopDashboard')
        : path === '/admin/hr'
          ? () => import('./pages/HrDashboard')
          : path === '/admin/profile'
            ? () => import('../../auth/EditProfileRoute')
            : null;
  if (load) {
    load().catch(() => prefetchedRoutes.delete(path));
    return;
  }
  const match = matchAdminResource(path);
  if (match) {
    loadResourceEntry(match.meta.slug).catch(() =>
      prefetchedRoutes.delete(path),
    );
  }
}

export function AdminPanel({
  ctx,
  pathname,
  navigate,
  notice,
  serverBadges,
}: {
  ctx: DemoCtx;
  pathname: string;
  navigate: Navigate;
  notice: ReactNode;
  /** Sidebar badge counts from GET /api/counts (null = offline). */
  serverBadges?: Record<string, number> | null;
}) {
  // Warm route chunks on hover/focus intent (see prefetchAdminRoute).
  useEffect(() => {
    const onIntent = (event: Event) => {
      const anchor = (event.target as Element | null)?.closest?.('a[href]');
      const href = anchor?.getAttribute('href');
      if (href?.startsWith('/admin')) prefetchAdminRoute(href);
    };
    document.addEventListener('pointerover', onIntent);
    document.addEventListener('focusin', onIntent);
    return () => {
      document.removeEventListener('pointerover', onIntent);
      document.removeEventListener('focusin', onIntent);
    };
  }, []);

  // Hooks stay above the auth early returns: logging in flips
  // session state in place, and a hook count change crashes
  // React (#310) instead of rendering the dashboard.
  const routeMatch = matchAdminResource(pathname);
  const missingRecordId =
    routeMatch &&
    routeMatch.page !== 'list' &&
    routeMatch.page !== 'create' &&
    routeMatch.recordId &&
    !ctx.get(routeMatch.meta.collection, routeMatch.recordId)
      ? routeMatch.recordId
      : null;
  const [lookupFor, setLookupFor] = useState<string | null>(null);
  const recordLookupDone = !missingRecordId || lookupFor === missingRecordId;
  useEffect(() => {
    if (!missingRecordId || !routeMatch || !ctx.state.session.userId) return;
    let cancelled = false;
    fetchRecord(routeMatch.meta.collection, missingRecordId)
      .then((record) => {
        if (cancelled) return;
        if (record) {
          ctx.store.mergeCollection(routeMatch.meta.collection, [
            record as never,
          ]);
        }
        setLookupFor(missingRecordId);
      })
      .catch(() => {
        if (!cancelled) setLookupFor(missingRecordId);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingRecordId, pathname]);

  if (pathname === '/admin/login') {
    return (
      <LazyRoute resetKey={pathname}>
        <LoginRoute ctx={ctx} panel="admin" navigate={navigate} />
      </LazyRoute>
    );
  }
  if (pathname === '/admin/password-reset') {
    return (
      <LazyRoute resetKey={pathname}>
        <RequestPasswordResetRoute panel="admin" />
      </LazyRoute>
    );
  }
  if (pathname.startsWith('/admin/password-reset/')) {
    return (
      <LazyRoute resetKey={pathname}>
        <ResetPasswordRoute navigate={navigate} panel="admin" />
      </LazyRoute>
    );
  }
  if (!ctx.state.session.userId) {
    return (
      <LazyRoute resetKey={pathname}>
        <LoginRoute
          ctx={ctx}
          panel="admin"
          navigate={navigate}
          returnTo={pathname}
        />
      </LazyRoute>
    );
  }

  const panel = adminPanelWithBadges(ctx, serverBadges);
  let content: ReactNode;
  if (pathname === '/admin' || pathname === '/admin/') {
    content = <WelcomeDashboard ctx={ctx} />;
  } else if (pathname === '/admin/shop') {
    content = <ShopDashboard ctx={ctx} />;
  } else if (pathname === '/admin/hr') {
    content = <HrDashboard ctx={ctx} />;
  } else if (pathname === '/admin/profile') {
    content = <EditProfileRoute ctx={ctx} navigate={navigate} panel="admin" />;
  } else {
    const match = matchAdminResource(pathname);
    if (!match) {
      content = (
        <NotFoundPage
          navigate={navigate}
          backHref="/admin"
          backLabel="Back to Welcome"
        />
      );
    } else if (match.page === 'list' || match.page === 'create') {
      content = (
        <ResourceRoute slug={match.meta.slug} page={match.page} ctx={ctx} />
      );
    } else {
      const record = match.recordId
        ? ctx.get(match.meta.collection, match.recordId)
        : null;
      content = !record && !recordLookupDone ? (
        // The record may exist on the server but not in the local
        // store yet (deep link, other tenant): wait for the lookup
        // instead of redirecting with "Record not found".
        <RouteFallback />
      ) : !record ? (
        <MissingRecordRedirect
          ctx={ctx}
          navigate={navigate}
          listPath={`/admin/${match.meta.slug}`}
          label={match.meta.modelLabel}
        />
      ) : (
        <ResourceRoute
          slug={match.meta.slug}
          page={match.page}
          ctx={ctx}
          record={record}
        />
      );
    }
  }

  return (
    <AppShell
      key="admin"
      panel={panel}
      pathname={pathname}
      onNavigate={navigate}
      chrome={chromeData(ctx, panel, navigate)}
      slots={{ sidebarEnd: <BrandFooterLinks /> }}
    >
      {notice}
      <LazyRoute resetKey={pathname}>{content}</LazyRoute>
    </AppShell>
  );
}
