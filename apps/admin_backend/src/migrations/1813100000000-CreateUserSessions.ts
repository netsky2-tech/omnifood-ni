import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates `user_sessions` to support multiple concurrent refresh-token
 * families per user (multi-device / multi-window / POS + dashboard) without
 * cross-session eviction, plus zero-downtime backfill from the legacy
 * single-session columns on `users`.
 */
export class CreateUserSessions1813100000000 implements MigrationInterface {
  name = 'CreateUserSessions1813100000000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "user_sessions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "family_id" uuid NOT NULL,
        "hashed_refresh_token" character varying NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "revoked_at" TIMESTAMP WITH TIME ZONE,
        "last_used_at" TIMESTAMP WITH TIME ZONE,
        "user_agent" character varying(512),
        "ip_address" character varying(64),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_sessions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_user_sessions_family_id" UNIQUE ("family_id"),
        CONSTRAINT "FK_user_sessions_tenant_id" FOREIGN KEY ("tenant_id")
          REFERENCES "tenants"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_sessions_user_id" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);

    await runner.query(`
      CREATE INDEX IF NOT EXISTS "idx_user_sessions_tenant_user"
      ON "user_sessions" ("tenant_id", "user_id")
    `);

    await runner.query(`
      CREATE INDEX IF NOT EXISTS "idx_user_sessions_user_revoked"
      ON "user_sessions" ("user_id", "revoked_at")
    `);

    // Zero-downtime backfill of currently active legacy sessions so existing
    // logged-in users keep their sessions across the rollout.
    await runner.query(`
      INSERT INTO "user_sessions" (
        "tenant_id",
        "user_id",
        "family_id",
        "hashed_refresh_token",
        "expires_at",
        "last_used_at"
      )
      SELECT
        "tenant_id",
        "id",
        "refresh_token_family_id",
        "hashed_refresh_token",
        NOW() + INTERVAL '7 days',
        NOW()
      FROM "users"
      WHERE "hashed_refresh_token" IS NOT NULL
        AND "refresh_token_family_id" IS NOT NULL
        AND "refresh_token_revoked_at" IS NULL
      ON CONFLICT ("family_id") DO NOTHING
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE IF EXISTS "user_sessions"`);
  }
}
