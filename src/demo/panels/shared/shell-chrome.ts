/**
 * Shell chrome data (nav badges, global search, notifications,
 * tenants, user menu) computed live from the store.
 */

import { type GlobalSearchGroupDef } from 'filament-ui-react/components/navigation';
import { type DatabaseNotificationRecord } from 'filament-ui-react/components/notifications';
import {
  type Navigate,
  adminNavigation,
  adminPanelLayout,
} from 'filament-ui-react/layout';
import {
  type PanelLayoutConfig,
  type ShellChromeData,
} from 'filament-ui-react/layout';
import { notificationsForUser } from 'filament-ui-react/state';
import {
  navBadges,
  sessionUser,
} from 'filament-ui-react/state';
import { BRAND_NAME } from '../../branding';
import { type DemoCtx } from '../../types';
import { API_BASE, fetchSearch } from '../../lib/data-api';
import {
  isTeamVisible,
  recordInTenant,
  sessionOrganizationId,
  tenantRecords,
} from '../../lib/tenant-scope';
import { RESOURCE_META, metaRecordTitle } from '../admin/resources/meta';

/**
 * Static global search groups from the local store, scoped to
 * the searchable resources. Kept as the fallback when the search
 * API is unreachable (see onSearch below).
 */
export function searchGroups(ctx: DemoCtx): GlobalSearchGroupDef[] {
  return RESOURCE_META.filter((def) => def.globalSearch).map((def) => ({
    label: def.label,
    results: tenantRecords(ctx, def.collection).map((record) => {
      const detail = def.globalSearch!.detail?.(record, ctx);
      return {
        id: `${def.slug}-${record.id}`,
        title: metaRecordTitle(def, record),
        href:
          def.globalSearch!.target === 'view'
            ? `/admin/${def.slug}/${record.id}`
            : `/admin/${def.slug}/${record.id}/edit`,
        details: detail ? { [detail.label]: detail.value } : undefined,
        searchText: def.globalSearch!.attributes(record, ctx).join(' '),
      };
    }),
  }));
}

/** Static groups filtered to the query (API-failure fallback). */
function filteredSearchGroups(
  ctx: DemoCtx,
  query: string,
): GlobalSearchGroupDef[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return searchGroups(ctx)
    .map((group) => ({
      ...group,
      results: group.results.filter((result) => {
        const haystack = [
          result.title,
          result.searchText ?? '',
          ...Object.values(
            (result.details ?? {}) as Record<string, string>,
          ),
        ]
          .join(' ')
          .toLowerCase();
        return terms.every((term) => haystack.includes(term));
      }),
    }))
    .filter((group) => group.results.length > 0);
}

/**
 * Async global search (shell onSearch, debounced by the package):
 * GET /api/search scoped to the searchable resources' collections,
 * hits grouped by resource. API failure falls back to the static
 * local groups filtered client-side; an empty query (palette
 * just opened) returns no suggestions.
 */
export async function onSearch(
  ctx: DemoCtx,
  query: string,
  signal: AbortSignal,
): Promise<GlobalSearchGroupDef[]> {
  if (!query.trim()) return [];
  const defs = RESOURCE_META.filter((def) => def.globalSearch);
  const hits = await fetchSearch(
    query,
    defs.map((def) => def.collection),
    25,
    signal,
  );
  if (hits === null) {
    return signal.aborted ? [] : filteredSearchGroups(ctx, query);
  }
  return defs
    .map((def) => ({
      label: def.label,
      results: hits
        .filter((hit) => hit.collection === def.collection)
        .map((hit) => {
          const found = ctx.get(def.collection, hit.id);
          // Server hits are tenant-scoped; the local detail
          // lookup must be too (a same-id record merged from
          // another tenant must not leak its detail line).
          const local =
            found && recordInTenant(ctx, found, def.collection)
              ? found
              : null;
          const detail = local
            ? def.globalSearch!.detail?.(local, ctx)
            : undefined;
          return {
            id: `${def.slug}-${hit.id}`,
            title: hit.label,
            href:
              def.globalSearch!.target === 'view'
                ? `/admin/${def.slug}/${hit.id}`
                : `/admin/${def.slug}/${hit.id}/edit`,
            details: detail ? { [detail.label]: detail.value } : undefined,
          };
        }),
    }))
    .filter((group) => group.results.length > 0);
}

export function adminPanelWithBadges(
  ctx: DemoCtx,
  serverBadges?: Record<string, number> | null,
): PanelLayoutConfig {
  // Sidebar badges come from GET /api/counts (server predicates);
  // the local store computation is only the offline fallback.
  const badges = serverBadges
    ? {
        products: serverBadges.products ?? 0,
        orders: serverBadges.orders ?? 0,
        leaveRequests: serverBadges.leaveRequests ?? 0,
        expenses: serverBadges.expenses ?? 0,
        projects: serverBadges.projects ?? 0,
        tasks: serverBadges.tasks ?? 0,
      }
    : navBadges(ctx.state);
  const badgeById: Record<string, number> = {
    products: badges.products,
    orders: badges.orders,
    'leave-requests': badges.leaveRequests,
    expenses: badges.expenses,
    projects: badges.projects,
    tasks: badges.tasks,
  };
  return {
    ...adminPanelLayout,
    // Our branding, not the package's "Filament Demo" default
    // (sr-only brand text; the visible mark is in demo.css).
    brandName: BRAND_NAME,
    // Demo panel config opt-in only (Filament AdminPanelProvider:
    // globalSearchKeyBindings(['command+k', 'ctrl+k']) +
    // globalSearchFieldKeyBindingSuffix()). Production default in
    // the package shell is no binding; nothing is hard-coded there.
    globalSearchKeyBindings: ['command+k', 'ctrl+k'],
    // Recapture: official sidebar search shows no ⌘K hint and the
    // input measures 256px; the suffix shrank it to 217px. The
    // key binding itself stays.
    globalSearchFieldKeyBindingSuffix: false,
    navigation: adminNavigation.map((group) => ({
      ...group,
      items: group.items.map((item) =>
        item.id && item.id in badgeById
          ? { ...item, badge: badgeById[item.id] }
          : item,
      ),
    })),
  };
}

export function chromeData(
  ctx: DemoCtx,
  panel: PanelLayoutConfig,
  navigate: Navigate,
): ShellChromeData {
  const user = sessionUser(ctx.state);
  // Tenant switcher lists only teams the user belongs to — the
  // local store holds every seeded team, and listing them all
  // offered the demo user a Globex switch (and vice versa).
  // Membership is user.teamIds; the session tenant and the
  // user's own organization team are the fallbacks for accounts
  // whose local record predates teamIds.
  const orgId = sessionOrganizationId(ctx);
  const memberTeamIds = new Set<string>(
    Array.isArray(user?.teamIds) ? (user.teamIds as string[]) : [],
  );
  if (memberTeamIds.size === 0 && ctx.state.session.tenantId) {
    memberTeamIds.add(ctx.state.session.tenantId);
  }
  if (orgId) memberTeamIds.add(orgId);
  const teams = ctx
    .all('teams')
    .filter((team) => isTeamVisible(ctx, team, memberTeamIds));
  const currentTenantId =
    teams.find((team) => team.id === ctx.state.session.tenantId)?.id ??
    teams[0]?.id;
  const dbNotifications: DatabaseNotificationRecord[] = user
    ? notificationsForUser(ctx.state, user.id).map((n) => ({
        id: n.id,
        data: {
          title: n.title,
          body: n.body ?? undefined,
          status: (n.status as DatabaseNotificationRecord['data']['status']) ?? undefined,
          icon: (n as { icon?: DatabaseNotificationRecord['data']['icon'] }).icon,
          actions: Array.isArray(n.actions)
            ? (n.actions as { id: string; label: string; href?: string }[])
            : undefined,
        },
        readAt: n.readAt,
        createdAt: n.createdAt,
      }))
    : [];
  return {
    user: { name: !user?.name || user.name === 'Admin' ? 'Demo User' : user.name, email: user?.email }, // legacy localStorage 'Admin' seed migration
    // Official-ish menu: Profile, theme switcher (shell), sign out.
    // Gallery/factory-reset removed; one reset kept for demo data.
    userMenuItems: [
      {
        id: 'profile',
        label: 'Profile',
        icon: 'o-user-circle',
        onClick: () =>
          navigate(panel.id === 'admin' ? '/admin/profile' : '/app/profile'),
      },
      {
        id: 'reset-demo',
        label: 'Reset demo data',
        icon: 'o-arrow-path',
        onClick: () => {
          // Server first: resetting only the local store let the
          // next counts/list fetch resurrect the pre-reset data.
          fetch(`${API_BASE}/api/state/reset`, {
            method: 'POST',
            credentials: 'include',
          })
            .catch(() => undefined)
            .then(() => {
              ctx.store.resetDemoData();
              ctx.toast({ title: 'Demo data reset', status: 'success' });
            });
        },
      },
    ],
    currentTenant:
      panel.tenancy && currentTenantId
        ? {
            id: currentTenantId,
            name: ctx.rel('teams', currentTenantId) || 'Team',
            href: `/app/${currentTenantId}/settings`,
          }
        : undefined,
    tenants: panel.tenancy
      ? teams.map((team) => ({
          id: team.id,
          name: String(team.name),
          href: `/app/${team.id}/settings`,
        }))
      : undefined,
    searchGroups: panel.globalSearch ? searchGroups(ctx) : undefined,
    onSearch: panel.globalSearch
      ? (query, signal) => onSearch(ctx, query, signal)
      : undefined,
    notifications: dbNotifications,
    notificationHandlers: {
      // Local store first (instant UI), then the same mutation
      // on the server — otherwise the next loadNotifications
      // resurrects read/deleted items from the app_state
      // document. Failures are silent: offline, the local copy
      // is the fallback and the server copy wins on reconnect.
      markAsRead: (id) => {
        ctx.store.markNotificationRead(id);
        void fetch(
          `${API_BASE}/api/notifications/${encodeURIComponent(id)}/read`,
          { method: 'POST', credentials: 'include' },
        ).catch(() => undefined);
      },
      markAllAsRead: () => {
        if (user) ctx.store.markAllNotificationsRead(user.id);
        void fetch(`${API_BASE}/api/notifications/read-all`, {
          method: 'POST',
          credentials: 'include',
        }).catch(() => undefined);
      },
      remove: (id) => {
        ctx.store.deleteNotification(id);
        void fetch(
          `${API_BASE}/api/notifications/${encodeURIComponent(id)}`,
          { method: 'DELETE', credentials: 'include' },
        ).catch(() => undefined);
      },
      clearAll: () => {
        for (const n of dbNotifications) ctx.store.deleteNotification(n.id);
        void fetch(`${API_BASE}/api/notifications`, {
          method: 'DELETE',
          credentials: 'include',
        }).catch(() => undefined);
      },
    },
    onLogout: () => {
      ctx.store.logout();
      navigate(panel.id === 'admin' ? '/admin/login' : '/app/login');
    },
  };
}
