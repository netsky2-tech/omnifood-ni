import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the tenant-scoped `vat_exoneration_campaigns` table for scheduled
 * temporary VAT exoneration campaigns (MHCP–INTUR–DGI, issue #1042 D1).
 *
 * RLS enablement and per-command policies are applied in the companion
 * migration `1812800000000-EnforceVatExonerationCampaignsRls`.
 */
export class CreateVatExonerationCampaigns1812700000000 implements MigrationInterface {
  name = 'CreateVatExonerationCampaigns1812700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "vat_exoneration_campaigns" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "acuerdo_ministerial" varchar(200) NOT NULL,
        "starts_at" timestamptz NOT NULL,
        "ends_at" timestamptz NOT NULL,
        "vet_enrollment_confirmed" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_by_user_id" uuid NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_vat_exoneration_campaigns" PRIMARY KEY ("id"),
        CONSTRAINT "fk_vat_exoneration_campaigns_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE,
        CONSTRAINT "chk_vat_exoneration_campaigns_window" CHECK ("ends_at" > "starts_at"),
        CONSTRAINT "chk_vat_exoneration_campaigns_acuerdo_nonempty" CHECK (length(btrim("acuerdo_ministerial")) > 0)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_vat_exoneration_campaigns_tenant_active_window"
      ON "vat_exoneration_campaigns" ("tenant_id", "is_active", "starts_at", "ends_at")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_vat_exoneration_campaigns_tenant_active_window"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "vat_exoneration_campaigns"`);
  }
}
