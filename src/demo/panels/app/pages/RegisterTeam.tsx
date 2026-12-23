/** RegisterTeam page for the app (tenancy) panel. */

import { useState } from 'react';
import { TextInput } from 'filament-ui-react/components/forms';
import { Button } from 'filament-ui-react/components/primitives';
import { Section } from 'filament-ui-react/components/schemas';
import { type Navigate } from 'filament-ui-react/layout';
import { sessionUser } from 'filament-ui-react/state';
import { AuthShell } from '../../../auth/AuthShell';
import { sessionOrganizationId } from '../../../lib/tenant-scope';
import { type DemoCtx } from '../../../types';

export function RegisterTeamPage({
  ctx,
  navigate,
}: {
  ctx: DemoCtx;
  navigate: Navigate;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  return (
    <AuthShell variant="production">
      <Section heading="New team">
        <form
          className="fi-demo-auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            // Guard the double-submit: creating a team is not
            // idempotent, a second submit would create a duplicate.
            if (submitting) return;
            if (!name.trim()) {
              setError('The name field is required.');
              return;
            }
            if (name.trim().length > 255) {
              setError('The name must not be greater than 255 characters.');
              return;
            }
            const currentUser = sessionUser(ctx.state);
            const duplicate = ctx
              .all('teams')
              .some(
                (team) =>
                  (currentUser?.teamIds ?? []).includes(team.id) &&
                  String(team.name).toLowerCase() ===
                    name.trim().toLowerCase(),
              );
            if (duplicate) {
              setError('You already have a team with this name.');
              return;
            }
            setSubmitting(true);
            const team = ctx.store.create('teams', {
              name: name.trim(),
              // Demo-side tenant stamp, not a package Team field.
              organizationId: sessionOrganizationId(ctx) ?? null,
            } as never);
            const user = sessionUser(ctx.state);
            if (user) {
              ctx.store.update('users', user.id, {
                teamIds: [...user.teamIds, team.id],
              });
            }
            ctx.store.setSession({ panel: 'app', tenantId: team.id });
            navigate(`/app/${team.id}/settings`);
          }}
        >
          <TextInput
            name="name"
            label="Name"
            required
            value={name}
            onChange={(v) => {
              setName(String(v ?? ''));
              if (error) setError(undefined);
            }}
            error={error}
          />
          <Button type="submit" processing={submitting} disabled={submitting}>
            Create team
          </Button>
        </form>
      </Section>
    </AuthShell>
  );
}
