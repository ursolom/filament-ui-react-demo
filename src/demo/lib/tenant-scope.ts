/**
 * Client-side tenant scoping for the local store.
 *
 * The Go API scopes every response to the session's organization,
 * but the local seed/localStorage store is a single mixed bag:
 * seeded records carry no organizationId (they belong to the
 * demo tenant, team_1 — the same legacy rule the Go tenant
 * package applies), while records merged from the API carry
 * theirs. Anything rendered from the local store without a
 * server round-trip — dashboard widgets, the global-search
 * fallback, the tenant switcher — must apply the same rule, or
 * a Globex/registered user sees the demo tenant's numbers and
 * records, and the demo user counts Globex rows merged earlier.
 */

import { sessionUser } from 'filament-ui-react/state';
import { type DemoCtx, type DemoRecord } from '../types';

/** Organization legacy (organizationId-less) records belong to. */
export const LEGACY_ORGANIZATION_ID = 'team_1';

/**
 * The signed-in user's organization, when known: the local user
 * record mirrors it from the server account (ensureDemoUser);
 * the session tenantId is the fallback for the seeded accounts
 * (admin login stores the organization there). A custom app-panel
 * team id is NOT an organization, so only team_1/team_2/org_*
 * shapes are trusted from the session.
 */
export function sessionOrganizationId(ctx: DemoCtx): string | undefined {
  const user = sessionUser(ctx.state);
  const fromUser = (user as { organizationId?: unknown } | null)
    ?.organizationId;
  if (typeof fromUser === 'string' && fromUser) return fromUser;
  const tenantId = ctx.state.session.tenantId;
  if (
    tenantId === 'team_1' ||
    tenantId === 'team_2' ||
    (typeof tenantId === 'string' && tenantId.startsWith('org_'))
  ) {
    return tenantId;
  }
  // Seeded accounts before any server reconciliation.
  if (user?.id === 'user_1') return 'team_1';
  if (user?.id === 'user_2') return 'team_2';
  return undefined;
}

/** Organization a local record belongs to (legacy rule above). */
export function recordOrganizationId(
  record: DemoRecord,
  collection?: string,
): string {
  const org = record.organizationId;
  if (typeof org === 'string' && org) return org;
  // A teams record is its own organization.
  if (collection === 'teams') return record.id;
  return LEGACY_ORGANIZATION_ID;
}

/**
 * Whether a local record is visible to the session's tenant.
 * Unknown organization (transient pre-reconciliation state) does
 * not hide data — the server-scoped loads correct it moments
 * later, and hiding everything would flash empty dashboards for
 * the demo account.
 */
export function recordInTenant(
  ctx: DemoCtx,
  record: DemoRecord,
  collection?: string,
): boolean {
  const org = sessionOrganizationId(ctx);
  if (!org) return true;
  return recordOrganizationId(record, collection) === org;
}

/** ctx.all(collection) narrowed to the session's tenant. */
export function tenantRecords(
  ctx: DemoCtx,
  collection: Parameters<DemoCtx['all']>[0],
): DemoRecord[] {
  return ctx
    .all(collection)
    .filter((record) => recordInTenant(ctx, record, collection));
}

/**
 * Whether a team may appear in the tenant switcher / be opened
 * in the app panel: the user must belong to it, and it must not
 * be another organization's seeded team. A locally created team
 * carries its creator's organizationId (RegisterTeam stamps it);
 * legacy local teams without one are visible to their members,
 * except the seeded team_1/team_2 pair, which belong to their
 * own organizations exactly like the server seed.
 */
export function isTeamVisible(
  ctx: DemoCtx,
  team: DemoRecord,
  memberTeamIds: ReadonlySet<string>,
): boolean {
  if (!memberTeamIds.has(team.id)) return false;
  const org = sessionOrganizationId(ctx);
  if (!org) return true;
  const teamOrg = team.organizationId;
  if (typeof teamOrg === 'string' && teamOrg) return teamOrg === org;
  if (team.id === 'team_1' || team.id === 'team_2') return team.id === org;
  return true;
}
