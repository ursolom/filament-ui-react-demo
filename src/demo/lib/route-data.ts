/**
 * Route-scoped data loading.
 *
 * The store no longer hydrates every collection on mount (the old
 * `GET /api/state` envelope). Instead DemoApp calls
 * `loadRouteData(pathname, store)` on every navigation and only the
 * collections the screen needs are fetched, through the resource
 * client's TTL cache — revisits within the TTL do not refetch.
 *
 * Mapping (slug table derived from the resource registry, so it can
 * never drift from the routes):
 * - dashboards (/admin, /admin/shop, /admin/hr, /app tenant home):
 *   /api/stats counts + notifications only;
 * - resource list/create (/admin/{slug}[/create]): the resource
 *   collection in full (list screens filter/sort client-side) plus
 *   its lookup collections — belongsTo/manyToMany targets from the
 *   relationship registry (brand/category names, form selects);
 * - record pages (/admin/{slug}/{id}[/edit|/{related}]): the single
 *   record, its hasMany/morphMany relation collections filtered to
 *   this record (relation managers), manyToMany targets in full
 *   (attach options), and belongsTo targets — the single related
 *   record on view, the full lookup collection on edit (selects);
 * - everything else authenticated: notifications for the chrome
 *   (plus teams/users in the app panel for the tenant switcher);
 * - auth screens: nothing.
 *
 * All loads are fire-and-forget safe: failures resolve silently and
 * the local seed/localStorage data stays on screen.
 */

import {
  getApiClient,
  RELATIONSHIPS,
  type ApiClient,
  type CollectionName,
  type Store,
} from 'filament-ui-react/state';
import { matchAdminResource } from '../panels/admin/resources';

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
  /** Resource collection for resource routes. */
  collection?: CollectionName;
  recordId?: string;
  page?: 'list' | 'create' | 'edit' | 'view' | 'related';
  /** Collections fetched in full. */
  fullCollections: CollectionName[];
  /** Relation collections fetched filtered to the record. */
  filteredCollections: { collection: CollectionName; filter: Record<string, string> }[];
  loadStats: boolean;
  loadNotifications: boolean;
}

/** belongsTo/manyToMany targets of a collection (lookup data). */
function lookupCollections(collection: CollectionName): CollectionName[] {
  const targets = new Set<CollectionName>();
  for (const relation of RELATIONSHIPS[collection]) {
    if (relation.kind === 'belongsTo' || relation.kind === 'manyToMany') {
      if (relation.target !== collection) targets.add(relation.target);
    }
  }
  return [...targets];
}

/** hasMany/morphMany/morphOne relation loads scoped to one record. */
function relationLoads(
  collection: CollectionName,
  recordId: string,
): RouteDataPlan['filteredCollections'] {
  const loads: RouteDataPlan['filteredCollections'] = [];
  const seen = new Set<string>();
  for (const relation of RELATIONSHIPS[collection]) {
    let filter: Record<string, string> | null = null;
    if (relation.kind === 'hasMany' && relation.foreignKey) {
      filter = { [relation.foreignKey]: recordId };
    } else if (
      (relation.kind === 'morphMany' || relation.kind === 'morphOne') &&
      relation.morphType
    ) {
      // comments: commentableId/commentableType; orderAddresses:
      // addressableId/addressableType.
      const prefix =
        relation.target === 'comments' ? 'commentable' : 'addressable';
      filter = {
        [`${prefix}Id`]: recordId,
        [`${prefix}Type`]: relation.morphType,
      };
    }
    if (!filter) continue;
    const key = `${relation.target}:${JSON.stringify(filter)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    loads.push({ collection: relation.target, filter });
  }
  return loads;
}

/** What a pathname needs from the API. Pure; exported for tests. */
export function routeDataPlan(pathname: string): RouteDataPlan {
  const base: RouteDataPlan = {
    kind: 'none',
    fullCollections: [],
    filteredCollections: [],
    loadStats: false,
    loadNotifications: false,
  };
  if (AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))) {
    return base;
  }
  if (DASHBOARDS.has(pathname) || pathname === '/app' || pathname === '/app/') {
    return { ...base, kind: 'dashboard', loadStats: true, loadNotifications: true };
  }

  const match = matchAdminResource(pathname);
  if (match) {
    const { def } = match.entry;
    if (match.page === 'list' || match.page === 'create') {
      return {
        ...base,
        kind: 'resource-list',
        collection: def.collection,
        page: match.page,
        fullCollections: [def.collection, ...lookupCollections(def.collection)],
        loadNotifications: true,
      };
    }
    const recordId = match.recordId!;
    // Relation-manager collections not covered by the relationship
    // registry (e.g. customer -> payments through orders) load in
    // full; they are small and the manager filters client-side.
    const covered = new Set(
      relationLoads(def.collection, recordId).map((load) => load.collection),
    );
    const managerCollections = new Set<CollectionName>();
    for (const manager of def.relationManagers ?? []) {
      if (!covered.has(manager.collection)) managerCollections.add(manager.collection);
    }
    if (def.manageRelated && !covered.has(def.manageRelated.manager.collection)) {
      managerCollections.add(def.manageRelated.manager.collection);
    }
    return {
      ...base,
      kind: 'resource-record',
      collection: def.collection,
      recordId,
      page: match.page,
      // Edit forms need full lookup collections for their selects;
      // view pages resolve belongsTo records individually below.
      fullCollections: [
        ...managerCollections,
        ...(match.page === 'edit' ? lookupCollections(def.collection) : []),
        ...RELATIONSHIPS[def.collection]
          .filter((r) => r.kind === 'manyToMany' && r.target !== def.collection)
          .map((r) => r.target),
      ],
      filteredCollections: relationLoads(def.collection, recordId),
      loadNotifications: true,
    };
  }

  // Profile, tenant settings, not-found, …: chrome data only. The
  // app panel also needs teams/users for the tenant switcher.
  const inAppPanel = pathname === '/app' || pathname.startsWith('/app/');
  return {
    ...base,
    kind: 'chrome',
    fullCollections: inAppPanel ? ['teams', 'users'] : [],
    loadNotifications: true,
  };
}

/** Fetch exactly what `pathname` needs and merge it into the store. */
export async function loadRouteData(
  pathname: string,
  store: Store,
  client: ApiClient = getApiClient(store),
): Promise<void> {
  const plan = routeDataPlan(pathname);
  const loads: Promise<unknown>[] = [];
  if (plan.loadStats) loads.push(client.loadStats());
  if (plan.loadNotifications) loads.push(client.loadNotifications());
  for (const collection of new Set(plan.fullCollections)) {
    loads.push(client.loadFullCollection(collection));
  }
  for (const { collection, filter } of plan.filteredCollections) {
    loads.push(client.loadCollection(collection, { filter, perPage: 100 }));
  }

  if (plan.kind === 'resource-record' && plan.collection && plan.recordId) {
    const { collection, recordId } = plan;
    loads.push(
      client.loadRecord(collection, recordId).then(async (record) => {
        // belongsTo targets of the loaded record (view pages; edit
        // already fetched the full lookup collections).
        const local =
          record ?? store.getState().entities[collection][recordId];
        if (!local || plan.page === 'edit') return;
        const targets: Promise<unknown>[] = [];
        for (const relation of RELATIONSHIPS[collection]) {
          if (relation.kind !== 'belongsTo' || !relation.foreignKey) continue;
          const targetId = (local as unknown as Record<string, unknown>)[
            relation.foreignKey
          ];
          if (typeof targetId === 'string' && targetId) {
            targets.push(client.loadRecord(relation.target, targetId));
          }
        }
        await Promise.all(targets);
      }),
    );
  }

  await Promise.all(loads);
}
