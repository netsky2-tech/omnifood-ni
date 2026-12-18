import { MigrationInterface, QueryRunner } from 'typeorm';
import { resolveTenantRlsPredicate } from '../core/database/tenant-rls-policy';

type PolicyCommand = 'select' | 'insert' | 'update' | 'delete';

const TABLE_NAME = 'vat_exoneration_campaigns';
const COMMANDS: readonly PolicyCommand[] = [
  'select',
  'insert',
  'update',
  'delete',
];

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

/**
 * Forces tenant row-level security on `vat_exoneration_campaigns` (#1042, D1).
 */
export class EnforceVatExonerationCampaignsRls1812800000000 implements MigrationInterface {
  name = 'EnforceVatExonerationCampaignsRls1812800000000';

  private policyName(command: PolicyCommand): string {
    return `${TABLE_NAME}_tenant_${command}`;
  }

  private policyExpression(
    command: PolicyCommand,
    tenantPredicate: string,
  ): string {
    switch (command) {
      case 'select':
        return `FOR SELECT
      USING (${tenantPredicate})`;
      case 'insert':
        return `FOR INSERT
      WITH CHECK (${tenantPredicate})`;
      case 'update':
        return `FOR UPDATE
      USING (${tenantPredicate})
      WITH CHECK (${tenantPredicate})`;
      case 'delete':
        return `FOR DELETE
      USING (${tenantPredicate})`;
    }
  }

  async up(runner: QueryRunner): Promise<void> {
    const tableId = quoteIdentifier(TABLE_NAME);

    await runner.query(`ALTER TABLE ${tableId} ENABLE ROW LEVEL SECURITY`);
    await runner.query(`ALTER TABLE ${tableId} FORCE ROW LEVEL SECURITY`);

    const tenantPredicate = await resolveTenantRlsPredicate(runner, TABLE_NAME);

    for (const command of COMMANDS) {
      const policyName = this.policyName(command);
      await runner.query(
        `DROP POLICY IF EXISTS ${quoteIdentifier(policyName)} ON ${tableId}`,
      );
      await runner.query(
        `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = current_schema()
          AND tablename = '${TABLE_NAME}'
          AND policyname = '${policyName}'
      ) THEN
        CREATE POLICY ${quoteIdentifier(policyName)} ON ${tableId}
          ${this.policyExpression(command, tenantPredicate)};
      END IF;
    END $$;`,
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    const tableId = quoteIdentifier(TABLE_NAME);
    for (const command of COMMANDS) {
      await runner.query(
        `DROP POLICY IF EXISTS ${quoteIdentifier(this.policyName(command))} ON ${tableId}`,
      );
    }
    await runner.query(`ALTER TABLE ${tableId} NO FORCE ROW LEVEL SECURITY`);
  }
}
