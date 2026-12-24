-- Per-tenant record ids.
-- Ids were globally unique (PK (collection, id)), so creating a
-- record with an id owned by another organization answered 409 —
-- an existence oracle for other tenants' ids. Widening the PK to
-- (organization_id, collection, id) lets each organization own its
-- own record under the same id; the create then succeeds (201)
-- exactly like a fresh id and never overwrites the other tenant.
-- The Go runtime converges the same schema on boot, so
-- migrate-first and Go-first installs meet. Idempotent: only fires
-- while the PK lacks the tenant column.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'records'::regclass AND contype = 'p'
      AND NOT ('organization_id' = ANY (
        SELECT attname FROM pg_attribute
        WHERE attrelid = 'records'::regclass AND attnum = ANY (conkey)
      ))
  ) THEN
    ALTER TABLE "records" DROP CONSTRAINT "records_pkey";
    ALTER TABLE "records"
      ADD PRIMARY KEY ("organization_id", "collection", "id");
  END IF;
END $$;
