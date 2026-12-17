import type { QueryRunner } from 'typeorm';
import { EnforceVouchersRls1812300000000 } from './1812300000000-EnforceVouchersRls';

/**
 * Issue #924 (S3/S9, D6) — the `EnforceVouchersRls` migration.
 *
 * Unit-level shape contract (the migration's own SQL, mocked runner — the
 * real PostgreSQL behaviour is exercised by the db spec beside this file and
 * by test/vouchers/vouchers-rls.db.e2e-spec.ts against the migration-built
 * schema):
 *
 * - One ENABLE + FORCE pair per table, then per-command policies resolved
 *   through `resolveTenantRlsPredicate` (type-aware, one resolution per
 *   table — never shared).
 * - Command sets follow the repo's classification classes
 *   (scripts/schema-rls-coverage-manifest.txt):
 *     - voucher_templates: SELECT/INSERT/UPDATE/DELETE (direct:SIUD) —
 *       ordinary CRUD lifecycle (D11 dashboard CRUD).
 *     - vouchers: SELECT/INSERT/UPDATE (direct:SIU) — status transitions
 *       mutate rows in place (ACTIVE → RESERVED → REDEEMED/EXPIRED/VOID,
 *       D5 reservation TTL); there is no delete path, void is a status.
 *     - voucher_transactions: SELECT/INSERT ONLY (direct:SI) — append-only
 *       ledger (S9/S15), the same class as `promotion_redemptions`.
 * - Policy names follow the `{table}_tenant_{command}` convention, with a
 *   catalog-guarded CREATE (PostgreSQL has no CREATE POLICY IF NOT EXISTS)
 *   after DROP POLICY IF EXISTS, so up() is idempotent for the
 *   scenario-2 partial-ledger replay.
 * - down() drops exactly the policies this migration creates and removes
 *   FORCE while leaving ENABLE in place, mirroring 1809300000000-EnforcePromotionsRls.
 */
describe('EnforceVouchersRls1812300000000', () => {
  type RecordedQuery = { sql: string; params?: unknown[] };

  function makeRunner() {
    const recorded: RecordedQuery[] = [];
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      recorded.push({ sql, params });
      // resolveTenantRlsPredicate reads the tenant_id column type: uuid,
      // matching the columns this migration's sibling create migration emits.
      if (sql.includes('information_schema.columns')) {
        return [{ data_type: 'uuid', character_maximum_length: null }];
      }
      return [];
    });
    return { runner: { query } as unknown as QueryRunner, recorded };
  }

  const statementsOf = (recorded: RecordedQuery[]) =>
    recorded.map(({ sql }) => sql);

  const policySqls = (recorded: RecordedQuery[]) =>
    statementsOf(recorded).filter((sql) => sql.includes('CREATE POLICY'));

  it('enables and forces RLS on all three voucher tables', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVouchersRls1812300000000().up(runner);

    const sqls = statementsOf(recorded);
    for (const table of [
      'voucher_templates',
      'vouchers',
      'voucher_transactions',
    ]) {
      expect(
        sqls.some(
          (sql) =>
            sql.includes(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`) &&
            sql.includes(table),
        ),
      ).toBe(true);
      expect(
        sqls.some(
          (sql) => sql.includes(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`),
        ),
      ).toBe(true);
    }
  });

  it('emits exactly the SIUD/SIU/SI per-command policy sets (append-only ledger never gets UPDATE/DELETE)', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVouchersRls1812300000000().up(runner);

    const policies = policySqls(recorded);
    expect(policies).toHaveLength(9); // 4 + 3 + 2

    const has = (table: string, command: string) =>
      policies.some(
        (sql) =>
          sql.includes(`${table}_tenant_${command}`) &&
          sql.includes(`ON "${table}"`),
      );

    for (const command of ['select', 'insert', 'update', 'delete']) {
      expect(has('voucher_templates', command)).toBe(true);
    }
    for (const command of ['select', 'insert', 'update']) {
      expect(has('vouchers', command)).toBe(true);
    }
    expect(has('vouchers', 'delete')).toBe(false);
    for (const command of ['select', 'insert']) {
      expect(has('voucher_transactions', command)).toBe(true);
    }
    expect(has('voucher_transactions', 'update')).toBe(false);
    expect(has('voucher_transactions', 'delete')).toBe(false);
  });

  it('resolves the tenant predicate per table through the shared type-aware resolver', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVouchersRls1812300000000().up(runner);

    const lookups = recorded.filter(({ sql, params }) =>
      sql.includes('information_schema.columns') &&
      params?.[0] !== undefined,
    );
    expect(lookups.map(({ params }) => params?.[0])).toEqual([
      'voucher_templates',
      'vouchers',
      'voucher_transactions',
    ]);

    // The uuid form of the predicate (uuid column in the create migration)
    // reaches every emitted policy.
    const policies = policySqls(recorded);
    expect(policies.length).toBeGreaterThan(0);
    for (const sql of policies) {
      expect(sql).toContain(
        "tenant_id = current_setting('app.tenant_id', true)::uuid",
      );
    }
  });

  it('drops each policy before the catalog-guarded CREATE POLICY (idempotent up)', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVouchersRls1812300000000().up(runner);

    const sqls = statementsOf(recorded);
    for (const policyName of [
      'voucher_templates_tenant_select',
      'voucher_templates_tenant_insert',
      'voucher_templates_tenant_update',
      'voucher_templates_tenant_delete',
      'vouchers_tenant_select',
      'vouchers_tenant_insert',
      'vouchers_tenant_update',
      'voucher_transactions_tenant_select',
      'voucher_transactions_tenant_insert',
    ]) {
      const dropIndex = sqls.findIndex((sql) =>
        sql.includes(`DROP POLICY IF EXISTS "${policyName}"`),
      );
      const createIndex = sqls.findIndex(
        (sql) => sql.includes(`'${policyName}'`) && sql.includes('CREATE POLICY'),
      );
      expect(dropIndex).toBeGreaterThan(-1);
      expect(createIndex).toBeGreaterThan(dropIndex);
    }
  });

  it('drops exactly the nine policies and removes FORCE (keeping ENABLE) on down', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVouchersRls1812300000000().down(runner);

    const sqls = statementsOf(recorded);
    const drops = sqls.filter((sql) => sql.includes('DROP POLICY IF EXISTS'));
    expect(drops).toHaveLength(9);
    expect(
      drops.filter((sql) => sql.includes('voucher_templates')),
    ).toHaveLength(4);
    expect(drops.filter((sql) => sql.includes('"vouchers"'))).toHaveLength(3);
    expect(
      drops.filter((sql) => sql.includes('voucher_transactions')),
    ).toHaveLength(2);

    for (const table of [
      'voucher_templates',
      'vouchers',
      'voucher_transactions',
    ]) {
      expect(
        sqls.some(
          (sql) =>
            sql.includes(`ALTER TABLE "${table}" NO FORCE ROW LEVEL SECURITY`),
        ),
      ).toBe(true);
    }
    expect(
      sqls.some((sql) => sql.includes('DROP TABLE')),
    ).toBe(false);
  });
});
