/**
 * App panel (DEMO-PANEL-002): auth routes, tenancy (RegisterTeam,
 * empty Settings) and profile. No resources in this panel.
 */

import { type ReactNode } from 'react';
import {
  AppShell,
  type Navigate,
  buildAppPanelLayout,
  tenantIdForPath,
} from 'filament-ui-react/layout';
import { EditProfileRoute } from '../../auth/EditProfileRoute';
import { EmailVerificationRoute } from '../../auth/EmailVerificationRoute';
import { LoginRoute } from '../../auth/LoginRoute';
import {
  RequestPasswordResetRoute,
  ResetPasswordRoute,
} from '../../auth/PasswordResetRoutes';
import { RegisterRoute } from '../../auth/RegisterRoute';
import { NotFoundPage } from '../../components/NotFoundPage';
import { type DemoCtx } from '../../types';
import { chromeData } from '../shared/shell-chrome';
import { RegisterTeamPage } from './pages/RegisterTeam';
import { SettingsPage } from './pages/Settings';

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
  if (pathname === '/app/login') {
    return <LoginRoute ctx={ctx} panel="app" navigate={navigate} />;
  }
  if (pathname === '/app/register') {
    return <RegisterRoute ctx={ctx} navigate={navigate} />;
  }
  if (pathname === '/app/password-reset') {
    return <RequestPasswordResetRoute />;
  }
  if (pathname.startsWith('/app/password-reset/')) {
    return <ResetPasswordRoute navigate={navigate} />;
  }
  if (pathname.startsWith('/app/email-verification')) {
    return <EmailVerificationRoute ctx={ctx} navigate={navigate} />;
  }
  if (!ctx.state.session.userId) {
    // Auth guard: logged-out deep link -> login, return after sign-in.
    return (
      <LoginRoute ctx={ctx} panel="app" navigate={navigate} returnTo={pathname} />
    );
  }
  if (pathname === '/app/new') {
    return <RegisterTeamPage ctx={ctx} navigate={navigate} />;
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
      {isProfile ? (
        <EditProfileRoute ctx={ctx} navigate={navigate} />
      ) : isSettings ? (
        <SettingsPage />
      ) : (
        <NotFoundPage
          navigate={navigate}
          backHref={`/app/${tenantId}/settings`}
          backLabel="Back to Settings"
        />
      )}
    </AppShell>
  );
}
