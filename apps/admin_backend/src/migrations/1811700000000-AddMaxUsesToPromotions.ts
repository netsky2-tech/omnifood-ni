import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Issue #947: cupo máximo de usos (`max_uses`) para `promotions`.
 *
 * Adds the cap column the usage limit needs:
 * - `max_uses`: nullable integer. NULL = unlimited — the pre-#947 behaviour
 *   is preserved for every existing row without a backfill and without a
 *   NOT NULL default, because a cap is only meaningful when the owner sets
 *   one. The counter it caps (`used_count`, added by 1810100000000) already
 *   exists.
 *
 * FORCE ROW LEVEL SECURITY bracket: `promotions` is relforcerowsecurity =
 * true and the migration role is its table OWNER, so no app.tenant_id is
 * bound during a migration and the tenant predicate evaluates to NULL. up()
 * therefore issues `NO FORCE ROW LEVEL SECURITY` only if the table is
 * actually FORCEd, records it after the lift, and restores FORCE for
 * precisely that lifted subset in a `finally`. The lift runs INSIDE the try,
 * so a throw — mid-lift included — restores exactly the subset lifted so
 * far. Same bracket as 1810100000000-AddConvenioScopeToPromotions.ts.
 *
 * up() is idempotent (`ADD COLUMN IF NOT EXISTS`), so a re-run against an
 * already-converged database is a clean no-op. down() reverses only this
 * migration's effect: dropping the column loses the configured caps (the
 * promotion rows themselves are never deleted or rewritten — promotions are
 * configuration, and the DGI never-destroy rule is about invoices; but the
 * lossiness is documented here, as in the convenio scope migration).
 */
const RLS_TABLES = ['promotions'] as const;

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class AddMaxUsesToPromotions1811700000000 implements MigrationInterface {
  name = 'AddMaxUsesToPromotions1811700000000';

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

      // Nullable integer, no default: NULL = unlimited, so every existing
      // promotion row keeps its pre-#947 unlimited behaviour.
      await queryRunner.query(`
        ALTER TABLE promotions
          ADD COLUMN IF NOT EXISTS max_uses integer NULL
      `);
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const lifted: string[] = [];
    try {
      await this.liftForceRowLevelSecurity(queryRunner, lifted);

      // The configured caps are lost here (the column carries them); the
      // promotion ROWS themselves are never deleted or deactivated.
      await queryRunner.query(`
        ALTER TABLE promotions
          DROP COLUMN IF EXISTS max_uses
      `);
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }
  }
}
