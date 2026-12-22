/** Panel 404 page. */

import { Button } from 'filament-ui-react/components/primitives';
import { Section } from 'filament-ui-react/components/schemas';
import { type Navigate } from 'filament-ui-react/layout';

export function NotFoundPage({
  navigate,
  backHref,
  backLabel,
}: {
  navigate: Navigate;
  backHref: string;
  backLabel: string;
}) {
  return (
    <Section heading="Page not found">
      <p>The page you are looking for does not exist.</p>
      <Button onClick={() => navigate(backHref)}>{backLabel}</Button>
    </Section>
  );
}
