/** Auth page shell: applies the panel theme variant. */

import {
  useEffect,
  type ReactNode,
} from 'react';
import { applyThemeVariant } from 'filament-ui-react/tokens';

export function AuthShell({
  variant,
  children,
}: {
  variant: 'demo' | 'production';
  children: ReactNode;
}) {
  useEffect(() => {
    applyThemeVariant(variant);
  }, [variant]);
  return <div className="fi-demo-auth">{children}</div>;
}
