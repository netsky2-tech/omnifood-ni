import type { QueryRunner } from 'typeorm';
import { CreatePromotionRedemptions1811800000000 } from './1811800000000-CreatePromotionRedemptions';

/**
 * Issue #1136 (S4/S5): the `promotion_redemptions` table migration.
 *
 * Unit-level shape contract (the migration's own SQL, mocked runner — the real
 * PostgreSQL behaviour is exercised by the db e2e suite that builds the full
 * migration set and by tenant-rls-coverage.db.spec.ts):
 *
 * - up() creates `promotion_redemptions` idempotently (`IF NOT EXISTS`) with
 *   the two UNIQUE constraints the issue names verbatim and composite
 *   (tenant_id, id) FKs to `promotions` and `invoices`, adding the required
 *   `UNIQUE (tenant_id, id)` on both parents when missing.
 * - the redemption ledger is append-only: ENABLE + FORCE RLS and ONLY
 *   select/insert policies (`direct:SI` in the RLS manifest).
 * - up()/down() keep the FORCE-RLS lift/restore bracket for `promotions` and
 *   `invoices` (1811700000000-AddMaxUsesToPromotions.ts): lift only what is
 *   actually FORCEd, restore exactly that subset.
 */
describe('CreatePromotionRedemptions1811800000000', () => {
  type RecordedQuery = { sql: string; params?: unknown[] };

  function makeRunner(
    options: { forcedTables?: Record<string, boolean> } = {},
  ) {
    const forcedTables = options.forcedTables ?? {
      promotions: true,
      invoices: true,
    };
    const recorded: RecordedQuery[] = [];
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      recorded.push({ sql, params });
      if (sql.includes('relforcerowsecurity')) {
        const table = typeof params?.[0] === 'string' ? params[0] : '';
        return [{ forced: forcedTables[table] === true }];
      }
      // resolveTenantRlsPredicate reads the tenant_id column type: uuid here,
      // matching the CREATE TABLE this migration emits.
      if (sql.includes('information_schema.columns')) {
        return [{ data_type: 'uuid', character_maximum_length: null }];
      }
      return [];
    });
    return { runner: { query } as unknown as QueryRunner, recorded };
  }

  const isLift = (sql: string) => sql.includes('NO FORCE ROW LEVEL SECURITY');
  // The parent bracket only touches promotions/invoices; promotion_redemptions
  // gets its own FORCE at the end of up().
  const isParentStatement = (sql: string) =>
    !sql.includes('"promotion_redemptions"');
  const isRestore = (sql: string) =>
    sql.includes('FORCE ROW LEVEL SECURITY') && !isLift(sql);

  it('creates the table with both UNIQUE constraints and composite tenant FKs on up', async () => {
    const { runner, recorded } = makeRunner();
    await new CreatePromotionRedemptions1811800000000().up(runner);

    const create = recorded.find(({ sql }) =>
      sql.includes('CREATE TABLE IF NOT EXISTS promotion_redemptions'),
    );
    expect(create).toBeDefined();
    expect(create.sql).toContain(
      'UNIQUE (tenant_id, invoice_id, promotion_id)',
    );
    expect(create.sql).toContain(
      'UNIQUE (tenant_id, idempotency_key, promotion_id)',
    );
    expect(create.sql).toContain(
      'FOREIGN KEY (tenant_id, promotion_id)\n            REFERENCES promotions (tenant_id, id)',
    );
    expect(create.sql).toContain(
      'FOREIGN KEY (tenant_id, invoice_id)\n            REFERENCES invoices (tenant_id, id)',
    );
    for (const column of [
      'tenant_id uuid NOT NULL',
      'promotion_id uuid NOT NULL',
      'invoice_id uuid NOT NULL',
      'source_device_id varchar(128) NULL',
      'source_sequence bigint NULL',
      'idempotency_key varchar(255) NOT NULL',
      'created_at timestamptz NOT NULL DEFAULT now()',
    ]) {
      expect(create.sql).toContain(column);
    }
  });

  it('adds UNIQUE (tenant_id, id) to promotions and invoices idempotently (pg_constraint guard)', async () => {
    const { runner, recorded } = makeRunner();
    await new CreatePromotionRedemptions1811800000000().up(runner);

    for (const [table, constraint] of [
      ['promotions', 'uq_promotions_tenant_id'],
      ['invoices', 'uq_invoices_tenant_id'],
    ] as const) {
      const guarded = recorded.find(
        ({ sql }) =>
          sql.includes(`conname = '${constraint}'`) &&
          sql.includes(`'${table}'::regclass`) &&
          sql.includes(`UNIQUE (tenant_id, id)`),
      );
      expect(guarded).toBeDefined();
      expect(guarded.sql).toContain('IF NOT EXISTS');
    }
  });

  it('enables and forces RLS on promotion_redemptions with ONLY select/insert policies (append-only ledger)', async () => {
    const { runner, recorded } = makeRunner();
    await new CreatePromotionRedemptions1811800000000().up(runner);

    expect(
      recorded.some(({ sql }) =>
        sql.includes(
          'ALTER TABLE "promotion_redemptions" ENABLE ROW LEVEL SECURITY',
        ),
      ),
    ).toBe(true);
    expect(
      recorded.some(({ sql }) =>
        sql.includes(
          'ALTER TABLE "promotion_redemptions" FORCE ROW LEVEL SECURITY',
        ),
      ),
    ).toBe(true);

    const policies = recorded
      .filter(({ sql }) => sql.includes('CREATE POLICY'))
      .map(({ sql }) => sql);
    expect(policies).toHaveLength(2);
    expect(
      policies.some((sql) =>
        sql.includes('promotion_redemptions_tenant_select'),
      ),
    ).toBe(true);
    expect(
      policies.some((sql) =>
        sql.includes('promotion_redemptions_tenant_insert'),
      ),
    ).toBe(true);
    expect(
      policies.some(
        (sql) =>
          sql.includes('_tenant_update') || sql.includes('_tenant_delete'),
      ),
    ).toBe(false);
  });

  it('lifts FORCE RLS for promotions and invoices before the DDL and restores both after (up)', async () => {
    const { runner, recorded } = makeRunner();
    await new CreatePromotionRedemptions1811800000000().up(runner);

    const lifts = recorded
      .map(({ sql }, index) => ({ sql, index }))
      .filter(({ sql }) => isLift(sql));
    expect(lifts.map(({ sql }) => sql)).toEqual([
      'ALTER TABLE "promotions" NO FORCE ROW LEVEL SECURITY',
      'ALTER TABLE "invoices" NO FORCE ROW LEVEL SECURITY',
    ]);

    const firstDdl = recorded.findIndex(({ sql }) =>
      sql.includes('ADD CONSTRAINT "uq_promotions_tenant_id"'),
    );
    const createTable = recorded.findIndex(({ sql }) =>
      sql.includes('CREATE TABLE IF NOT EXISTS promotion_redemptions'),
    );
    expect(firstDdl).toBeGreaterThan(lifts[1].index);
    expect(createTable).toBeGreaterThan(lifts[1].index);

    const restores = recorded
      .map(({ sql }, index) => ({ sql, index }))
      .filter(({ sql }) => isParentStatement(sql) && isRestore(sql));
    expect(restores.map(({ sql }) => sql)).toEqual([
      'ALTER TABLE "promotions" FORCE ROW LEVEL SECURITY',
      'ALTER TABLE "invoices" FORCE ROW LEVEL SECURITY',
    ]);
    expect(restores[1].index).toBeGreaterThan(createTable);
  });

  it('lifts only the parent that is actually FORCEd', async () => {
    const { runner, recorded } = makeRunner({
      forcedTables: { promotions: true, invoices: false },
    });
    await new CreatePromotionRedemptions1811800000000().up(runner);

    expect(
      recorded.filter(({ sql }) => isLift(sql)).map(({ sql }) => sql),
    ).toEqual(['ALTER TABLE "promotions" NO FORCE ROW LEVEL SECURITY']);
    expect(
      recorded
        .filter(({ sql }) => isParentStatement(sql) && isRestore(sql))
        .map(({ sql }) => sql),
    ).toEqual(['ALTER TABLE "promotions" FORCE ROW LEVEL SECURITY']);
  });

  it('drops policies, table and parent UNIQUE constraints on down inside the same RLS bracket', async () => {
    const { runner, recorded } = makeRunner();
    await new CreatePromotionRedemptions1811800000000().down(runner);

    expect(
      recorded.some(({ sql }) =>
        sql.includes(
          'DROP POLICY IF EXISTS "promotion_redemptions_tenant_select"',
        ),
      ),
    ).toBe(true);
    expect(
      recorded.some(({ sql }) =>
        sql.includes(
          'DROP POLICY IF EXISTS "promotion_redemptions_tenant_insert"',
        ),
      ),
    ).toBe(true);

    const dropTable = recorded.findIndex(({ sql }) =>
      sql.includes('DROP TABLE IF EXISTS promotion_redemptions'),
    );
    const dropPromotionsUnique = recorded.findIndex(({ sql }) =>
      sql.includes('DROP CONSTRAINT IF EXISTS uq_promotions_tenant_id'),
    );
    const dropInvoicesUnique = recorded.findIndex(({ sql }) =>
      sql.includes('DROP CONSTRAINT IF EXISTS uq_invoices_tenant_id'),
    );
    const liftIndex = recorded.findIndex(({ sql }) => isLift(sql));
    const restoreIndexes = recorded
      .map(({ sql }, index) => ({ sql, index }))
      .filter(({ sql }) => isParentStatement(sql) && isRestore(sql))
      .map(({ index }) => index);

    expect(dropTable).toBeGreaterThan(liftIndex);
    expect(dropPromotionsUnique).toBeGreaterThan(dropTable);
    expect(dropInvoicesUnique).toBeGreaterThan(dropPromotionsUnique);
    expect(Math.min(...restoreIndexes)).toBeGreaterThan(dropInvoicesUnique);
  });
});
