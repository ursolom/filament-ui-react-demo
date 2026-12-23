'use client';
import dynamic from 'next/dynamic';
import { RouteFallback } from '../demo/components/lazy-route';

// ssr:false (the demo store is localStorage-backed), but never a
// blank first paint: the shared route skeleton shows while the
// App chunk downloads, same as every lazy route inside it.
const App = dynamic(() => import('../App'), {
  ssr: false,
  loading: () => <RouteFallback shell />,
});
export default function Shell() {
  return <App />;
}
