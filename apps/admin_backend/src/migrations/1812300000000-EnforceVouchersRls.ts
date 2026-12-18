import { MigrationInterface, QueryRunner } from 'typeorm';
import { resolveTenantRlsPredicate } from '../core/database/tenant-rls-policy';

/**
 * Forces tenant row level security on the three voucher engine tables
 * (issue #924, D6 — the policies live here, never in
 * 1812200000000-CreateVouchers, mirroring the promotions split of
 * 1809300000000-EnforcePromotionsRls).
 *
 * Command sets follow the repo's classification classes
 * (scripts/schema-rls-coverage-manifest.txt):
 *
 * - `voucher_templates` → direct:SIUD: ordinary CRUD lifecycle (D11
 *   dashboard template CRUD).
 * - `vouchers` → direct:SIU: status transitions mutate rows in place
 *   (ACTIVE → RESERVED → REDEEMED/EXPIRED/VOID, D5 reservation TTL); there
 *   is no delete path — void is a status, never a removed row.
 * - `voucher_transactions` → direct:SI: append-only ledger (S9/S15), the
 *   same class as `promotion_redemptions`; rows are written once and never
 *   mutated or removed.
 *
 * - ENABLE + FORCE RLS so neither the application role nor the table owner
 *   can bypass tenant isolation.
 * - One policy per command named `{table}_tenant_{command}`, following the
 *   existing project convention; the predicate is resolved through the
 *   shared type-aware resolver `resolveTenantRlsPredicate` — one resolution
 *   per table, never shared across tables (the tenant_id column can sit at
 *   a different point of the varchar → uuid rebind history).
 * - up() is idempotent for the scenario-2 partial-ledger replay:
 *   deterministic policy names with DROP POLICY IF EXISTS before the
 *   catalog-guarded CREATE POLICY; ENABLE/FORCE are already idempotent.
 * - down() reverses only this migration's effect: it drops exactly the
 *   nine policies created here and removes FORCE while leaving ENABLE in
 *   place. It never drops tables, truncates, or deletes rows.
 */
type PolicyCommand = 'select' | 'insert' | 'update' | 'delete';

const TABLE_COMMANDS: ReadonlyArray<{
  table: 'voucher_templates' | 'vouchers' | 'voucher_transactions';
  commands: readonly PolicyCommand[];
}> = [
  {
    table: 'voucher_templates',
    commands: ['select', 'insert', 'update', 'delete'],
  },
  { table: 'vouchers', commands: ['select', 'insert', 'update'] },
  { table: 'voucher_transactions', commands: ['select', 'insert'] },
];

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class EnforceVouchersRls1812300000000 implements MigrationInterface {
  name = 'EnforceVouchersRls1812300000000';

  private policyName(table: string, command: string): string {
    return `${table}_tenant_${command}`;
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
    for (const { table, commands } of TABLE_COMMANDS) {
      const tableId = quoteIdentifier(table);

      await runner.query(`ALTER TABLE ${tableId} ENABLE ROW LEVEL SECURITY`);
      await runner.query(`ALTER TABLE ${tableId} FORCE ROW LEVEL SECURITY`);

      // One resolution for the table, never one shared across tables.
      const tenantPredicate = await resolveTenantRlsPredicate(runner, table);

      for (const command of commands) {
        const policyName = this.policyName(table, command);
        await runner.query(
          `DROP POLICY IF EXISTS ${quoteIdentifier(policyName)} ON ${tableId}`,
        );
        // PostgreSQL has no `CREATE POLICY IF NOT EXISTS`, so guard on the catalog.
        await runner.query(
          `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = current_schema()
          AND tablename = '${table}'
          AND policyname = '${policyName}'
      ) THEN
        CREATE POLICY ${quoteIdentifier(policyName)} ON ${tableId}
      ${this.policyExpression(command, tenantPredicate)};
      END IF;
      END $$;`,
        );
      }
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    for (const { table, commands } of TABLE_COMMANDS) {
      const tableId = quoteIdentifier(table);

      for (const command of commands) {
        await runner.query(
          `DROP POLICY IF EXISTS ${quoteIdentifier(this.policyName(table, command))} ON ${tableId}`,
        );
      }

      // Keep RLS enabled; only remove the FORCE applied by this migration.
      await runner.query(`ALTER TABLE ${tableId} NO FORCE ROW LEVEL SECURITY`);
    }
  }
}
