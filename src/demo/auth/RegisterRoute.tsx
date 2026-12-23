/** App-panel registration route. */

import { useState } from 'react';
import { RegisterPage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { type DemoCtx } from '../types';
import { AuthShell } from './AuthShell';
import { BrandLogo } from '../branding';
import { ensureDemoUser, postAuth } from './auth-session';

export function RegisterRoute({
  ctx,
  navigate,
}: {
  ctx: DemoCtx;
  navigate: Navigate;
}) {
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  return (
    <AuthShell variant="production">
      <RegisterPage
        logo={<span className="fi-demo-auth-logo"><BrandLogo /></span>}
        loginUrl="/app/login"
        error={error}
        isSubmitting={submitting}
        onSubmit={async (values) => {
          setError(undefined);
          if (values.password !== values.passwordConfirmation) {
            setError('The password confirmation does not match.');
            return;
          }
          setSubmitting(true);
          try {
            // Real auth: the Go API hashes the password (PBKDF2),
            // stores the account, and sets the session cookie.
            const authUser = await postAuth('register', {
              name: values.name,
              email: values.email,
              password: values.password,
              passwordConfirmation: values.passwordConfirmation,
            });
            const user = ensureDemoUser(ctx, authUser);
            ctx.store.setSession({ userId: user.id, panel: 'app', tenantId: null });
            navigate('/app/new');
          } catch (err) {
            setError(
              err instanceof Error
                ? err.message
                : 'Unable to create your account. Please try again.',
            );
          } finally {
            setSubmitting(false);
          }
        }}
      />
    </AuthShell>
  );
}
