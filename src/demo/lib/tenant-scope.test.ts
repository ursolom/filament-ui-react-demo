/**
 * Tenant-scoping tests for local-store rendering.
 * Run: bun test src/demo/lib/tenant-scope.test.ts
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  isTeamVisible,
  recordInTenant,
  recordOrganizationId,
  sessionOrganizationId,
} from './tenant-scope';
import { byMonth, num } from './metrics';
import type { DemoCtx, DemoRecord } from '../types';

function ctxWith(
  user: Record<string, unknown> | null,
  tenantId: string | null,
): DemoCtx {
  return {
    state: {
      session: { userId: user?.id ?? null, tenantId },
      entities: { users: user ? { [String(user.id)]: user } : {} },
    },
  } as unknown as DemoCtx;
}

const rec = (fields: Record<string, unknown>): DemoRecord =>
  ({ id: 'r1', ...fields }) as DemoRecord;

describe('tenant scope', () => {
  test('organization resolves from user record, then session', () => {
    assert.equal(
      sessionOrganizationId(
        ctxWith({ id: 'u9', organizationId: 'org_abc' }, 'team_1'),
      ),
      'org_abc',
    );
    assert.equal(
      sessionOrganizationId(ctxWith({ id: 'user_2' }, 'team_2')),
      'team_2',
    );
    // A custom app-panel team id is not an organization.
    assert.equal(
      sessionOrganizationId(ctxWith({ id: 'user_1' }, 'team_custom')),
      'team_1',
    );
  });

  test('legacy records belong to team_1, explicit org wins', () => {
    const demo = ctxWith({ id: 'user_1', organizationId: 'team_1' }, 'team_1');
    const globex = ctxWith(
      { id: 'user_2', organizationId: 'team_2' },
      'team_2',
    );
    assert.equal(recordOrganizationId(rec({})), 'team_1');
    assert.equal(recordInTenant(demo, rec({})), true);
    assert.equal(recordInTenant(globex, rec({})), false);
    assert.equal(
      recordInTenant(globex, rec({ organizationId: 'team_2' })),
      true,
    );
    assert.equal(
      recordInTenant(demo, rec({ organizationId: 'team_2' })),
      false,
    );
  });

  test('team visibility needs membership and own organization', () => {
    const demo = ctxWith({ id: 'user_1', organizationId: 'team_1' }, 'team_1');
    const members = new Set(['team_1', 'team_2', 'team_custom']);
    assert.equal(
      isTeamVisible(demo, rec({ id: 'team_1' }), members),
      true,
    );
    // Seeded other-tenant team stays hidden even if a stale
    // local user record lists it as a membership.
    assert.equal(
      isTeamVisible(demo, rec({ id: 'team_2' }), members),
      false,
    );
    assert.equal(
      isTeamVisible(
        demo,
        rec({ id: 'team_custom', organizationId: 'team_1' }),
        members,
      ),
      true,
    );
    assert.equal(
      isTeamVisible(demo, rec({ id: 'team_1' }), new Set()),
      false,
    );
  });
});

describe('metrics hardening', () => {
  test('num never returns NaN/Infinity', () => {
    assert.equal(num('12.5'), 12.5);
    assert.equal(num(Number.NaN), 0);
    assert.equal(num(Number.POSITIVE_INFINITY), 0);
    assert.equal(num('junk'), 0);
    assert.equal(num(null), 0);
  });

  test('byMonth skips malformed dates', () => {
    const buckets = byMonth(
      [
        rec({ createdAt: 'not-a-date' }),
        rec({ createdAt: new Date().toISOString() }),
        rec({}),
      ],
      'createdAt',
    );
    assert.equal(buckets.reduce((a, b) => a + b, 0), 1);
    assert.equal(buckets[buckets.length - 1], 1);
  });
});
