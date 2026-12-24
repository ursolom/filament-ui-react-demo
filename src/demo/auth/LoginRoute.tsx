/** Login route shared by the admin and app panels. */

import { useState } from 'react';
import { LoginPage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { type DemoCtx } from '../types';
import { ensureDemoUser, postAuth } from './auth-session';
import { AuthShell } from './AuthShell';
import { BrandLogo } from '../branding';

/**
 * Seeded demo account (DEMO-PAGE-001, public demo credentials).
 * The same account internal/auth seeds and the README documents;
 * it is shown on the login page itself so visitors never have to
 * guess or go looking for it.
 */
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

  // One sign-in path for the form and the demo button below it, so
  // the one-click demo login can never drift from the real one.
  const signIn = async (values: {
    email: string;
    password: string;
    remember: boolean;
  }) => {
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
  };

  return (
    <AuthShell variant={panel === 'admin' ? 'demo' : 'production'}>
      <LoginPage
        logo={<span className="fi-demo-auth-logo"><BrandLogo /></span>}
        // Demo credentials prefill the admin panel only; the app
        // panel is a production-style login with empty fields.
        // Either way the demo account is printed under the form
        // with a one-click sign-in, so nobody is stuck guessing.
        initialValues={panel === 'admin' ? DEMO_LOGIN : undefined}
        error={error}
        isSubmitting={submitting}
        registerUrl={panel === 'app' ? '/app/register' : undefined}
        passwordResetUrl={panel === 'app' ? '/app/password-reset' : '/admin/password-reset'}
        onSubmit={signIn}
        footer={
          <>
            <section
              className="fi-demo-login-credentials"
              aria-label="Demo account"
            >
              <p className="fi-demo-login-credentials-title">
                Demo account — no sign-up needed
              </p>
              <dl className="fi-demo-login-credentials-list">
                <div>
                  <dt>Email</dt>
                  <dd><code>{DEMO_LOGIN.email}</code></dd>
                </div>
                <div>
                  <dt>Password</dt>
                  <dd><code>{DEMO_LOGIN.password}</code></dd>
                </div>
              </dl>
              <button
                type="button"
                className="fi-demo-login-credentials-button"
                disabled={submitting}
                onClick={() => void signIn(DEMO_LOGIN)}
              >
                {submitting ? 'Signing in…' : 'Sign in as demo user'}
              </button>
              <p className="fi-demo-login-credentials-note">
                Shared public account: changes are visible to other
                visitors and the demo data may be reset at any time.
              </p>
            </section>
            {/* The footer slot replaces LoginPage's default
                register cross-link, so keep it here for the app
                panel. */}
            {panel === 'app' && (
              <p className="fi-demo-login-register">
                Don&apos;t have an account? <a href="/app/register">Sign up</a>
              </p>
            )}
          </>
        }
      />
    </AuthShell>
  );
}
