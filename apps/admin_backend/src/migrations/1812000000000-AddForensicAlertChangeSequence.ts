import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Issue #489 (S1, S6, S10 — D1/D7): a durable, tenant-scoped alert cursor
 * for `forensic_alerts`.
 *
 * `forensic_alerts` has no `updated_at`, so the inbound alerts projection
 * could only be cursor'd by `created_at`. A timestamp is not a durable
 * identity: rows sharing one `created_at` are ambiguous, and a backfilled
 * alert inserted later with an OLDER `created_at` could never overtake the
 * cursor the terminal had already advanced past — it would be permanently
 * invisible (issue #489 S4). This migration therefore gives every alert an
 * assignment sequence:
 *
 * - `forensic_alerts.change_seq bigint` fed by the dedicated sequence
 *   `forensic_alerts_change_seq`, always through a BEFORE INSERT OR UPDATE
 *   trigger that OVERWRITES `NEW.change_seq` with `nextval(...)`. Every
 *   insert — including a later row with an older `created_at` — and every
 *   update (a `resolved_at` resolution) receives a strictly greater value,
 *   so backfilled and resolved alerts can never fall behind the cursor.
 * - Existing rows are backfilled BEFORE the column is constrained: the
 *   backfill only touches `change_seq IS NULL` rows, walking
 *   `(created_at ASC, id ASC)` so the pre-existing alerts receive their
 *   sequence values oldest-first; only then are the DEFAULT and NOT NULL
 *   applied. `nextval` inside the CTE feeds the values in that order.
 * - `idx_forensic_alerts_tenant_change_seq (tenant_id, change_seq)` serves
 *   the cursor pull's `tenant_id = ... AND change_seq > ... ORDER BY
 *   change_seq ASC` plan.
 *
 * FORCE ROW LEVEL SECURITY bracket: `forensic_alerts` is
 * relforcerowsecurity = true (1809310000000-EnforceChangeLogForensicRls) and
 * the migration role is its table OWNER, so no app.tenant_id is bound during
 * a migration and the tenant predicate evaluates to NULL — the backfill
 * UPDATE would match zero rows while FORCE is still set. up()/down() lift
 * FORCE only when the table is actually FORCEd, record it, and restore
 * exactly that subset in a `finally`; the lift runs INSIDE the try so a
 * throw mid-lift restores precisely what was lifted. Same bracket as
 * 1811900000000-AddMaxUsesPeriodToPromotions.
 *
 * up() is idempotent (D7): `CREATE SEQUENCE IF NOT EXISTS`,
 * `CREATE OR REPLACE FUNCTION`, `ADD COLUMN IF NOT EXISTS`,
 * `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER`, a NULL-only backfill, and
 * `CREATE INDEX IF NOT EXISTS` — re-running converges instead of failing.
 * down() reverses only this migration's effect: index, trigger, function,
 * column and sequence, each with `IF EXISTS`. Dropping the column discards
 * the cursor watermark only (it is re-derived from the sequence on the next
 * migration run); no alert row is ever deleted.
 */
const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class AddForensicAlertChangeSequence1812000000000 implements MigrationInterface {
  name = 'AddForensicAlertChangeSequence1812000000000';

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
    if (await this.isForceRowLevelSecurity(runner, 'forensic_alerts')) {
      await runner.query(
        `ALTER TABLE ${quoteIdentifier('forensic_alerts')} NO FORCE ROW LEVEL SECURITY`,
      );
      lifted.push('forensic_alerts');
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

      // The sequence is created first: the backfill's nextval() calls need it.
      await queryRunner.query(`
        CREATE SEQUENCE IF NOT EXISTS forensic_alerts_change_seq
      `);

      // Nullable bigint, no default yet: NULL = not yet assigned, so the
      // backfill below can find exactly the rows it must fill (D7).
      await queryRunner.query(`
        ALTER TABLE forensic_alerts
          ADD COLUMN IF NOT EXISTS change_seq bigint
      `);

      // Backfill the pre-existing rows BEFORE the column is constrained, in
      // (created_at, id) order so the oldest alerts receive the first
      // sequence values. The CTE is MATERIALIZED so nextval is evaluated
      // while the rows stream out of the ORDER BY — the assignment order is
      // the walk order. Idempotent: only NULL rows are touched, so a
      // converged database backfills nothing.
      await queryRunner.query(`
        WITH backfill AS MATERIALIZED (
          SELECT id, nextval('forensic_alerts_change_seq') AS change_seq
            FROM forensic_alerts
           WHERE change_seq IS NULL
           ORDER BY created_at ASC, id ASC
        )
        UPDATE forensic_alerts alert
           SET change_seq = backfill.change_seq
          FROM backfill
         WHERE alert.id = backfill.id
      `);

      // End state per D1: every write path now has a value and the column is
      // a NOT NULL DEFAULT nextval, matching the trigger's assignment.
      await queryRunner.query(`
        ALTER TABLE forensic_alerts
          ALTER COLUMN change_seq SET DEFAULT nextval('forensic_alerts_change_seq'),
          ALTER COLUMN change_seq SET NOT NULL
      `);

      // The trigger function is CREATE OR REPLACE'd (a plain CREATE would
      // fail on a converged database) and always overwrites NEW.change_seq,
      // so no write path — dashboard insert, terminal replay, resolution
      // UPDATE — can pin a stale or fabricated value (D1).
      await queryRunner.query(`
        CREATE OR REPLACE FUNCTION forensic_alerts_assign_change_seq()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
          NEW.change_seq := nextval('forensic_alerts_change_seq');
          RETURN NEW;
        END
        $$;
      `);

      // PostgreSQL has no CREATE TRIGGER IF NOT EXISTS: drop-then-create is
      // the idempotent form.
      await queryRunner.query(`
        DROP TRIGGER IF EXISTS forensic_alerts_assign_change_seq ON forensic_alerts
      `);
      await queryRunner.query(`
        CREATE TRIGGER forensic_alerts_assign_change_seq
        BEFORE INSERT OR UPDATE ON forensic_alerts
        FOR EACH ROW
        EXECUTE FUNCTION forensic_alerts_assign_change_seq()
      `);

      // Serves the cursor pull: tenant equality then the change_seq range
      // scan, ordered change_seq ASC.
      await queryRunner.query(`
        CREATE INDEX IF NOT EXISTS idx_forensic_alerts_tenant_change_seq
        ON forensic_alerts (tenant_id, change_seq)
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
        DROP INDEX IF EXISTS idx_forensic_alerts_tenant_change_seq
      `);
      await queryRunner.query(`
        DROP TRIGGER IF EXISTS forensic_alerts_assign_change_seq ON forensic_alerts
      `);
      await queryRunner.query(`
        DROP FUNCTION IF EXISTS forensic_alerts_assign_change_seq()
      `);
      await queryRunner.query(`
        ALTER TABLE forensic_alerts
          DROP COLUMN IF EXISTS change_seq
      `);
      await queryRunner.query(`
        DROP SEQUENCE IF EXISTS forensic_alerts_change_seq
      `);
    } finally {
      await this.restoreForceRowLevelSecurity(queryRunner, lifted);
    }
  }
}
