/**
 * Seed Prisma Postgres from the deterministic demo seed.
 *
 * Usage (DATABASE_URL must be a direct postgres:// or postgresql:// URL —
 * a prisma+postgres:// Accelerate URL will not work here or with pgx):
 *   bunx prisma migrate deploy
 *   bun run db:seed
 *
 * Writes:
 * - app_state + records: the document tables the Go API reads/writes,
 *   from internal/store/seed.json (shared with both API runtimes).
 * - auth_users: the seeded demo account (admin@filamentphp.com), with a
 *   PBKDF2-HMAC-SHA256 password hash in the shared
 *   `pbkdf2$210000$saltB64$hashB64` format. The password comes from
 *   DEMO_USER_PASSWORD, or the documented public demo password constant
 *   below (prefilled on the login page; server-side only). Re-running the
 *   seed resets the demo account's name/password hash to those values.
 */
import { pbkdf2Sync, randomBytes } from 'node:crypto';

import { PrismaClient } from '@prisma/client';

import seed from '../internal/store/seed.json';

const DEMO_USER = {
  id: 'user_1',
  email: 'admin@filamentphp.com',
  name: 'Demo User',
};

/** Public demo password (prefilled on the login page); env overrides it. */
const DEMO_USER_PASSWORD_FALLBACK = 'demo.Filament@2021!';

/** Same hash format as internal/auth (Go). */
function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, 210_000, 32, 'sha256');
  return `pbkdf2$210000$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function assertDirectPostgresUrl(): void {
  // Scheme check only — the value itself is never printed.
  const url = process.env.DATABASE_URL ?? '';
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    return;
  }
  throw new Error(
    'DATABASE_URL must be a direct postgres:// (or postgresql://) URL. ' +
      'A prisma+postgres:// Accelerate URL does not work with pgx/Prisma ' +
      'migrations here — copy the direct connection string from the ' +
      'Prisma Postgres console instead.',
  );
}

const prisma = new PrismaClient();

async function main() {
  assertDirectPostgresUrl();

  const envelope = seed as unknown as {
    entities: Record<string, Record<string, unknown>>;
  };
  await prisma.appState.upsert({
    where: { id: 1 },
    create: { id: 1, data: envelope as never },
    update: { data: envelope as never },
  });
  for (const [collection, records] of Object.entries(envelope.entities)) {
    for (const [id, raw] of Object.entries(records)) {
      // Tenant scope: explicit organizationId wins, a teams record
      // is its own organization, legacy records are team_1.
      const record = raw as Record<string, unknown>;
      const organizationId =
        (record.organizationId as string) ||
        (collection === 'teams' ? id : 'team_1');
      const data = { ...record, organizationId };
      await prisma.record.upsert({
        where: {
          organizationId_collection_id: { organizationId, collection, id },
        },
        create: { collection, id, organizationId, data: data as never },
        update: { organizationId, data: data as never },
      });
    }
  }

  const password =
    process.env.DEMO_USER_PASSWORD || DEMO_USER_PASSWORD_FALLBACK;
  await prisma.authUser.upsert({
    where: { email: DEMO_USER.email },
    create: {
      ...DEMO_USER,
      organizationId: 'team_1',
      passwordHash: hashPassword(password),
    },
    update: {
      name: DEMO_USER.name,
      organizationId: 'team_1',
      passwordHash: hashPassword(password),
    },
  });
  // Second seeded organization (Globex) admin, same demo password.
  await prisma.authUser.upsert({
    where: { email: 'admin@globex.example.com' },
    create: {
      id: 'user_2',
      email: 'admin@globex.example.com',
      name: 'Globex Admin',
      organizationId: 'team_2',
      passwordHash: hashPassword(password),
    },
    update: {
      name: 'Globex Admin',
      organizationId: 'team_2',
      passwordHash: hashPassword(password),
    },
  });

  console.log(
    'seeded',
    Object.keys(envelope.entities).length,
    'collections + demo auth user',
    DEMO_USER.email,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
