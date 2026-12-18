import type { QueryRunner } from 'typeorm';
import { CreateVatExonerationCampaigns1812700000000 } from './1812700000000-CreateVatExonerationCampaigns';

/**
 * Issue #1042 (D1) — the `CreateVatExonerationCampaigns` migration.
 *
 * Unit-level shape contract (the migration's own SQL, mocked runner — the
 * real PostgreSQL behaviour is exercised by the db spec beside this file and
 * by test/onboarding/vat-exoneration-campaigns-1042.db.e2e-spec.ts against
 * the migration-built schema):
 *
 * - up() creates the tenant-scoped `vat_exoneration_campaigns` table
 *   idempotently (`IF NOT EXISTS`): `id uuid PK`, `tenant_id uuid NOT NULL`
 *   FK -> tenants ON DELETE CASCADE, `acuerdo_ministerial varchar(200)
 *   NOT NULL`, `starts_at`/`ends_at timestamptz NOT NULL`,
 *   `vet_enrollment_confirmed boolean NOT NULL DEFAULT false`,
 *   `is_active boolean NOT NULL DEFAULT true`, `created_by_user_id uuid
 *   NOT NULL`, `created_at`/`updated_at timestamptz NOT NULL DEFAULT now()`.
 * - Constraints: `CHECK (ends_at > starts_at)` (D1 window invariant) and
 *   `CHECK (length(btrim(acuerdo_ministerial)) > 0)` (never an empty
 *   acuerdo).
 * - Reporting index over `(tenant_id, is_active, starts_at, ends_at)`.
 * - D6 split: this migration creates TABLES ONLY — no RLS statements here;
 *   the ENABLE/FORCE/policy work lives exclusively in
 *   1812800000000-EnforceVatExonerationCampaignsRls.
 */
describe('CreateVatExonerationCampaigns1812700000000', () => {
  type RecordedQuery = { sql: string; params?: unknown[] };

  function makeRunner() {
    const recorded: RecordedQuery[] = [];
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      recorded.push({ sql, params });
      return [];
    });
    return { runner: { query } as unknown as QueryRunner, recorded };
  }

  const findStatement = (recorded: RecordedQuery[], fragment: string) =>
    recorded.find(({ sql }) => sql.includes(fragment));

  it('creates vat_exoneration_campaigns with the D1 columns, CHECK constraints and tenant FK', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVatExonerationCampaigns1812700000000().up(runner);

    const create = findStatement(
      recorded,
      'CREATE TABLE IF NOT EXISTS "vat_exoneration_campaigns"',
    );
    expect(create).toBeDefined();
    for (const fragment of [
      '"id" uuid NOT NULL DEFAULT gen_random_uuid()',
      '"tenant_id" uuid NOT NULL',
      '"acuerdo_ministerial" varchar(200) NOT NULL',
      '"starts_at" timestamptz NOT NULL',
      '"ends_at" timestamptz NOT NULL',
      '"vet_enrollment_confirmed" boolean NOT NULL DEFAULT false',
      '"is_active" boolean NOT NULL DEFAULT true',
      '"created_by_user_id" uuid NOT NULL',
      '"created_at" timestamptz NOT NULL DEFAULT now()',
      '"updated_at" timestamptz NOT NULL DEFAULT now()',
      'CONSTRAINT "pk_vat_exoneration_campaigns" PRIMARY KEY ("id")',
      'CONSTRAINT "fk_vat_exoneration_campaigns_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE',
      'CONSTRAINT "chk_vat_exoneration_campaigns_window" CHECK ("ends_at" > "starts_at")',
      'CONSTRAINT "chk_vat_exoneration_campaigns_acuerdo_nonempty" CHECK (length(btrim("acuerdo_ministerial")) > 0)',
    ]) {
      expect(create?.sql).toContain(fragment);
    }
  });

  it('adds the tenant/active-window reporting index (is_active campaigns ordered by starts_at)', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVatExonerationCampaigns1812700000000().up(runner);

    const index = findStatement(
      recorded,
      'CREATE INDEX IF NOT EXISTS "idx_vat_exoneration_campaigns_tenant_active_window"',
    );
    expect(index).toBeDefined();
    expect(index?.sql).toContain(
      'ON "vat_exoneration_campaigns" ("tenant_id", "is_active", "starts_at", "ends_at")',
    );
  });

  it('creates TABLES ONLY: no RLS statement ever appears in up() (D6 split)', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVatExonerationCampaigns1812700000000().up(runner);

    expect(recorded.some(({ sql }) => sql.includes('ROW LEVEL SECURITY'))).toBe(
      false,
    );
    expect(recorded.some(({ sql }) => sql.includes('CREATE POLICY'))).toBe(
      false,
    );
  });

  it('drops the index and the table with IF EXISTS on down', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVatExonerationCampaigns1812700000000().down(runner);

    const downSql = recorded.map(({ sql }) => sql).join('\n');
    const indexPos = downSql.indexOf(
      'DROP INDEX IF EXISTS "idx_vat_exoneration_campaigns_tenant_active_window"',
    );
    const tablePos = downSql.indexOf(
      'DROP TABLE IF EXISTS "vat_exoneration_campaigns"',
    );
    expect(indexPos).toBeGreaterThan(-1);
    expect(tablePos).toBeGreaterThan(indexPos);
  });
});
