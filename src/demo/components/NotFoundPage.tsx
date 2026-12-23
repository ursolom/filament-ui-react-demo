/** Panel error page (403/404) rendered inside the panel shell via
 * the package ErrorPage embedded mode: status, message, way back —
 * without nesting the standalone simple layout in the shell. */

import { ErrorPage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';

export function NotFoundPage({
  navigate,
  backHref,
  backLabel,
  status = 404,
}: {
  navigate: Navigate;
  backHref: string;
  backLabel: string;
  status?: number;
}) {
  return (
    <ErrorPage
      embedded
      status={status}
      homeUrl={null}
      homeLabel={backLabel}
      onHome={() => navigate(backHref)}
    />
  );
}
