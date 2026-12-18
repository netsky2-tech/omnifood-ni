import { type MigrationInterface, type QueryRunner } from 'typeorm';
import { resolveTenantRlsPredicate } from '../core/database/tenant-rls-policy';

/**
 * Issue #948 (D8, T3): append-only audit table for online promotion/convenio
 * code validation attempts (`POST /promotions/validate`).
 *
 * Every business validation attempt (both `valid` and `rejected`) writes one
 * row inside the same tenant-bound transaction. Auth/capability/malformed-body
 * rejections (401/403/400) never open a tenant transaction and write no row.
 *
 * Append-only ledger: RLS is ENABLED + FORCED with SELECT and INSERT policies
 * only (`promotion_code_validations|direct:SI` in
 * `scripts/schema-rls-coverage-manifest.txt`).
 */
const VALIDATION_RLS_TABLE = {
  name: 'promotion_code_validations',
  commands: ['select', 'insert'] as const,
};

type PolicyCommand = 'select' | 'insert';

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

function policyExpression(
  command: PolicyCommand,
  tenantPredicate: string,
): string {
  switch (command) {
    case 'select':
      return `FOR SELECT\n      USING (${tenantPredicate})`;
    case 'insert':
      return `FOR INSERT\n      WITH CHECK (${tenantPredicate})`;
  }
}

export class CreatePromotionCodeValidations1812600000000 implements MigrationInterface {
  name = 'CreatePromotionCodeValidations1812600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS promotion_code_validations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        code varchar(128) NOT NULL,
        customer_id uuid NULL,
        outcome varchar(16) NOT NULL,
        reason_code varchar(64) NULL,
        actor_user_id uuid NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_promotion_code_validations_outcome
          CHECK (outcome IN ('valid', 'rejected')),
        CONSTRAINT chk_promotion_code_validations_outcome_reason
          CHECK (
            (outcome = 'valid' AND reason_code IS NULL)
            OR (outcome = 'rejected' AND reason_code IS NOT NULL)
          )
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_promotion_code_validations_tenant_created
        ON promotion_code_validations (tenant_id, created_at DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_promotion_code_validations_tenant_code_created
        ON promotion_code_validations (tenant_id, code, created_at DESC)
    `);

    const tableId = quoteIdentifier(VALIDATION_RLS_TABLE.name);
    await queryRunner.query(`ALTER TABLE ${tableId} ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE ${tableId} FORCE ROW LEVEL SECURITY`);

    const tenantPredicate = await resolveTenantRlsPredicate(
      queryRunner,
      VALIDATION_RLS_TABLE.name,
    );

    for (const command of VALIDATION_RLS_TABLE.commands) {
      const policyName = `${VALIDATION_RLS_TABLE.name}_tenant_${command}`;
      await queryRunner.query(
        `DROP POLICY IF EXISTS ${quoteIdentifier(policyName)} ON ${tableId}`,
      );
      await queryRunner.query(`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = current_schema()
              AND tablename = '${VALIDATION_RLS_TABLE.name}'
              AND policyname = '${policyName}'
          ) THEN
            CREATE POLICY ${quoteIdentifier(policyName)} ON ${tableId}
            ${policyExpression(command, tenantPredicate)};
          END IF;
        END $$;
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const tableId = quoteIdentifier(VALIDATION_RLS_TABLE.name);
    for (const command of VALIDATION_RLS_TABLE.commands) {
      await queryRunner.query(
        `DROP POLICY IF EXISTS ${quoteIdentifier(`${VALIDATION_RLS_TABLE.name}_tenant_${command}`)} ON ${tableId}`,
      );
    }
    await queryRunner.query(`DROP TABLE IF EXISTS promotion_code_validations`);
  }
}
