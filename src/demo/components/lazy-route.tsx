/**
 * Route-level code splitting helpers shared by every lazy surface
 * (panels, dashboards, resources, auth routes).
 *
 * One loading language everywhere: the gray skeleton bars already
 * used by the root page fallback and the dashboard/table skeletons,
 * announced as a polite status. One error language: a chunk that
 * fails to load (stale deploy, offline) shows an alert with a
 * reload action instead of a white screen — React.lazy caches the
 * rejected import, so a plain re-render cannot recover it; only a
 * fresh document load fetches the current chunk graph. Navigating
 * to another route resets the boundary via `resetKey`.
 */

import {
  Component,
  Suspense,
  lazy,
  type ComponentType,
  type ReactNode,
} from 'react';

/**
 * Skeleton shown while a route chunk loads. Always just the
 * content region: the shell (sidebar + layout) server-renders on
 * first paint and stays mounted across navigations, so there is
 * no full-page loading state anywhere in the demo.
 */
export function RouteFallback() {
  const bar = (width: string, height = '1rem') => (
    <span
      data-testid="page-skeleton-bar"
      aria-hidden="true"
      style={{
        display: 'block',
        width,
        height,
        borderRadius: '0.375rem',
        background:
          'color-mix(in oklch, var(--gray-500, #71717a) 38%, transparent)',
      }}
    />
  );
  const content = (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
      }}
    >
      {bar('38%', '2rem')}
      {bar('24%')}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          padding: '1.5rem',
          borderRadius: '0.75rem',
          boxShadow:
            'inset 0 0 0 1px color-mix(in oklch, var(--gray-500, #71717a) 28%, transparent)',
        }}
      >
        {bar('55%')}
        {bar('100%', '2.25rem')}
        {bar('45%')}
        {bar('100%', '2.25rem')}
        {bar('70%')}
        {bar('100%', '2.25rem')}
      </div>
    </div>
  );
  return (
    <div
      role="status"
      aria-label="Loading page"
      aria-busy="true"
      data-testid="page-skeleton"
      style={{
        minHeight: '12rem',
        padding: '1.5rem',
        display: 'flex',
        gap: '2rem',
        boxSizing: 'border-box',
      }}
    >
      {content}
    </div>
  );
}

interface RouteErrorBoundaryProps {
  /** Changing this (the pathname) clears a caught chunk error. */
  resetKey: string;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  failed: boolean;
  resetKey: string;
}

/** Catches lazy-chunk load failures; reload is the honest recovery. */
export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = {
    failed: false,
    resetKey: this.props.resetKey,
  };

  static getDerivedStateFromError(): Partial<RouteErrorBoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: RouteErrorBoundaryProps,
    state: RouteErrorBoundaryState,
  ): Partial<RouteErrorBoundaryState> | null {
    return props.resetKey !== state.resetKey
      ? { failed: false, resetKey: props.resetKey }
      : null;
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        data-testid="route-load-error"
        style={{
          padding: '1.5rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          alignItems: 'flex-start',
        }}
      >
        <p style={{ margin: 0 }}>
          This page could not be loaded. It may have been updated since
          you opened the demo.
        </p>
        <button
          type="button"
          autoFocus
          onClick={() => window.location.reload()}
          style={{
            padding: '0.5rem 1rem',
            borderRadius: '0.5rem',
            border:
              '1px solid color-mix(in oklch, var(--gray-500, #71717a) 45%, transparent)',
            background: 'transparent',
            color: 'inherit',
            cursor: 'pointer',
            font: 'inherit',
          }}
        >
          Reload page
        </button>
      </div>
    );
  }
}

/** Suspense + error boundary with the shared route fallback. */
export function LazyRoute({
  resetKey,
  children,
  fallback,
}: {
  resetKey: string;
  children: ReactNode;
  /** Defaults to the content-region skeleton. */
  fallback?: ReactNode;
}) {
  return (
    <RouteErrorBoundary resetKey={resetKey}>
      <Suspense fallback={fallback ?? <RouteFallback />}>{children}</Suspense>
    </RouteErrorBoundary>
  );
}

/** React.lazy for a named export (demo modules use named exports). */
export function lazyNamed<P extends object>(
  load: () => Promise<Record<string, unknown>>,
  name: string,
): ComponentType<P> {
  return lazy(() =>
    load().then((m) => ({ default: m[name] as ComponentType<P> })),
  );
}
