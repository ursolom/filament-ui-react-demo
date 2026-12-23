/**
 * Route-scoped data loading.
 *
 * No route fetches a whole collection. Per screen:
 * - dashboards (/admin, /admin/shop, /admin/hr, /app): stats +
 *   notifications only (widgets/counts, no records);
 * - resource list: notifications only here — the list page itself
 *   fetches exactly one server page at the UI page size
 *   (DataTable dataSource, include labels in the DTOs);
 * - resource create: notifications only — relation selects search
 *   the options endpoint on demand (FieldRenderer);
 * - record pages (view/edit/related): the single record with
 *   include labels, merged into the store; relation managers
 *   fetch their scoped first page lazily when opened;
 * - everything else authenticated: notifications for the chrome
 *   (sidebar badges come from /api/counts in DemoApp);
 * - auth screens: nothing.
 *
 * Failures resolve silently; the local seed/localStorage data
 * stays on screen (offline/static fallback).
 */

import {
  getApiClient,
  type ApiClient,
  type CollectionName,
  type Store,
} from 'filament-ui-react/state';
import { matchAdminResource } from '../panels/admin/resources/meta';
import { fetchRecord, fetchStats } from './data-api';

const DASHBOARDS = new Set(['/admin', '/admin/', '/admin/shop', '/admin/hr']);
const AUTH_ROUTES = [
  '/admin/login',
  '/app/login',
  '/app/register',
  '/app/password-reset',
  '/app/email-verification',
];

export type RouteDataKind =
  | 'dashboard'
  | 'resource-list'
  | 'resource-record'
  | 'chrome'
  | 'none';

export interface RouteDataPlan {
  kind: RouteDataKind;
  collection?: CollectionName;
  recordId?: string;
  page?: 'list' | 'create' | 'edit' | 'view' | 'related';
  /** Dashboards only: GET /api/stats. */
  loadStats: boolean;
  loadNotifications: boolean;
  /** Record pages only: GET the single record (include labels). */
  loadRecord: boolean;
}

/** What a pathname needs from the API. Pure; exported for tests. */
export function routeDataPlan(pathname: string): RouteDataPlan {
  const base: RouteDataPlan = {
    kind: 'none',
    loadStats: false,
    loadNotifications: false,
    loadRecord: false,
  };
  if (AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))) {
    return base;
  }
  if (DASHBOARDS.has(pathname) || pathname === '/app' || pathname === '/app/') {
    return { ...base, kind: 'dashboard', loadStats: true, loadNotifications: true };
  }
  const match = matchAdminResource(pathname);
  if (match) {
    const { meta: def } = match;
    if (match.page === 'list' || match.page === 'create') {
      // The list page fetches its own single page; create fetches
      // select options on demand. Nothing to preload here.
      return {
        ...base,
        kind: 'resource-list',
        collection: def.collection,
        page: match.page,
        loadNotifications: true,
      };
    }
    return {
      ...base,
      kind: 'resource-record',
      collection: def.collection,
      recordId: match.recordId,
      page: match.page,
      loadNotifications: true,
      loadRecord: true,
    };
  }
  return { ...base, kind: 'chrome', loadNotifications: true };
}

/** Fetch exactly what `pathname` needs and merge it into the store. */
export async function loadRouteData(
  pathname: string,
  store: Store,
  client: ApiClient = getApiClient(store),
): Promise<void> {
  const plan = routeDataPlan(pathname);
  const loads: Promise<unknown>[] = [];
  if (plan.loadStats) loads.push(fetchStats());
  if (plan.loadNotifications) loads.push(client.loadNotifications());
  if (plan.loadRecord && plan.collection && plan.recordId) {
    const { collection, recordId } = plan;
    loads.push(
      fetchRecord(collection, recordId).then((record) => {
        if (!record) return;
        // Full record (no fields projection) with label fields
        // merged over the local copy; labels are display-only
        // extras the store tolerates as unknown fields.
        const local = store.getState().entities[collection][recordId];
        store.mergeCollection(collection, [
          { ...(local as object), ...record } as never,
        ]);
      }),
    );
  }
  await Promise.all(loads);
}
