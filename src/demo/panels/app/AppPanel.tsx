/**
 * App panel (DEMO-PANEL-002): auth routes, tenancy (RegisterTeam,
 * empty Settings) and profile. No resources in this panel.
 *
 * Each route is a lazy chunk (see AdminPanel for the splitting
 * rationale); the shell chrome stays mounted for the signed-in
 * routes while their chunk loads.
 */

import { useEffect, type ReactNode } from 'react';
import {
  AppShell,
  type Navigate,
  buildAppPanelLayout,
  tenantIdForPath,
} from 'filament-ui-react/layout';
import { LazyRoute, lazyNamed } from '../../components/lazy-route';
import { sessionUser } from 'filament-ui-react/state';
import { NotFoundPage } from '../../components/NotFoundPage';
import { isTeamVisible, sessionOrganizationId } from '../../lib/tenant-scope';
import { BRAND_NAME, BrandFooterLinks } from '../../branding';
import { type DemoCtx } from '../../types';
import { chromeData } from '../shared/shell-chrome';

const LoginRoute = lazyNamed<{
  ctx: DemoCtx;
  panel: 'admin' | 'app';
  navigate: Navigate;
  returnTo?: string;
}>(() => import('../../auth/LoginRoute'), 'LoginRoute');

const RegisterRoute = lazyNamed<{ ctx: DemoCtx; navigate: Navigate }>(
  () => import('../../auth/RegisterRoute'),
  'RegisterRoute',
);

const RequestPasswordResetRoute = lazyNamed<Record<string, never>>(
  () => import('../../auth/PasswordResetRoutes'),
  'RequestPasswordResetRoute',
);

const ResetPasswordRoute = lazyNamed<{ navigate: Navigate }>(
  () => import('../../auth/PasswordResetRoutes'),
  'ResetPasswordRoute',
);

const EmailVerificationRoute = lazyNamed<{
  ctx: DemoCtx;
  navigate: Navigate;
}>(() => import('../../auth/EmailVerificationRoute'), 'EmailVerificationRoute');

const EditProfileRoute = lazyNamed<{
  ctx: DemoCtx;
  navigate: Navigate;
  panel: 'admin' | 'app';
}>(() => import('../../auth/EditProfileRoute'), 'EditProfileRoute');

const RegisterTeamPage = lazyNamed<{ ctx: DemoCtx; navigate: Navigate }>(
  () => import('./pages/RegisterTeam'),
  'RegisterTeamPage',
);

const SettingsPage = lazyNamed<Record<string, never>>(
  () => import('./pages/Settings'),
  'SettingsPage',
);

export function AppPanel({
  ctx,
  pathname,
  navigate,
  notice,
}: {
  ctx: DemoCtx;
  pathname: string;
  navigate: Navigate;
  notice: ReactNode;
}) {
  // Tenancy guard: the tenant in the URL must be a team the
  // signed-in user belongs to (user.teamIds, or their own
  // organization team for the seeded accounts). Any other id —
  // another tenant's team, a made-up one — is a 404, never a
  // settings page under someone else's tenant, and the session
  // tenant follows valid navigation (tenant switcher) so the
  // chrome/profile redirects agree with the URL.
  const user = sessionUser(ctx.state);
  const orgId = sessionOrganizationId(ctx);
  const memberTeamIds = new Set<string>(
    Array.isArray(user?.teamIds) ? (user.teamIds as string[]) : [],
  );
  if (orgId) memberTeamIds.add(orgId);
  const pathTenantId =
    pathname === '/app/profile' ? null : tenantIdForPath(pathname);
  const pathTeam =
    pathTenantId === null
      ? undefined
      : ctx.all('teams').find((team) => team.id === pathTenantId);
  const pathTenantValid =
    pathTeam !== undefined && isTeamVisible(ctx, pathTeam, memberTeamIds);
  const sessionTenantId = ctx.state.session.tenantId;
  useEffect(() => {
    if (pathTenantValid && pathTenantId && sessionTenantId !== pathTenantId) {
      ctx.store.setSession({ panel: 'app', tenantId: pathTenantId });
    }
    // ctx identity changes every render; the values above are
    // the real dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathTenantValid, pathTenantId, sessionTenantId]);

  // Hooks stay above the auth early returns (hook-count change
  // on login crashes React #310).
  const ownTenantId =
    (sessionTenantId && memberTeamIds.has(sessionTenantId)
      ? sessionTenantId
      : undefined) ??
    ctx
      .all('teams')
      .find((team) => isTeamVisible(ctx, team, memberTeamIds))?.id;
  // Panel root redirects to the tenant settings (or team
  // registration when the user has no team), never a 404.
  const isPanelRoot = pathname === '/app' || pathname === '/app/';
  const loggedIn = Boolean(ctx.state.session.userId);
  useEffect(() => {
    if (loggedIn && isPanelRoot) {
      navigate(ownTenantId ? `/app/${ownTenantId}/settings` : '/app/new');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, isPanelRoot, ownTenantId]);

  const authRoute = (route: ReactNode) => (
    <LazyRoute resetKey={pathname}>{route}</LazyRoute>
  );
  if (pathname === '/app/login') {
    return authRoute(<LoginRoute ctx={ctx} panel="app" navigate={navigate} />);
  }
  if (pathname === '/app/register') {
    return authRoute(<RegisterRoute ctx={ctx} navigate={navigate} />);
  }
  if (pathname === '/app/password-reset') {
    return authRoute(<RequestPasswordResetRoute />);
  }
  if (pathname.startsWith('/app/password-reset/')) {
    return authRoute(<ResetPasswordRoute navigate={navigate} />);
  }
  if (pathname.startsWith('/app/email-verification')) {
    return authRoute(<EmailVerificationRoute ctx={ctx} navigate={navigate} />);
  }
  if (!ctx.state.session.userId) {
    // Auth guard: logged-out deep link -> login, return after sign-in.
    return authRoute(
      <LoginRoute ctx={ctx} panel="app" navigate={navigate} returnTo={pathname} />,
    );
  }
  if (pathname === '/app/new') {
    return authRoute(<RegisterTeamPage ctx={ctx} navigate={navigate} />);
  }
  const tenantId = pathTenantValid
    ? pathTenantId!
    : (ownTenantId ?? 'team');
  const panel = { ...buildAppPanelLayout(tenantId), brandName: BRAND_NAME };
  const isSettings =
    pathTenantValid && pathname === `/app/${tenantId}/settings`;
  const isProfile = pathname === '/app/profile';
  const tenantRejected = pathTenantId !== null && !pathTenantValid;
  return (
    <AppShell
      key="app"
      panel={panel}
      pathname={pathname}
      onNavigate={navigate}
      chrome={chromeData(ctx, panel, navigate)}
      slots={{ sidebarEnd: <BrandFooterLinks /> }}
    >
      {notice}
      <LazyRoute resetKey={pathname}>
        {isProfile ? (
          <EditProfileRoute ctx={ctx} navigate={navigate} panel="app" />
        ) : isSettings ? (
          <SettingsPage />
        ) : (
          <NotFoundPage
            navigate={navigate}
            backHref={
              tenantRejected && !ownTenantId
                ? '/app/new'
                : `/app/${tenantId}/settings`
            }
            backLabel={
              tenantRejected && !ownTenantId
                ? 'Create a team'
                : 'Back to Settings'
            }
          />
        )}
      </LazyRoute>
    </AppShell>
  );
}
