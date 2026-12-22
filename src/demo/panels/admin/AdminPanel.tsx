/**
 * Phase 6 — Demo dashboards.
 *
 * DEMO-DASHBOARD-001 Welcome (Account + FilamentInfo + FeaturesOverview),
 * DEMO-DASHBOARD-002 Shop (filters form + DEMO-WIDGET-001..008),
 * DEMO-DASHBOARD-003 HR (DEMO-WIDGET-009..013).
 * All widget data is computed from the Phase 5 store; Shop widgets
 * react to the page filters except FlaggedOrders (spec-verified).
 * Exact per-widget queries are TODO-VERIFY in the spec; shapes and
 * filter reactivity follow DEMO_WIDGET_INDEX / dashboards/*.md.
 */


import { type ReactNode } from 'react';
import {
  AppShell,
  type Navigate,
} from 'filament-ui-react/layout';
import { EditProfileRoute } from '../../auth/EditProfileRoute';
import { LoginRoute } from '../../auth/LoginRoute';
import { MissingRecordRedirect } from '../../components/MissingRecordRedirect';
import { NotFoundPage } from '../../components/NotFoundPage';
import {
  ResourceCreatePage,
  ResourceEditPage,
  ResourceListPage,
  ResourceManageRelatedPage,
  ResourceViewPage,
} from '../../engine';
import {
  type DemoCtx,
  resourceBasePath,
} from '../../types';
import {
  adminPanelWithBadges,
  chromeData,
} from '../shared/shell-chrome';
import { HrDashboard } from './pages/HrDashboard';
import { ShopDashboard } from './pages/ShopDashboard';
import { WelcomeDashboard } from './pages/Welcome';
import { matchAdminResource } from './resources';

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
  if (pathname === '/admin/login') {
    return <LoginRoute ctx={ctx} panel="admin" navigate={navigate} />;
  }
  if (!ctx.state.session.userId) {
    return (
      <LoginRoute ctx={ctx} panel="admin" navigate={navigate} returnTo={pathname} />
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
    content = <EditProfileRoute ctx={ctx} navigate={navigate} />;
  } else {
    const match = matchAdminResource(pathname);
    if (!match) {
      content = (
        <NotFoundPage navigate={navigate} backHref="/admin" backLabel="Back to Welcome" />
      );
    } else if (match.page === 'list' || match.page === 'create') {
      const Page = match.entry.pages[match.page];
      content = Page ? (
        <Page ctx={ctx} />
      ) : match.page === 'list' ? (
        <ResourceListPage def={match.entry.def} ctx={ctx} />
      ) : (
        <ResourceCreatePage def={match.entry.def} ctx={ctx} />
      );
    } else {
      const record = match.recordId
        ? ctx.get(match.entry.def.collection, match.recordId)
        : null;
      if (!record) {
        content = (
          <MissingRecordRedirect
            ctx={ctx}
            navigate={navigate}
            listPath={resourceBasePath(match.entry.def)}
            label={match.entry.def.modelLabel}
          />
        );
      } else {
        const Page = match.entry.pages[match.page];
        content = Page ? (
          <Page ctx={ctx} record={record} />
        ) : match.page === 'edit' ? (
          <ResourceEditPage def={match.entry.def} ctx={ctx} record={record} />
        ) : match.page === 'related' ? (
          <ResourceManageRelatedPage def={match.entry.def} ctx={ctx} record={record} />
        ) : (
          <ResourceViewPage def={match.entry.def} ctx={ctx} record={record} />
        );
      }
    }
  }

  return (
    <AppShell
      key="admin"
      panel={panel}
      pathname={pathname}
      onNavigate={navigate}
      chrome={chromeData(ctx, panel, navigate)}
    >
      {notice}
      {content}
    </AppShell>
  );
}
