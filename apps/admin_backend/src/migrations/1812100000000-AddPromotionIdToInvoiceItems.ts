import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Issue #949 (S5, T1): per-line promotion traceability on `invoice_items`.
 *
 * The convenio report (#949 S1/S7) aggregates by
 * `(invoice_items.promotion_id, invoices.customer_id)`, but until now a
 * line only recorded its discount AMOUNT per origin
 * (`discount_origin->>'promotion'`) — never WHICH promotion produced it.
 * This migration adds the nullable `promotion_id` attribute; the POS sends
 * it per line (D5/D6), and rows that predate the column stay NULL (no
 * backfill, same rule as `discount_origin` in 1809620000000 and
 * `shift_id` in D-9: no origin is ever fabricated for history).
 *
 * - `invoice_items.promotion_id uuid NULL` — nullable, no default: absent
 *   key persists NULL, exactly matching the DTO contract
 *   (`CreateInvoiceItemDto.promotionId`, optional/nullable).
 * - The FK is COMPOSITE `(tenant_id, promotion_id) REFERENCES
 *   promotions (tenant_id, id)` — the repo's cross-tenant-proof pattern
 *   (see 1811800000000-CreatePromotionRedemptions, which added the required
 *   `uq_promotions_tenant_id` UNIQUE). A line can never point at another
 *   tenant's promotion. MATCH SIMPLE semantics: NULL promotion_id is never
 *   enforced, so legacy rows are untouched. NO ACTION is the default: the
 *   parent says never `ON DELETE SET NULL` on a composite FK carrying
 *   `tenant_id`, and DGI norms forbid destroying promotions a fiscal line
 *   references.
 * - `idx_invoice_items_tenant_promotion (tenant_id, promotion_id)
 *   WHERE promotion_id IS NOT NULL` — the report's grouping scan only
 *   touches attributed lines; the partial index keeps legacy NULL rows out
 *   of the index entirely.
 * - VERIFIED DEPENDENCY (fail-closed): the FK target is only legal with
 *   `uq_promotions_tenant_id` present (added by 1811800000000, which always
 *   runs before this migration). If it is missing, up() throws a NAMED
 *   error instead of guessing — this migration does not own that
 *   constraint, so it neither re-adds nor drops it.
 *
 * FORCE ROW LEVEL SECURITY bracket: `invoice_items` and `promotions` are
 * relforcerowsecurity = true and the migration role is their table OWNER,
 * so the tenant predicate evaluates to NULL with no app.tenant_id bound
 * (adding a nullable column alone touches no rows — 1809620000000 — but the
 * FK ADD CONSTRAINT validates the referencing rows, so the bracket is
 * lifted for the whole up()/down() body defensively). up() and down() lift
 * FORCE only for the tables that are actually FORCEd, record the lifted
 * subset and restore exactly that subset in a `finally`. Same bracket as
 * 1811800000000-CreatePromotionRedemptions.ts.
 *
 * up() is idempotent: `ADD COLUMN IF NOT EXISTS`, guarded
 * ADD CONSTRAINT / CREATE INDEX, and the unique-constraint verification
 * re-checks on every run — re-running converges instead of failing.
 * down() reverses only this migration's effect: index, FK, column, each
 * with `IF EXISTS`. Dropping the column discards only the promotion
 * attribution labels (the discount amounts themselves are untouched, and
 * DGI non-deletion rules apply to invoices, not to this provenance
 * attribute).
 */
const FK_CONSTRAINT = 'fk_invoice_items_promotion';
const PARTIAL_INDEX = 'idx_invoice_items_tenant_promotion';
const REQUIRED_PARENT_UNIQUE = 'uq_promotions_tenant_id';
const PARENT_RLS_TABLES = ['invoice_items', 'promotions'] as const;

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class AddPromotionIdToInvoiceItems1812100000000 implements MigrationInterface {
  name = 'AddPromotionIdToInvoiceItems1812100000000';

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

  private async assertParentCompositeUniqueExists(
    runner: QueryRunner,
  ): Promise<void> {
    const rows = (await runner.query(
      `SELECT 1
         FROM pg_constraint
        WHERE conname = $1
          AND conrelid = ('promotions'::regclass)::oid
          AND contype = 'u'`,
      [REQUIRED_PARENT_UNIQUE],
    )) as unknown[];

    if (rows.length === 0) {
      throw new Error(
        `MISSING_COMPOSITE_UNIQUE: promotions.${REQUIRED_PARENT_UNIQUE} ` +
          `is required by the composite tenant-scoped FK on ` +
          `invoice_items.promotion_id. It is added by ` +
          `1811800000000-CreatePromotionRedemptions; reconcile the schema ` +
          `deliberately before applying this migration.`,
      );
    }
  }

  private async addFkIfMissing(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = '${FK_CONSTRAINT}'
            AND conrelid = 'invoice_items'::regclass
        ) THEN
          ALTER TABLE invoice_items
            ADD CONSTRAINT ${quoteIdentifier(FK_CONSTRAINT)}
            FOREIGN KEY (tenant_id, promotion_id)
            REFERENCES promotions (tenant_id, id);
        END IF;
      END $$;
    `);
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const lifted: string[] = [];
    try {
      await this.liftForceRowLevelSecurity(queryRunner, lifted);

      // The FK target is only legal with the composite unique in place.
      // Verified BEFORE any DDL so a missing dependency is a clean named
      // error and not a half-applied migration.
      await this.assertParentCompositeUniqueExists(queryRunner);

      // Nullable, no default, no backfill: NULL = legacy/unattributed
      // (same no-backfill rule as discount_origin and shift_id).
      await queryRunner.query(`
        ALTER TABLE invoice_items
          ADD COLUMN IF NOT EXISTS promotion_id uuid NULL
      `);

      await this.addFkIfMissing(queryRunner);

      // Serves the convenio report's grouping scan; the partial predicate
      // keeps the (majority) NULL legacy rows out of the index.
      await queryRunner.query(`
        CREATE INDEX IF NOT EXISTS ${quoteIdentifier(PARTIAL_INDEX)}
        ON invoice_items (tenant_id, promotion_id)
        WHERE promotion_id IS NOT NULL
      `);
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const lifted: string[] = [];
    try {
      await this.liftForceRowLevelSecurity(queryRunner, lifted);

      await queryRunner.query(`
        DROP INDEX IF EXISTS ${quoteIdentifier(PARTIAL_INDEX)}
      `);
      await queryRunner.query(`
        ALTER TABLE invoice_items
          DROP CONSTRAINT IF EXISTS ${quoteIdentifier(FK_CONSTRAINT)}
      `);
      await queryRunner.query(`
        ALTER TABLE invoice_items
          DROP COLUMN IF EXISTS promotion_id
      `);
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }
  }
}
