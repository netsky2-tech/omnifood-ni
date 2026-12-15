import type { QueryRunner } from 'typeorm';
import { AddMaxUsesToPromotions1811700000000 } from './1811700000000-AddMaxUsesToPromotions';

/**
 * Issue #947 (S3/S7): the `promotions.max_uses` column migration.
 *
 * Unit-level shape contract (the migration's own SQL, mocked runner — the
 * real PostgreSQL behaviour is exercised by every db e2e suite that builds
 * the full migration set, e.g. test/promotions/max-uses-947.db.e2e-spec.ts):
 *
 * - up() adds the column IDEMPOTENTLY (`IF NOT EXISTS`) as NULLABLE integer:
 *   absent cap = unlimited, so no backfill and no NOT NULL default.
 * - up()/down() keep the FORCE-RLS lift/restore bracket used by
 *   1810100000000-AddConvenioScopeToPromotions.ts: `promotions` is
 *   relforcerowsecurity = true and the migration role is its owner, so the
 *   column change runs between `NO FORCE ROW LEVEL SECURITY` and the
 *   matching `FORCE ROW LEVEL SECURITY`, restoring exactly the subset that
 *   was lifted.
 */
describe('AddMaxUsesToPromotions1811700000000', () => {
  type RecordedQuery = { sql: string; params?: unknown[] };

  function makeRunner(options: { promotionsForced?: boolean } = {}) {
    const recorded: RecordedQuery[] = [];
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      recorded.push({ sql, params });
      if (sql.includes('relforcerowsecurity')) {
        return [{ forced: options.promotionsForced ?? true }];
      }
      return [];
    });
    return { runner: { query } as unknown as QueryRunner, recorded };
  }

  it('adds promotions.max_uses as a nullable integer idempotently on up', async () => {
    const { runner, recorded } = makeRunner();
    await new AddMaxUsesToPromotions1811700000000().up(runner);
    expect(recorded.some(({ sql }) => sql.includes('ADD COLUMN IF NOT EXISTS max_uses integer NULL'))).toBe(
      true,
    );
  });

  it('lifts FORCE RLS before the write and restores it after (up)', async () => {
    const { runner, recorded } = makeRunner({ promotionsForced: true });
    await new AddMaxUsesToPromotions1811700000000().up(runner);
    const liftIndex = recorded.findIndex(({ sql }) =>
      sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    const columnIndex = recorded.findIndex(({ sql }) =>
      sql.includes('ADD COLUMN IF NOT EXISTS max_uses'),
    );
    const restoreIndex = recorded.findIndex(({ sql }) =>
      sql.includes('FORCE ROW LEVEL SECURITY') &&
      !sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    expect(liftIndex).toBeGreaterThanOrEqual(0);
    expect(columnIndex).toBeGreaterThan(liftIndex);
    expect(restoreIndex).toBeGreaterThan(columnIndex);
  });

  it('does not lift anything when promotions is not FORCEd (up stays a no-op bracket)', async () => {
    const { runner, recorded } = makeRunner({ promotionsForced: false });
    await new AddMaxUsesToPromotions1811700000000().up(runner);
    expect(recorded.some(({ sql }) => sql.includes('NO FORCE ROW LEVEL SECURITY'))).toBe(
      false,
    );
    expect(
      recorded.some(({ sql }) => sql.includes('ADD COLUMN IF NOT EXISTS max_uses')),
    ).toBe(true);
  });

  it('drops promotions.max_uses on down inside the same RLS bracket', async () => {
    const { runner, recorded } = makeRunner({ promotionsForced: true });
    await new AddMaxUsesToPromotions1811700000000().down(runner);
    const liftIndex = recorded.findIndex(({ sql }) =>
      sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    const dropIndex = recorded.findIndex(({ sql }) =>
      sql.includes('DROP COLUMN IF EXISTS max_uses'),
    );
    const restoreIndex = recorded.findIndex(({ sql }) =>
      sql.includes('FORCE ROW LEVEL SECURITY') &&
      !sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    expect(liftIndex).toBeGreaterThanOrEqual(0);
    expect(dropIndex).toBeGreaterThan(liftIndex);
    expect(restoreIndex).toBeGreaterThan(dropIndex);
  });
});
