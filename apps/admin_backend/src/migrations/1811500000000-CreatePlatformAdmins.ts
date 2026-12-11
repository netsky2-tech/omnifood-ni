import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * #1009 (Slice 1):
 * Creates the global `platform_admins` table for control-plane operator
 * identities (`PLATFORM_ADMIN`), completely isolated from tenant `users`
 * and tenant RLS.
 */
export class CreatePlatformAdmins1811500000000 implements MigrationInterface {
  name = 'CreatePlatformAdmins1811500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS platform_admins (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email varchar(255) NOT NULL,
        full_name varchar(255) NOT NULL,
        password_hash varchar(255) NOT NULL,
        role varchar(50) NOT NULL DEFAULT 'PLATFORM_ADMIN',
        is_active boolean NOT NULL DEFAULT true,
        security_version integer NOT NULL DEFAULT 1,
        refresh_token_hash varchar(255) NULL,
        refresh_token_family_id uuid NULL,
        last_login_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_platform_admins_role CHECK (role IN ('PLATFORM_ADMIN')),
        CONSTRAINT chk_platform_admins_security_version CHECK (security_version >= 1)
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_admins_email
      ON platform_admins (LOWER(email))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS uq_platform_admins_email`);
    await queryRunner.query(`DROP TABLE IF EXISTS platform_admins`);
  }
}
