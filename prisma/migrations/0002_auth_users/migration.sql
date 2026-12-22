-- Auth accounts (see model AuthUser in prisma/schema.prisma).
-- Identical to the table the Go auth store creates on first use, so
-- migrate-then-seed and Go-first-use converge on the same schema.
CREATE TABLE IF NOT EXISTS "auth_users" (
  "id" text NOT NULL,
  "email" text NOT NULL,
  "name" text NOT NULL,
  "password_hash" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "auth_users_email_key" ON "auth_users" ("email");
