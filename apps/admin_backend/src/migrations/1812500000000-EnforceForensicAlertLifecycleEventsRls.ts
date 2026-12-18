import { MigrationInterface, QueryRunner } from 'typeorm';
import { resolveTenantRlsPredicate } from '../core/database/tenant-rls-policy';

/**
 * Forces append-only tenant row-level security on
 * `forensic_alert_lifecycle_events` (issue #492, T4/S5/S6).
 *
 * Classification in `scripts/schema-rls-coverage-manifest.txt`:
 * `forensic_alert_lifecycle_events|direct:SI` (SELECT + INSERT only; rows are
 * immutable history events).
 */
type PolicyCommand = 'select' | 'insert';

const TABLE_NAME = 'forensic_alert_lifecycle_events';
const COMMANDS: readonly PolicyCommand[] = ['select', 'insert'];

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class EnforceForensicAlertLifecycleEventsRls1812500000000 implements MigrationInterface {
  name = 'EnforceForensicAlertLifecycleEventsRls1812500000000';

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
    }
  }

  public async up(runner: QueryRunner): Promise<void> {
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

  public async down(runner: QueryRunner): Promise<void> {
    const tableId = quoteIdentifier(TABLE_NAME);

    for (const command of COMMANDS) {
      await runner.query(
        `DROP POLICY IF EXISTS ${quoteIdentifier(this.policyName(command))} ON ${tableId}`,
      );
    }

    await runner.query(`ALTER TABLE ${tableId} NO FORCE ROW LEVEL SECURITY`);
  }
}
