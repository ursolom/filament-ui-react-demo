/**
 * App panel (DEMO-PANEL-002): auth routes, tenancy (RegisterTeam,
 * empty Settings) and profile. No resources in this panel.
 *
 * Each route is a lazy chunk (see AdminPanel for the splitting
 * rationale); the shell chrome stays mounted for the signed-in
 * routes while their chunk loads.
 */

import { type ReactNode } from 'react';
import {
  AppShell,
  type Navigate,
  buildAppPanelLayout,
  tenantIdForPath,
} from 'filament-ui-react/layout';
import { LazyRoute, lazyNamed } from '../../components/lazy-route';
import { NotFoundPage } from '../../components/NotFoundPage';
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
  const tenantId = tenantIdForPath(pathname) ?? ctx.state.session.tenantId ?? 'team';
  const panel = buildAppPanelLayout(tenantId);
  const isSettings = pathname === `/app/${tenantId}/settings`;
  const isProfile = pathname === '/app/profile';
  return (
    <AppShell
      key="app"
      panel={panel}
      pathname={pathname}
      onNavigate={navigate}
      chrome={chromeData(ctx, panel, navigate)}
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
            backHref={`/app/${tenantId}/settings`}
            backLabel="Back to Settings"
          />
        )}
      </LazyRoute>
    </AppShell>
  );
}
