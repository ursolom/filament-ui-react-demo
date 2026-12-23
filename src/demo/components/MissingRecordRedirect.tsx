/** Missing record id: redirect to the list with a notification. */

import { useEffect, useRef } from 'react';
import { type Navigate } from 'filament-ui-react/layout';
import { type DemoCtx } from '../types';
import { RouteFallback } from './lazy-route';

export function MissingRecordRedirect({
  ctx,
  navigate,
  listPath,
  label,
}: {
  ctx: DemoCtx;
  navigate: Navigate;
  listPath: string;
  label: string;
}) {
  // One toast + one navigation even under StrictMode's double
  // effect invocation in development.
  const redirected = useRef(false);
  useEffect(() => {
    if (redirected.current) return;
    redirected.current = true;
    ctx.toast({
      title: 'Record not found',
      body: `This ${label.toLowerCase()} may have been deleted.`,
      status: 'warning',
    });
    navigate(listPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Not a blank screen while the redirect lands: same loading
  // language as every other route transition.
  return <RouteFallback />;
}
