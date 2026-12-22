/** Demo route switcher: /admin/* and /app/* mount the Demo panels. */
import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { applyMotionMode, initSharedElementMorph, initSlidingIndicators, panelIdForPath, readStoredMotionMode, usePathname, type Navigate } from 'filament-ui-react/layout';

function lazyPage<P extends object>(load: () => Promise<Record<string, unknown>>, name: string): ComponentType<P> {
  return lazy(() => load().then((m) => ({ default: m[name] as ComponentType<P> })));
}
const DemoApp = lazyPage<{ pathname: string; navigate: Navigate }>(() => import('./demo/DemoRoot'), 'DemoRoot');

export function PageFallback() {
  const bar = (width: string, height = '1rem') => (
    <span data-testid="page-skeleton-bar" aria-hidden="true" style={{ display: 'block', width, height, borderRadius: '0.375rem', background: 'color-mix(in oklch, var(--gray-500, #71717a) 38%, transparent)' }} />
  );
  return (
    <div role="status" aria-label="Loading page" aria-busy="true" data-testid="page-skeleton" style={{ minHeight: '12rem', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem', boxSizing: 'border-box' }}>
      {bar('38%', '2rem')}{bar('24%')}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1.5rem', borderRadius: '0.75rem', boxShadow: 'inset 0 0 0 1px color-mix(in oklch, var(--gray-500, #71717a) 28%, transparent)' }}>
        {bar('55%')}{bar('100%', '2.25rem')}{bar('45%')}{bar('100%', '2.25rem')}{bar('70%')}{bar('100%', '2.25rem')}
      </div>
    </div>
  );
}

export default function App() {
  const [pathname, navigate] = usePathname();
  useEffect(() => {
    applyMotionMode(readStoredMotionMode(), false);
    const stopIndicators = initSlidingIndicators();
    const stopMorph = initSharedElementMorph();
    return () => { stopIndicators(); stopMorph(); };
  }, []);
  const panelId = panelIdForPath(pathname);
  useEffect(() => {
    if (!panelId) return;
    const segment = pathname.split('/').filter(Boolean).pop() ?? 'dashboard';
    document.title = `${segment.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} - Filament Demo`;
  }, [pathname, panelId]);
  useEffect(() => { if (!panelId) window.location.replace('/admin'); }, [panelId]);
  if (!panelId) return <PageFallback />;
  return <Suspense fallback={<PageFallback />}><DemoApp pathname={pathname} navigate={navigate} /></Suspense>;
}
