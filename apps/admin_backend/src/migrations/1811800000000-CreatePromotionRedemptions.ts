import { type MigrationInterface, type QueryRunner } from 'typeorm';
import { resolveTenantRlsPredicate } from '../core/database/tenant-rls-policy';

/**
 * Issue #1136 (S4/S5): per-invoice promotion redemption ledger.
 *
 * `promotion_redemptions` records WHICH invoice consumed WHICH promotion
 * (#947/#1132 kept only the aggregate `used_count`). It is the source of
 * truth for promotion usage; `promotions.used_count` stays as the POS
 * materialized mirror.
 *
 * Schema contract (issue #1136, verbatim "como mínimo"):
 *   - id, tenant_id (FK + RLS), promotion_id (FK), invoice_id (FK),
 *     source_device_id, source_sequence, idempotency_key, created_at
 *   - UNIQUE (tenant_id, invoice_id, promotion_id)
 *   - UNIQUE (tenant_id, idempotency_key, promotion_id)
 *
 * Both parent FKs are COMPOSITE `(tenant_id, id)` — the repo's preferred
 * cross-tenant-proof pattern (see 1809960000000-CreateCountSessions.ts) — so
 * a redemption can never point at another tenant's promotion or invoice. That
 * requires `UNIQUE (tenant_id, id)` on `promotions` and `invoices`, added here
 * idempotently (neither table had it). They are NOT dropped on down() only if
 * a later migration starts depending on them — down() drops them together
 * with the table because this migration is the only producer.
 *
 * Append-only ledger: only SELECT and INSERT policies exist (`direct:SI` in
 * scripts/schema-rls-coverage-manifest.txt), matching the DGI never-destroy
 * rule that already forbids invoice deletion: a redemption row is written
 * once and never mutated or removed.
 *
 * FORCE ROW LEVEL SECURITY bracket: `promotions` and `invoices` are
 * relforcerowsecurity = true and the migration role is their table OWNER, so
 * the tenant predicate evaluates to NULL with no app.tenant_id bound. up() and
 * down() lift FORCE only for the parents that are actually FORCEd, record the
 * lifted subset and restore exactly that subset in a `finally`. Same bracket
 * as 1811700000000-AddMaxUsesToPromotions.ts and
 * 1810100000000-AddConvenioScopeToPromotions.ts.
 */
const PARENT_RLS_TABLES = ['promotions', 'invoices'] as const;

const REDEMPTION_RLS_TABLE = {
  name: 'promotion_redemptions',
  commands: ['select', 'insert'] as const,
};

type PolicyCommand = 'select' | 'insert' | 'update' | 'delete';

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
    case 'update':
      return `FOR UPDATE\n      USING (${tenantPredicate})\n      WITH CHECK (${tenantPredicate})`;
    case 'delete':
      return `FOR DELETE\n      USING (${tenantPredicate})`;
  }
}

export class CreatePromotionRedemptions1811800000000 implements MigrationInterface {
  name = 'CreatePromotionRedemptions1811800000000';

  private async isForceRowLevelSecurity(
    runner: QueryRunner,
    table: string,
  ): Promise<boolean> {
    const rows = (await runner.query(
      `SELECT c.relforcerowsecurity AS forced
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema()
          AND c.relname = $1`,
      [table],
    )) as Array<{ forced: boolean }>;

    return rows.length > 0 && rows[0].forced === true;
  }

  private async liftForceRowLevelSecurity(
    runner: QueryRunner,
    lifted: string[],
  ): Promise<void> {
    for (const table of PARENT_RLS_TABLES) {
      if (await this.isForceRowLevelSecurity(runner, table)) {
        await runner.query(
          `ALTER TABLE ${quoteIdentifier(table)} NO FORCE ROW LEVEL SECURITY`,
        );
        lifted.push(table);
      }
    }
  }

  private async restoreForceRowLevelSecurity(
    runner: QueryRunner,
    lifted: readonly string[],
  ): Promise<void> {
    for (const table of lifted) {
      await runner.query(
        `ALTER TABLE ${quoteIdentifier(table)} FORCE ROW LEVEL SECURITY`,
      );
    }
  }

  private async addCompositeUniqueIfMissing(
    runner: QueryRunner,
    table: string,
    constraint: string,
  ): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = '${constraint}'
            AND conrelid = '${table}'::regclass
        ) THEN
          ALTER TABLE ${quoteIdentifier(table)}
            ADD CONSTRAINT ${quoteIdentifier(constraint)} UNIQUE (tenant_id, id);
        END IF;
      END $$;
    `);
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const lifted: string[] = [];
    try {
      await this.liftForceRowLevelSecurity(queryRunner, lifted);

      // Composite (tenant_id, id) targets for the redemption FKs. Idempotent:
      // a re-run against an already-converged database is a clean no-op.
      await this.addCompositeUniqueIfMissing(
        queryRunner,
        'promotions',
        'uq_promotions_tenant_id',
      );
      await this.addCompositeUniqueIfMissing(
        queryRunner,
        'invoices',
        'uq_invoices_tenant_id',
      );

      // Column widths are deliberately UNBOUNDED on the three sync-identity
      // columns: they mirror the sync receipt (`inventory_sync_receipts`:
      // `source_device_id varchar`, `idempotency_key varchar`,
      // `source_sequence varchar`, 1766000000000) and the DTO only validates
      // `@IsString()`. A narrower column here would make a long key/device
      // abort this INSERT (and the whole SERIALIZABLE transaction) for a sale
      // that the receipt itself accepts — a retryable rejection of a sale
      // that already synced (verifier blocker of #1136, item 3).
      // `source_sequence` stays bigint: the DTO validates `@IsNumber()`, and
      // the sequence is a POS counter that never approaches the bigint range.
      await queryRunner.query(`
        CREATE TABLE IF NOT EXISTS promotion_redemptions (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
          promotion_id uuid NOT NULL,
          invoice_id uuid NOT NULL,
          source_device_id varchar NULL,
          source_sequence bigint NULL,
          idempotency_key varchar NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT fk_promotion_redemptions_promotion
            FOREIGN KEY (tenant_id, promotion_id)
            REFERENCES promotions (tenant_id, id),
          CONSTRAINT fk_promotion_redemptions_invoice
            FOREIGN KEY (tenant_id, invoice_id)
            REFERENCES invoices (tenant_id, id),
          CONSTRAINT uq_promotion_redemptions_tenant_invoice_promotion
            UNIQUE (tenant_id, invoice_id, promotion_id),
          CONSTRAINT uq_promotion_redemptions_tenant_idempotency_promotion
            UNIQUE (tenant_id, idempotency_key, promotion_id)
        )
      `);

      // Window consumption (COUNT(*) per promotion since window start) and
      // the redemption reports of issue #1136 (S10).
      await queryRunner.query(`
        CREATE INDEX IF NOT EXISTS idx_promotion_redemptions_tenant_promotion_created
          ON promotion_redemptions (tenant_id, promotion_id, created_at)
      `);
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }

    const tableId = quoteIdentifier(REDEMPTION_RLS_TABLE.name);
    await queryRunner.query(`ALTER TABLE ${tableId} ENABLE ROW LEVEL SECURITY`);
    await queryRunner.query(`ALTER TABLE ${tableId} FORCE ROW LEVEL SECURITY`);

    const tenantPredicate = await resolveTenantRlsPredicate(
      queryRunner,
      REDEMPTION_RLS_TABLE.name,
    );

    for (const command of REDEMPTION_RLS_TABLE.commands) {
      const policyName = `${REDEMPTION_RLS_TABLE.name}_tenant_${command}`;
      await queryRunner.query(
        `DROP POLICY IF EXISTS ${quoteIdentifier(policyName)} ON ${tableId}`,
      );
      await queryRunner.query(`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = current_schema()
              AND tablename = '${REDEMPTION_RLS_TABLE.name}'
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
    const tableId = quoteIdentifier(REDEMPTION_RLS_TABLE.name);
    for (const command of REDEMPTION_RLS_TABLE.commands) {
      await queryRunner.query(
        `DROP POLICY IF EXISTS ${quoteIdentifier(`${REDEMPTION_RLS_TABLE.name}_tenant_${command}`)} ON ${tableId}`,
      );
    }

    const lifted: string[] = [];
    try {
      await this.liftForceRowLevelSecurity(queryRunner, lifted);

      // The ledger rows are lost with the table (as with any down() of a
      // created table); promotion and invoice rows are never touched.
      await queryRunner.query(`DROP TABLE IF EXISTS promotion_redemptions`);

      await queryRunner.query(`
        ALTER TABLE promotions
          DROP CONSTRAINT IF EXISTS uq_promotions_tenant_id
      `);
      await queryRunner.query(`
        ALTER TABLE invoices
          DROP CONSTRAINT IF EXISTS uq_invoices_tenant_id
      `);
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }
  }
}
