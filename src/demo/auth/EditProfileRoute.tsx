/** Edit-profile page shared by both panels. */

import { EditProfilePage } from 'filament-ui-react/components/panels';
import { type Navigate } from 'filament-ui-react/layout';
import { sessionUser } from 'filament-ui-react/state';
import { type DemoCtx } from '../types';

export function EditProfileRoute({ ctx, navigate }: { ctx: DemoCtx; navigate: Navigate }) {
  const user = sessionUser(ctx.state);
  return (
    <EditProfilePage
      initialValues={{ name: user?.name ?? '', email: user?.email ?? '' }}
      onSubmit={(values) => {
        if (user) {
          ctx.store.update('users', user.id, {
            name: values.name,
            email: values.email,
          });
        }
        ctx.toast({ title: 'Profile saved', status: 'success' });
        navigate('/admin');
      }}
    />
  );
}
