/** Edit-profile page shared by both panels. */

import { useState } from 'react';
import { EditProfilePage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { sessionUser } from 'filament-ui-react/state';
import { type DemoCtx } from '../types';
import { updateProfile } from './auth-session';

export function EditProfileRoute({
  ctx,
  navigate,
  panel,
}: {
  ctx: DemoCtx;
  navigate: Navigate;
  panel: 'admin' | 'app';
}) {
  const user = sessionUser(ctx.state);
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  return (
    <EditProfilePage
      // initialValues is uncontrolled inside the page component:
      // remount when the signed-in user resolves (session check is
      // async) so the fields never keep the empty first-render values.
      key={user?.id ?? 'anonymous'}
      initialValues={{ name: user?.name ?? '', email: user?.email ?? '' }}
      summaryErrors={error ? [error] : undefined}
      isSubmitting={submitting}
      onSubmit={async (values) => {
        if (submitting) return;
        setError(undefined);
        setSubmitting(true);
        try {
          // Real write: PATCH /api/auth/profile updates the server
          // account (email/password changes require the current
          // password). Only mirror locally + toast after it lands —
          // the old local-only save silently dropped password
          // changes and reverted name/email on the next session
          // reconciliation.
          const updated = await updateProfile(values);
          if (user) {
            ctx.store.update('users', user.id, {
              name: updated.name,
              email: updated.email,
            });
          }
          ctx.toast({ title: 'Profile saved', status: 'success' });
          navigate(
            panel === 'admin'
              ? '/admin'
              : `/app/${ctx.state.session.tenantId ?? 'team'}/settings`,
          );
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to save your profile. Please try again.',
          );
        } finally {
          setSubmitting(false);
        }
      }}
    />
  );
}
