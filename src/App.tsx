/** Demo route switcher: /admin/* and /app/* mount the Demo panels. */
import { useEffect } from 'react';
import {
  applyMotionMode,
  initSharedElementMorph,
  initSlidingIndicators,
  panelIdForPath,
  readStoredMotionMode,
  usePathname,
  type Navigate,
} from 'filament-ui-react/layout';
import { LazyRoute, RouteFallback, lazyNamed } from './demo/components/lazy-route';

const DemoApp = lazyNamed<{ pathname: string; navigate: Navigate }>(
  () => import('./demo/DemoRoot'),
  'DemoRoot',
);

/** Kept for existing imports; the skeleton lives in lazy-route. */
export { RouteFallback as PageFallback };

export default function App() {
  const [pathname, navigate] = usePathname();
  useEffect(() => {
    applyMotionMode(readStoredMotionMode(), false);
    const stopIndicators = initSlidingIndicators();
    const stopMorph = initSharedElementMorph();
    return () => {
      stopIndicators();
      stopMorph();
    };
  }, []);
  const panelId = panelIdForPath(pathname);
  useEffect(() => {
    if (!panelId) return;
    const segment = pathname.split('/').filter(Boolean).pop() ?? 'dashboard';
    document.title = `${segment.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} - Filament Demo`;
  }, [pathname, panelId]);
  useEffect(() => {
    if (!panelId) window.location.replace('/admin');
  }, [panelId]);
  if (!panelId) return <RouteFallback />;
  return (
    <LazyRoute resetKey={pathname} fallback={<RouteFallback shell />}>
      <DemoApp pathname={pathname} navigate={navigate} />
    </LazyRoute>
  );
}
