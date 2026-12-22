/** Missing record id: redirect to the list with a notification. */

import { useEffect } from 'react';
import { type Navigate } from 'filament-ui-react/layout';
import { type DemoCtx } from '../types';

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
  useEffect(() => {
    ctx.toast({
      title: 'Record not found',
      body: `This ${label.toLowerCase()} may have been deleted.`,
      status: 'warning',
    });
    navigate(listPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
