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
import {
  type DemoCtx,
  recordTitle,
  resourceBasePath,
} from '../../types';
import { ALL_RESOURCES } from '../admin/resources';

export function searchGroups(ctx: DemoCtx): GlobalSearchGroupDef[] {
  return ALL_RESOURCES.filter((def) => def.globalSearch).map((def) => ({
    label: def.label,
    results: ctx.all(def.collection).map((record) => {
      const detail = def.globalSearch!.detail?.(record, ctx);
      return {
        id: `${def.slug}-${record.id}`,
        title: recordTitle(def, record),
        href:
          def.globalSearch!.target === 'view'
            ? `${resourceBasePath(def)}/${record.id}`
            : `${resourceBasePath(def)}/${record.id}/edit`,
        details: detail ? { [detail.label]: detail.value } : undefined,
        searchText: def.globalSearch!.attributes(record, ctx).join(' '),
      };
    }),
  }));
}

export function adminPanelWithBadges(ctx: DemoCtx): PanelLayoutConfig {
  const badges = navBadges(ctx.state);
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
  const teams = ctx.all('teams');
  const currentTenantId = ctx.state.session.tenantId ?? teams[0]?.id;
  const dbNotifications: DatabaseNotificationRecord[] = user
    ? notificationsForUser(ctx.state, user.id).map((n) => ({
        id: n.id,
        data: {
          title: n.title,
          body: n.body ?? undefined,
          status: (n.status as DatabaseNotificationRecord['data']['status']) ?? undefined,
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
          ctx.store.resetDemoData();
          ctx.toast({ title: 'Demo data reset', status: 'success' });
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
    notifications: dbNotifications,
    notificationHandlers: {
      markAsRead: (id) => ctx.store.markNotificationRead(id),
      markAllAsRead: () => {
        if (user) ctx.store.markAllNotificationsRead(user.id);
      },
      remove: (id) => ctx.store.deleteNotification(id),
      clearAll: () => {
        for (const n of dbNotifications) ctx.store.deleteNotification(n.id);
      },
    },
    onLogout: () => {
      ctx.store.logout();
      navigate(panel.id === 'admin' ? '/admin/login' : '/app/login');
    },
  };
}
