/**
 * Route guard for the demo panels.
 *
 * /admin/* and /app/* require the demo_session cookie set by the Go
 * auth API; the auth pages themselves (login, register,
 * password-reset, email-verification) stay public. This only checks
 * cookie presence — signature and expiry are verified server-side by
 * GET /api/auth/session, so a forged cookie gets past here but holds
 * no valid session.
 *
 * Split deployment exception: when NEXT_PUBLIC_API_BASE points at a
 * different origin (frontend-only host + Go API host), the session
 * cookie lives on the API origin and this middleware can never see
 * it, so the presence check is skipped instead of redirect-looping
 * every signed-in user to login. The guard then rests on the client:
 * DemoApp reconciles with GET /api/auth/session on mount and the
 * panels redirect to login when there is no session user.
 */

import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE = 'demo_session';

/** Panel-relative paths reachable without a session. */
const PUBLIC_SEGMENTS = [
  'login',
  'register',
  'password-reset',
  'email-verification',
];

export function isPublicAuthPath(pathname: string): boolean {
  const match = pathname.match(/^\/(?:admin|app)\/([^/]+)/);
  return match !== null && PUBLIC_SEGMENTS.includes(match[1]);
}

/** True when the Go API is configured on a different origin. */
export function hasExternalApiBase(requestOrigin: string): boolean {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE;
  if (!apiBase) return false;
  try {
    return new URL(apiBase).origin !== requestOrigin;
  } catch {
    return false;
  }
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicAuthPath(pathname)) {
    return NextResponse.next();
  }
  if (hasExternalApiBase(request.nextUrl.origin)) {
    return NextResponse.next();
  }
  if (request.cookies.get(SESSION_COOKIE)?.value) {
    return NextResponse.next();
  }
  const panel = pathname.startsWith('/app') ? 'app' : 'admin';
  const loginUrl = new URL(`/${panel}/login`, request.url);
  // Preserve the deep link; LoginRoute honours ?next= after sign-in.
  loginUrl.searchParams.set('next', pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/admin/:path*', '/app/:path*'],
};
