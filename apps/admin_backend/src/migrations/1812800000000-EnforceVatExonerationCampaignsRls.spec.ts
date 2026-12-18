import type { QueryRunner } from 'typeorm';
import { EnforceVatExonerationCampaignsRls1812800000000 } from './1812800000000-EnforceVatExonerationCampaignsRls';

/**
 * Issue #1042 (D1) — the `EnforceVatExonerationCampaignsRls` migration.
 *
 * Unit-level shape contract (the migration's own SQL, mocked runner — the
 * real PostgreSQL behaviour is exercised by the db spec beside this file and
 * by test/onboarding/vat-exoneration-campaigns-1042.db.e2e-spec.ts against
 * the migration-built schema):
 *
 * - One ENABLE + FORCE pair for `vat_exoneration_campaigns`, then the four
 *   per-command policies (direct:SIUD — campaigns are ordinary tenant CRUD
 *   with soft delete, so DELETE is a policy too, unlike the append-only
 *   ledger classes) resolved through `resolveTenantRlsPredicate`
 *   (type-aware, one resolution for the table).
 * - Policy names follow the `{table}_tenant_{command}` convention, with a
 *   catalog-guarded CREATE (PostgreSQL has no CREATE POLICY IF NOT EXISTS)
 *   after DROP POLICY IF EXISTS, so up() is idempotent.
 * - down() drops exactly the four policies this migration creates and
 *   removes FORCE while leaving ENABLE in place (repo pattern, e.g.
 *   1812300000000-EnforceVouchersRls).
 */
describe('EnforceVatExonerationCampaignsRls1812800000000', () => {
  type RecordedQuery = { sql: string; params?: unknown[] };

  function makeRunner() {
    const recorded: RecordedQuery[] = [];
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      recorded.push({ sql, params });
      // resolveTenantRlsPredicate reads the tenant_id column type: uuid,
      // matching the column this migration's sibling create migration emits.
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

  it('enables and forces RLS on vat_exoneration_campaigns', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVatExonerationCampaignsRls1812800000000().up(runner);

    const sqls = statementsOf(recorded);
    expect(
      sqls.some((sql) =>
        sql.includes(
          'ALTER TABLE "vat_exoneration_campaigns" ENABLE ROW LEVEL SECURITY',
        ),
      ),
    ).toBe(true);
    expect(
      sqls.some((sql) =>
        sql.includes(
          'ALTER TABLE "vat_exoneration_campaigns" FORCE ROW LEVEL SECURITY',
        ),
      ),
    ).toBe(true);
  });

  it('emits exactly the four direct:SIUD per-command policies', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVatExonerationCampaignsRls1812800000000().up(runner);

    const policies = policySqls(recorded);
    expect(policies).toHaveLength(4);

    for (const command of ['select', 'insert', 'update', 'delete']) {
      expect(
        policies.some(
          (sql) =>
            sql.includes(`vat_exoneration_campaigns_tenant_${command}`) &&
            sql.includes('ON "vat_exoneration_campaigns"'),
        ),
      ).toBe(true);
    }
  });

  it('resolves the tenant predicate through the shared type-aware resolver', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVatExonerationCampaignsRls1812800000000().up(runner);

    const lookups = recorded.filter(
      ({ sql, params }) =>
        sql.includes('information_schema.columns') && params?.[0] !== undefined,
    );
    expect(lookups.map(({ params }) => params?.[0])).toEqual([
      'vat_exoneration_campaigns',
    ]);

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
    await new EnforceVatExonerationCampaignsRls1812800000000().up(runner);

    const sqls = statementsOf(recorded);
    for (const policyName of [
      'vat_exoneration_campaigns_tenant_select',
      'vat_exoneration_campaigns_tenant_insert',
      'vat_exoneration_campaigns_tenant_update',
      'vat_exoneration_campaigns_tenant_delete',
    ]) {
      const dropIndex = sqls.findIndex((sql) =>
        sql.includes(`DROP POLICY IF EXISTS "${policyName}"`),
      );
      const createIndex = sqls.findIndex(
        (sql) =>
          sql.includes(`'${policyName}'`) && sql.includes('CREATE POLICY'),
      );
      expect(dropIndex).toBeGreaterThan(-1);
      expect(createIndex).toBeGreaterThan(dropIndex);
    }
  });

  it('drops exactly the four policies and removes FORCE (keeping ENABLE) on down', async () => {
    const { runner, recorded } = makeRunner();
    await new EnforceVatExonerationCampaignsRls1812800000000().down(runner);

    const sqls = statementsOf(recorded);
    const drops = sqls.filter((sql) => sql.includes('DROP POLICY IF EXISTS'));
    expect(drops).toHaveLength(4);
    for (const policyName of [
      'vat_exoneration_campaigns_tenant_select',
      'vat_exoneration_campaigns_tenant_insert',
      'vat_exoneration_campaigns_tenant_update',
      'vat_exoneration_campaigns_tenant_delete',
    ]) {
      expect(drops.some((sql) => sql.includes(`"${policyName}"`))).toBe(true);
    }

    expect(
      sqls.some((sql) =>
        sql.includes(
          'ALTER TABLE "vat_exoneration_campaigns" NO FORCE ROW LEVEL SECURITY',
        ),
      ),
    ).toBe(true);
    expect(sqls.some((sql) => sql.includes('DROP TABLE'))).toBe(false);
  });
});
