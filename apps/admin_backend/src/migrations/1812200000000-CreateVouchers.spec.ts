import type { QueryRunner } from 'typeorm';
import { CreateVouchers1812200000000 } from './1812200000000-CreateVouchers';

/**
 * Issue #924 (S6/S7/S9, D1/D6) — the `CreateVouchers` migration.
 *
 * Unit-level shape contract (the migration's own SQL, mocked runner — the
 * real PostgreSQL behaviour is exercised by the db spec beside this file and
 * by test/vouchers/vouchers-rls.db.e2e-spec.ts against the migration-built
 * schema):
 *
 * - up() creates the three tenant-scoped tables idempotently
 *   (`IF NOT EXISTS`): `voucher_templates`, `vouchers`,
 *   `voucher_transactions`.
 * - D1 MVP cut: `value_type` CHECK admits ONLY `PERCENTAGE_DISCOUNT |
 *   FIXED_DISCOUNT` (FREE_ITEM is phase 2), and `usage_policy` CHECK admits
 *   ONLY `single_use` (D3: no balance/multi_use in MVP).
 * - S7/D5: `vouchers.status` CHECK covers the five lifecycle values
 *   (ACTIVE | RESERVED | REDEEMED | EXPIRED | VOID) and the reservation TTL
 *   columns `reserved_at` / `reserved_until` exist.
 * - The code is opaque and unique PER TENANT: `UNIQUE (tenant_id, code)`.
 * - Cross-tenant-proof composite FKs (the repo's preferred pattern, see
 *   1811800000000-CreatePromotionRedemptions.ts): a voucher can only point
 *   at its own tenant's template, a ledger row only at its own tenant's
 *   voucher. Each child table carries its own `UNIQUE (tenant_id, id)` so
 *   the NEXT child can target it.
 * - S9: `voucher_transactions.type` CHECK covers ISSUED | RESERVED |
 *   REDEEMED | EXPIRED | VOID with actor (type/id), terminal, invoice and
 *   free-form metadata.
 * - D6: this migration creates TABLES ONLY — no RLS statements here; the
 *   ENABLE/FORCE/policy work lives exclusively in
 *   1812300000000-EnforceVouchersRls.
 * - Batch reporting (D2): `vouchers.batch_id` is indexed by tenant.
 */
describe('CreateVouchers1812200000000', () => {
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

  it('creates voucher_templates with the D1 MVP CHECK constraints and the tenant-scoped shape', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVouchers1812200000000().up(runner);

    const create = findStatement(
      recorded,
      'CREATE TABLE IF NOT EXISTS voucher_templates',
    );
    expect(create).toBeDefined();
    for (const fragment of [
      "value_type varchar(32) NOT NULL CHECK (value_type IN ('PERCENTAGE_DISCOUNT', 'FIXED_DISCOUNT'))",
      "usage_policy varchar(32) NOT NULL DEFAULT 'single_use' CHECK (usage_policy IN ('single_use'))",
      'value numeric NOT NULL CHECK (value > 0)',
      'min_purchase numeric NULL',
      'product_scope jsonb NULL',
      'category_scope jsonb NULL',
      'valid_from timestamptz NULL',
      'valid_until timestamptz NULL',
      'validity_days integer NULL',
      'is_active boolean NOT NULL DEFAULT true',
      'tenant_id uuid NOT NULL',
      'name varchar NOT NULL',
      'created_at timestamptz NOT NULL DEFAULT now()',
      'updated_at timestamptz NOT NULL DEFAULT now()',
      'CONSTRAINT fk_voucher_templates_tenant\n          FOREIGN KEY (tenant_id)\n          REFERENCES tenants(id)\n          ON DELETE CASCADE',
      'CONSTRAINT uq_voucher_templates_tenant_id\n          UNIQUE (tenant_id, id)',
    ]) {
      expect(create.sql).toContain(fragment);
    }
  });

  it('creates vouchers with the S7/D5 lifecycle columns, per-tenant unique code and composite template FK', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVouchers1812200000000().up(runner);

    const create = findStatement(
      recorded,
      'CREATE TABLE IF NOT EXISTS vouchers',
    );
    expect(create).toBeDefined();
    for (const fragment of [
      'template_id uuid NOT NULL',
      'code varchar NOT NULL',
      "status varchar(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RESERVED', 'REDEEMED', 'EXPIRED', 'VOID'))",
      'expires_at timestamptz NULL',
      "source varchar(32) NOT NULL CHECK (source IN ('BATCH', 'MANUAL'))",
      'batch_id uuid NULL',
      'issued_at timestamptz NOT NULL DEFAULT now()',
      'reserved_at timestamptz NULL',
      'reserved_until timestamptz NULL',
      'redeemed_at timestamptz NULL',
      'redeemed_invoice_id uuid NULL',
      'redeemed_terminal_id varchar NULL',
      'CONSTRAINT fk_vouchers_tenant\n          FOREIGN KEY (tenant_id)\n          REFERENCES tenants(id)\n          ON DELETE CASCADE',
      'CONSTRAINT fk_vouchers_template\n          FOREIGN KEY (tenant_id, template_id)\n          REFERENCES voucher_templates (tenant_id, id)',
      'CONSTRAINT uq_vouchers_tenant_id\n          UNIQUE (tenant_id, id)',
      'CONSTRAINT uq_vouchers_tenant_code\n          UNIQUE (tenant_id, code)',
    ]) {
      expect(create.sql).toContain(fragment);
    }
  });

  it('creates the append-only voucher_transactions ledger with the S9 type set and composite voucher FK', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVouchers1812200000000().up(runner);

    const create = findStatement(
      recorded,
      'CREATE TABLE IF NOT EXISTS voucher_transactions',
    );
    expect(create).toBeDefined();
    for (const fragment of [
      "type varchar(32) NOT NULL CHECK (type IN ('ISSUED', 'RESERVED', 'REDEEMED', 'EXPIRED', 'VOID'))",
      'actor_type varchar(32) NOT NULL',
      'actor_id varchar NULL',
      'terminal_id varchar NULL',
      'invoice_id uuid NULL',
      'metadata jsonb NULL',
      'created_at timestamptz NOT NULL DEFAULT now()',
      'CONSTRAINT fk_voucher_transactions_tenant\n          FOREIGN KEY (tenant_id)\n          REFERENCES tenants(id)\n          ON DELETE CASCADE',
      'CONSTRAINT fk_voucher_transactions_voucher\n          FOREIGN KEY (tenant_id, voucher_id)\n          REFERENCES vouchers (tenant_id, id)',
    ]) {
      expect(create.sql).toContain(fragment);
    }
  });

  it('adds the batch and status reporting indexes on vouchers (D2)', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVouchers1812200000000().up(runner);

    expect(
      findStatement(
        recorded,
        'CREATE INDEX IF NOT EXISTS idx_vouchers_tenant_batch\n        ON vouchers (tenant_id, batch_id)',
      ),
    ).toBeDefined();
    expect(
      findStatement(
        recorded,
        'CREATE INDEX IF NOT EXISTS idx_vouchers_tenant_status\n        ON vouchers (tenant_id, status)',
      ),
    ).toBeDefined();
    expect(
      findStatement(
        recorded,
        'CREATE INDEX IF NOT EXISTS idx_voucher_transactions_tenant_voucher_created\n        ON voucher_transactions (tenant_id, voucher_id, created_at)',
      ),
    ).toBeDefined();
  });

  it('creates TABLES ONLY: no RLS statement ever appears in up() (D6 split)', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVouchers1812200000000().up(runner);

    expect(recorded.some(({ sql }) => sql.includes('ROW LEVEL SECURITY'))).toBe(
      false,
    );
    expect(recorded.some(({ sql }) => sql.includes('CREATE POLICY'))).toBe(
      false,
    );
  });

  it('drops the three tables (ledger first) with IF EXISTS on down', async () => {
    const { runner, recorded } = makeRunner();
    await new CreateVouchers1812200000000().down(runner);

    // down() emits one multi-statement block (repo pattern, e.g.
    // 1810900000000-CreateTerminalReactivationTables); assert ordering inside it:
    // ledger first, and each index dropped before its own table.
    const downSql = recorded.map(({ sql }) => sql).join('\n');
    const pos = (fragment: string) => downSql.indexOf(fragment);
    expect(
      pos('DROP TABLE IF EXISTS voucher_transactions CASCADE'),
    ).toBeGreaterThan(-1);
    expect(
      pos('DROP TABLE IF EXISTS voucher_transactions CASCADE'),
    ).toBeLessThan(pos('DROP TABLE IF EXISTS vouchers CASCADE'));
    expect(pos('DROP TABLE IF EXISTS vouchers CASCADE')).toBeLessThan(
      pos('DROP TABLE IF EXISTS voucher_templates CASCADE'),
    );
    for (const [indexName, tableName] of [
      [
        'idx_voucher_transactions_tenant_voucher_created',
        'voucher_transactions',
      ],
      ['idx_vouchers_tenant_status', 'vouchers'],
      ['idx_vouchers_tenant_batch', 'vouchers'],
      ['idx_voucher_templates_tenant_active', 'voucher_templates'],
    ] as const) {
      expect(pos(`DROP INDEX IF EXISTS ${indexName}`)).toBeGreaterThan(-1);
      expect(pos(`DROP INDEX IF EXISTS ${indexName}`)).toBeLessThan(
        pos(`DROP TABLE IF EXISTS ${tableName} CASCADE`),
      );
    }
  });
});
