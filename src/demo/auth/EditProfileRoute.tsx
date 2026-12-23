/** Edit-profile page shared by both panels. */

import { EditProfilePage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { sessionUser } from 'filament-ui-react/state';
import { type DemoCtx } from '../types';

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
  return (
    <EditProfilePage
      // initialValues is uncontrolled inside the page component:
      // remount when the signed-in user resolves (session check is
      // async) so the fields never keep the empty first-render values.
      key={user?.id ?? 'anonymous'}
      initialValues={{ name: user?.name ?? '', email: user?.email ?? '' }}
      onSubmit={(values) => {
        if (user) {
          ctx.store.update('users', user.id, {
            name: values.name,
            email: values.email,
          });
        }
        ctx.toast({ title: 'Profile saved', status: 'success' });
        navigate(
          panel === 'admin'
            ? '/admin'
            : `/app/${ctx.state.session.tenantId ?? 'team'}/settings`,
        );
      }}
    />
  );
}
