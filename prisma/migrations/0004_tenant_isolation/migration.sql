-- Tenant (organization) isolation.
-- Every record and auth user belongs to exactly one organization.
-- Legacy rows belong to the default organization 'team_1' (the
-- seeded demo account's organization), except a teams record,
-- which is its own organization. The Go runtime converges the
-- same schema on boot, so migrate-first and Go-first installs meet.
ALTER TABLE "records" ADD COLUMN IF NOT EXISTS "organization_id" text NOT NULL DEFAULT 'team_1';
UPDATE "records"
SET "organization_id" = COALESCE(NULLIF("data"->>'organizationId', ''),
  CASE WHEN "collection" = 'teams' THEN "id" ELSE 'team_1' END)
WHERE "organization_id" IS DISTINCT FROM COALESCE(NULLIF("data"->>'organizationId', ''),
  CASE WHEN "collection" = 'teams' THEN "id" ELSE 'team_1' END);
CREATE INDEX IF NOT EXISTS "records_org_collection_idx"
  ON "records" ("organization_id", "collection", "id");
CREATE INDEX IF NOT EXISTS "records_org_collection_status_idx"
  ON "records" ("organization_id", "collection", (("data" ->> 'status')));

ALTER TABLE "auth_users" ADD COLUMN IF NOT EXISTS "organization_id" text NOT NULL DEFAULT 'team_1';
CREATE INDEX IF NOT EXISTS "auth_users_organization_idx"
  ON "auth_users" ("organization_id");
