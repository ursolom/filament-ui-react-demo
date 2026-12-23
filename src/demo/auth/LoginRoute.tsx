/** Login route shared by the admin and app panels. */

import { useState } from 'react';
import { LoginPage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { type DemoCtx } from '../types';
import { ensureDemoUser, postAuth } from './auth-session';
import { AuthShell } from './AuthShell';
import { BrandLogo } from '../branding';

/** Seeded demo account prefill (DEMO-PAGE-001, public demo credentials). */
const DEMO_LOGIN = {
  email: 'admin@filamentphp.com',
  password: 'demo.Filament@2021!',
  remember: true,
};

/** Deep link stashed by middleware as ?next=, restricted to the panels. */
function nextFromUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const next = new URLSearchParams(window.location.search).get('next');
  return next && (next.startsWith('/admin') || next.startsWith('/app'))
    ? next
    : undefined;
}

export function LoginRoute({
  ctx,
  panel,
  navigate,
  returnTo,
}: {
  ctx: DemoCtx;
  panel: 'admin' | 'app';
  navigate: Navigate;
  /** Deep link captured by the auth guard (FUNCTIONAL §1). */
  returnTo?: string;
}) {
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  return (
    <AuthShell variant={panel === 'admin' ? 'demo' : 'production'}>
      <LoginPage
        logo={<span className="fi-demo-auth-logo"><BrandLogo /></span>}
        // Demo credentials prefill the admin panel only; the app
        // panel is a production-style login with empty fields.
        initialValues={panel === 'admin' ? DEMO_LOGIN : undefined}
        error={error}
        isSubmitting={submitting}
        registerUrl={panel === 'app' ? '/app/register' : undefined}
        passwordResetUrl={panel === 'app' ? '/app/password-reset' : '/admin/password-reset'}
        onSubmit={async (values) => {
          setError(undefined);
          setSubmitting(true);
          try {
            // Real auth: the Go API verifies the PBKDF2 hash and sets
            // the signed demo_session cookie.
            const authUser = await postAuth('login', {
              email: values.email,
              password: values.password,
              remember: values.remember,
            });
            const user = ensureDemoUser(ctx, authUser);
            const teamIds = (user.teamIds as string[] | undefined) ?? [];
            ctx.store.setSession({
              userId: user.id,
              panel,
              // Admin panel: tenantId carries the organization
              // (data scoping). App panel: it carries the team
              // being viewed — storing the organization there
              // pointed the switcher/profile at a non-team id
              // (org_*) for registered accounts.
              tenantId:
                panel === 'admin'
                  ? (authUser.organizationId ?? ctx.state.session.tenantId)
                  : (teamIds[0] ?? null),
            });
            const destination = returnTo ?? nextFromUrl();
            if (destination) {
              navigate(destination);
            } else if (panel === 'admin') {
              navigate('/admin');
            } else {
              navigate(teamIds.length ? `/app/${teamIds[0]}/settings` : '/app/new');
            }
          } catch (err) {
            setError(
              err instanceof Error
                ? err.message
                : 'Unable to sign in. Please try again.',
            );
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </AuthShell>
  );
}
