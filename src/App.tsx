'use client';

/**
 * Demo route switcher: /admin/* and /app/* mount the Demo panels.
 *
 * First paint: the server passes `initialPathname` (the package
 * router's usePathname can only see window, so it reports '/'
 * during SSR) and the shell server-renders immediately — sidebar
 * and layout in the first HTML, page content streaming behind
 * content-region skeletons. After mount the live pathname takes
 * over for client-side navigation.
 */
import { useEffect, useState } from 'react';
import { panelIdForPath, usePathname } from 'filament-ui-react/layout';
import { BRAND_NAME } from './demo/branding';
import { DemoRoot } from './demo/DemoRoot';

export default function App({
  initialPathname,
}: {
  initialPathname: string;
}) {
  const [livePathname, navigate] = usePathname();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const pathname = mounted ? livePathname : initialPathname;
  const panelId = panelIdForPath(pathname);
  useEffect(() => {
    if (!panelId) return;
    const segments = pathname.split('/').filter(Boolean);
    let segment = segments.pop() ?? 'dashboard';
    // Record ids / tenant ids are not page titles.
    if (segment.includes('_') || segment === 'edit' || segment === 'create') {
      segment = segments.pop() ?? segment;
    }
    if (segment === 'admin' || segment === 'app') segment = 'dashboard';
    document.title = `${segment.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} - ${BRAND_NAME} Demo`;
  }, [pathname, panelId]);
  useEffect(() => {
    if (mounted && !panelId) window.location.replace('/admin');
  }, [mounted, panelId]);
  if (!panelId) return null;
  // Panel token variant in the server HTML (admin = demo/blue,
  // app = production/amber): without it first paint uses
  // production tokens and the accent flips when the client
  // effect sets data-theme on <html>. display:contents keeps
  // the wrapper out of layout; it follows client navigation.
  return (
    <div
      data-theme={panelId === 'app' ? 'production' : 'demo'}
      style={{ display: 'contents' }}
    >
      <DemoRoot pathname={pathname} navigate={navigate} />
    </div>
  );
}
