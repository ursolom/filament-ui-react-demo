/** App-panel email verification prompt route. */

import { EmailVerificationPromptPage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { sessionUser } from 'filament-ui-react/state';
import { type DemoCtx } from '../types';
import { AuthShell } from './AuthShell';
import { BrandLogo } from '../branding';

export function EmailVerificationRoute({
  ctx,
  navigate,
}: {
  ctx: DemoCtx;
  navigate: Navigate;
}) {
  const user = sessionUser(ctx.state);
  return (
    <AuthShell variant="production">
      <EmailVerificationPromptPage
        logo={<span className="fi-demo-auth-logo"><BrandLogo /></span>}
        email={user?.email}
        onResend={() =>
          ctx.toast({ title: 'Verification link sent', status: 'success' })
        }
        onLogout={() => {
          ctx.store.logout();
          navigate('/app/login');
        }}
      />
    </AuthShell>
  );
}
