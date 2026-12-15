import type { QueryRunner } from 'typeorm';
import { AddMaxUsesPeriodToPromotions1811900000000 } from './1811900000000-AddMaxUsesPeriodToPromotions';

/**
 * Issue #1136 (S8, T3): the `promotions.max_uses_period` +
 * `max_uses_window_started_at` migration.
 *
 * Unit-level shape contract (the migration's own SQL, mocked runner — the
 * real PostgreSQL behaviour is exercised by
 * 1811900000000-AddMaxUsesPeriodToPromotions.db.spec.ts and by every db e2e
 * suite that builds the full migration set):
 *
 * - up() adds BOTH columns IDEMPOTENTLY (`IF NOT EXISTS`) as NULLABLE: NULL
 *   period = the accumulated #947 cap (D3) and NULL window start = the
 *   calendar window itself, so no backfill and no NOT NULL default.
 * - the named CHECK constraint restricts `max_uses_period` to
 *   ('day','month') / NULL and is added ONLY after a pg_constraint lookup
 *   (constraints are database-wide, so `IF NOT EXISTS` does not exist for
 *   them — same guard pattern as 1809170000000-ExplicitChangeLogActor).
 * - up()/down() keep the FORCE-RLS lift/restore bracket used by
 *   1810100000000 and 1811700000000: `promotions` is relforcerowsecurity =
 *   true and the migration role is its owner, so the column change runs
 *   between `NO FORCE ROW LEVEL SECURITY` and the matching
 *   `FORCE ROW LEVEL SECURITY`, restoring exactly the subset lifted.
 * - down() reverses ONLY this migration's effect: the two columns and the
 *   named CHECK constraint.
 */
describe('AddMaxUsesPeriodToPromotions1811900000000', () => {
  type RecordedQuery = { sql: string; params?: unknown[] };

  function makeRunner(
    options: { promotionsForced?: boolean; checkExists?: boolean } = {},
  ) {
    const recorded: RecordedQuery[] = [];
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      recorded.push({ sql, params });
      if (sql.includes('relforcerowsecurity')) {
        return [{ forced: options.promotionsForced ?? true }];
      }
      if (sql.includes('pg_constraint')) {
        return [{ n: options.checkExists ? 1 : 0 }];
      }
      return [];
    });
    return { runner: { query } as unknown as QueryRunner, recorded };
  }

  it('adds both columns as nullable idempotently on up', async () => {
    const { runner, recorded } = makeRunner();
    await new AddMaxUsesPeriodToPromotions1811900000000().up(runner);
    expect(
      recorded.some(({ sql }) =>
        sql.includes(
          'ADD COLUMN IF NOT EXISTS max_uses_period varchar(8) NULL',
        ),
      ),
    ).toBe(true);
    expect(
      recorded.some(({ sql }) =>
        sql.includes(
          'ADD COLUMN IF NOT EXISTS max_uses_window_started_at timestamptz NULL',
        ),
      ),
    ).toBe(true);
  });

  it('adds the named CHECK constraint guarded by a pg_constraint lookup (up)', async () => {
    const { runner, recorded } = makeRunner();
    await new AddMaxUsesPeriodToPromotions1811900000000().up(runner);
    const lookupIndex = recorded.findIndex(({ sql }) =>
      sql.includes('pg_constraint'),
    );
    const addIndex = recorded.findIndex(({ sql }) =>
      sql.includes('chk_promotions_max_uses_period_values'),
    );
    expect(lookupIndex).toBeGreaterThanOrEqual(0);
    expect(addIndex).toBeGreaterThan(lookupIndex);
    const addSql = recorded[addIndex].sql.replace(/\s+/g, ' ');
    expect(addSql).toContain(
      'ADD CONSTRAINT chk_promotions_max_uses_period_values',
    );
    expect(addSql).toContain(
      "CHECK (max_uses_period IS NULL OR max_uses_period IN ('day','month'))",
    );
  });

  it('lifts FORCE RLS before the writes and restores it after (up)', async () => {
    const { runner, recorded } = makeRunner({ promotionsForced: true });
    await new AddMaxUsesPeriodToPromotions1811900000000().up(runner);
    const liftIndex = recorded.findIndex(({ sql }) =>
      sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    const columnIndex = recorded.findIndex(({ sql }) =>
      sql.includes('ADD COLUMN IF NOT EXISTS max_uses_period'),
    );
    const restoreIndex = recorded.findIndex(
      ({ sql }) =>
        sql.includes('FORCE ROW LEVEL SECURITY') &&
        !sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    expect(liftIndex).toBeGreaterThanOrEqual(0);
    expect(columnIndex).toBeGreaterThan(liftIndex);
    expect(restoreIndex).toBeGreaterThan(columnIndex);
  });

  it('does not lift anything when promotions is not FORCEd (up stays a no-op bracket)', async () => {
    const { runner, recorded } = makeRunner({ promotionsForced: false });
    await new AddMaxUsesPeriodToPromotions1811900000000().up(runner);
    expect(
      recorded.some(({ sql }) => sql.includes('NO FORCE ROW LEVEL SECURITY')),
    ).toBe(false);
    expect(
      recorded.some(({ sql }) =>
        sql.includes('ADD COLUMN IF NOT EXISTS max_uses_period'),
      ),
    ).toBe(true);
  });

  it('drops the CHECK constraint and both columns on down inside the same RLS bracket', async () => {
    const { runner, recorded } = makeRunner({ promotionsForced: true });
    await new AddMaxUsesPeriodToPromotions1811900000000().down(runner);
    const liftIndex = recorded.findIndex(({ sql }) =>
      sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    const dropIndex = recorded.findIndex(({ sql }) =>
      sql.includes(
        'DROP CONSTRAINT IF EXISTS chk_promotions_max_uses_period_values',
      ),
    );
    const columnDropIndex = recorded.findIndex(
      ({ sql }) =>
        sql.includes('DROP COLUMN IF EXISTS max_uses_period') &&
        sql.includes('DROP COLUMN IF EXISTS max_uses_window_started_at'),
    );
    const restoreIndex = recorded.findIndex(
      ({ sql }) =>
        sql.includes('FORCE ROW LEVEL SECURITY') &&
        !sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    expect(liftIndex).toBeGreaterThanOrEqual(0);
    expect(dropIndex).toBeGreaterThan(liftIndex);
    expect(columnDropIndex).toBeGreaterThanOrEqual(dropIndex);
    expect(restoreIndex).toBeGreaterThan(columnDropIndex);
  });
});
