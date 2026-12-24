/** Password reset routes shared by the admin and app panels. */

import { useState } from 'react';
import {
  RequestPasswordResetPage,
  ResetPasswordPage,
} from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { AuthShell } from './AuthShell';
import { BrandLogo } from '../branding';

const DEMO_ONLY_NOTICE =
  'Demo only: no email is sent and no password is changed. ' +
  'Sign in with the demo account shown on the login page.';

export function RequestPasswordResetRoute({
  panel = 'app',
}: {
  panel?: 'admin' | 'app';
}) {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | undefined>();
  return (
    <AuthShell variant={panel === 'admin' ? 'demo' : 'production'}>
      <RequestPasswordResetPage
        logo={<span className="fi-demo-auth-logo"><BrandLogo /></span>}
        loginUrl={panel === 'admin' ? '/admin/login' : '/app/login'}
        subheading={DEMO_ONLY_NOTICE}
        sent={sent}
        sentMessage="Demo only: no email was sent. This is the state Filament shows after dispatching a reset link; use the demo account on the login page instead."
        error={error}
        onSubmit={({ email }) => {
          // No mailer in the demo: validate and show the same
          // sent state Filament shows after dispatching the link.
          // The demo-only notice above the form (and the custom
          // sent message) make clear no email actually goes out.
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            setError('The email address must be a valid email address.');
            return;
          }
          setError(undefined);
          setSent(true);
        }}
      />
    </AuthShell>
  );
}

export function ResetPasswordRoute({
  navigate,
  panel = 'app',
}: {
  navigate: Navigate;
  panel?: 'admin' | 'app';
}) {
  const [error, setError] = useState<string | undefined>();
  const loginUrl = panel === 'admin' ? '/admin/login' : '/app/login';
  return (
    <AuthShell variant={panel === 'admin' ? 'demo' : 'production'}>
      <ResetPasswordPage
        logo={<span className="fi-demo-auth-logo"><BrandLogo /></span>}
        loginUrl={loginUrl}
        subheading={DEMO_ONLY_NOTICE}
        error={error}
        onSubmit={(values) => {
          if (values.password.length < 8) {
            setError('The password must be at least 8 characters.');
            return;
          }
          if (values.password !== values.passwordConfirmation) {
            setError('The password confirmation does not match.');
            return;
          }
          setError(undefined);
          navigate(loginUrl);
        }}
      />
    </AuthShell>
  );
}
