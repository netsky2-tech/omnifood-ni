import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Issue #1136 (S8, T3): cupo por período para `promotions`.
 *
 * Adds the window columns the period cap needs:
 * - `max_uses_period`: nullable varchar(8). NULL = the accumulated #947 cap
 *   (D3 of the feature doc: no existing promotion changes semantics);
 *   'day' / 'month' = the cap counts redemptions INSIDE the current calendar
 *   window (evaluated in Managua local time, the fiscal timezone of the
 *   platform). The named CHECK constraint keeps any other value out of the
 *   table — a value the gate would silently fail to understand must never be
 *   storable.
 * - `max_uses_window_started_at`: nullable timestamptz. NULL = the calendar
 *   window itself; an explicit renewal (S8: "renovación explícita") sets it
 *   to now() and moves the effective window start forward.
 *
 * FORCE ROW LEVEL SECURITY bracket: `promotions` is relforcerowsecurity =
 * true and the migration role is its table OWNER, so no app.tenant_id is
 * bound during a migration and the tenant predicate evaluates to NULL. up()
 * therefore issues `NO FORCE ROW LEVEL SECURITY` only if the table is
 * actually FORCEd, records it after the lift, and restores FORCE for
 * precisely that lifted subset in a `finally`. The lift runs INSIDE the try,
 * so a throw — mid-lift included — restores exactly the subset lifted so
 * far. Same bracket as 1811700000000-AddMaxUsesToPromotions.ts.
 *
 * up() is idempotent (`ADD COLUMN IF NOT EXISTS`; the CHECK is re-added
 * behind a pg_constraint lookup, because constraints are database-wide and
 * have no `IF NOT EXISTS`). down() reverses only this migration's effect:
 * dropping the columns loses the configured windows (the promotion rows
 * themselves are never deleted or rewritten — promotions are configuration,
 * and the DGI never-destroy rule is about invoices; but the lossiness is
 * documented here, as in the convenio scope migration).
 */
const RLS_TABLES = ['promotions'] as const;

const CHECK_CONSTRAINT = 'chk_promotions_max_uses_period_values';

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class AddMaxUsesPeriodToPromotions1811900000000 implements MigrationInterface {
  name = 'AddMaxUsesPeriodToPromotions1811900000000';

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
    for (const table of RLS_TABLES) {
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

  public async up(queryRunner: QueryRunner): Promise<void> {
    const lifted: string[] = [];
    try {
      await this.liftForceRowLevelSecurity(queryRunner, lifted);

      // Nullable varchar(8), no default: NULL = the accumulated cap of
      // #947/#1132, so every existing promotion row keeps its current
      // semantics without a backfill (D3).
      await queryRunner.query(`
        ALTER TABLE promotions
          ADD COLUMN IF NOT EXISTS max_uses_period varchar(8) NULL,
          ADD COLUMN IF NOT EXISTS max_uses_window_started_at timestamptz NULL
      `);

      // The named CHECK is re-created behind a pg_constraint lookup:
      // constraints are database-wide, so plain re-application would throw
      // `constraint already exists` on a converged database.
      const existing = (await queryRunner.query(
        `SELECT count(*)::int AS n
           FROM pg_constraint
          WHERE conname = $1
            AND conrelid = ('promotions'::regclass)::oid`,
        [CHECK_CONSTRAINT],
      )) as Array<{ n: number | string }>;
      if (Number(existing[0]?.n ?? 0) === 0) {
        await queryRunner.query(`
          ALTER TABLE promotions
            ADD CONSTRAINT ${CHECK_CONSTRAINT}
            CHECK (max_uses_period IS NULL OR max_uses_period IN ('day','month'))
        `);
      }
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const lifted: string[] = [];
    try {
      await this.liftForceRowLevelSecurity(queryRunner, lifted);

      // The configured windows are lost here (the columns carry them); the
      // promotion ROWS themselves are never deleted or deactivated.
      await queryRunner.query(`
        ALTER TABLE promotions
          DROP CONSTRAINT IF EXISTS ${CHECK_CONSTRAINT},
          DROP COLUMN IF EXISTS max_uses_period,
          DROP COLUMN IF EXISTS max_uses_window_started_at
      `);
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }
  }
}
