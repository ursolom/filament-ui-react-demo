/** Login route shared by the admin and app panels. */

import { useState } from 'react';
import { LoginPage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { type DemoCtx } from '../types';
import { AuthShell } from './AuthShell';

/** Seeded demo account prefill (DEMO-PAGE-001, public demo credentials). */
const DEMO_LOGIN = {
  email: 'admin@filamentphp.com',
  password: 'demo.Filament@2021!',
  remember: true,
};

/** Go API origin; empty = same origin (mirrors src/state/apiSync.ts). */
const API_BASE =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_BASE) || '';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

/**
 * POSTs to a Go auth endpoint and returns the signed-in user.
 * Throws an Error with a client-safe message on any failure; the
 * session itself rides in the HttpOnly demo_session cookie.
 */
export async function postAuth(
  path: 'login' | 'register',
  body: Record<string, unknown>,
): Promise<AuthUser> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/auth/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Unable to reach the sign-in service. Please try again.');
  }
  const data = (await response.json().catch(() => null)) as {
    user?: AuthUser;
    error?: string;
  } | null;
  if (!response.ok || !data?.user) {
    throw new Error(
      response.status === 401
        ? 'These credentials do not match our records.'
        : (data?.error ?? 'Unable to sign in. Please try again.'),
    );
  }
  return data.user;
}

/**
 * Mirrors a server-authenticated user into the demo store (the seeded
 * demo account already exists there; registered users are created
 * with their server id) and returns the demo record.
 */
export function ensureDemoUser(ctx: DemoCtx, authUser: AuthUser) {
  const existing = ctx
    .all('users')
    .find(
      (u) =>
        u.id === authUser.id ||
        String(u.email).toLowerCase() === authUser.email.toLowerCase(),
    );
  if (existing) return existing;
  return ctx.store.create('users', {
    id: authUser.id,
    name: authUser.name,
    email: authUser.email,
    emailVerifiedAt: null,
    password: null,
    rememberToken: null,
    teamIds: [],
  });
}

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
        logo={<span className="fi-demo-auth-logo">filament</span>}
        initialValues={DEMO_LOGIN}
        error={error}
        isSubmitting={submitting}
        registerUrl={panel === 'app' ? '/app/register' : undefined}
        passwordResetUrl={panel === 'app' ? '/app/password-reset' : undefined}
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
            ctx.store.setSession({
              userId: user.id,
              panel,
              tenantId: ctx.state.session.tenantId,
            });
            const destination = returnTo ?? nextFromUrl();
            if (destination) {
              navigate(destination);
            } else if (panel === 'admin') {
              navigate('/admin');
            } else {
              const teamIds = (user.teamIds as string[] | undefined) ?? [];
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
