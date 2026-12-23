/**
 * Server-auth session helpers shared by the login/register routes
 * and DemoApp's session reconciliation. Kept apart from
 * LoginRoute so the app shell does not pull the login page (and
 * the panels component barrel behind it) into the initial chunk
 * just to check the session cookie.
 */

import { type DemoCtx } from '../types';

/** Go API origin; empty = same origin (mirrors src/state/apiSync.ts). */
const API_BASE =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_BASE) || '';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  /** Tenant the account belongs to; all API data is scoped to it. */
  organizationId?: string;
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

