import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { TENANT_CONTEXT_SET_CONFIG_SQL } from '../../src/core/database/tenant-transaction';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';

/**
 * Issue #924 (S3/S6/S7/S9, D6) — tenant isolation for the three voucher
 * engine tables against the FULL migration-built schema.
 *
 * The schema is built by RUNNING THE FULL MIGRATION SET (via
 * test/support/migration-built-schema.helper.ts), so both the table shape
 * (1812200000000-CreateVouchers) and the RLS policies
 * (1812300000000-EnforceVouchersRls) asserted here are the migrations' own
 * output — never a hand-written copy. The application-shaped connection is
 * the fixture's runtime role: `NOSUPERUSER NOBYPASSRLS`, owner of nothing,
 * holding exactly ordinary SELECT/INSERT/UPDATE/DELETE on the scratch
 * schema's tables. Under FORCEd row-level security every query it makes is
 * subject to the migrated policies; the superuser connection exists only to
 * seed tenants and the fixture rows.
 *
 * Every runtime-role observation runs inside a transaction that binds the
 * tenant context with the production SQL (TENANT_CONTEXT_SET_CONFIG_SQL,
 * transaction-local) and is then ROLLED BACK, so the pool is never left with
 * a defined-and-empty `app.tenant_id` and the runtime role never mutates the
 * fixtures. An insert "success" is proven inside its own transaction — the
 * statement returning a row IS the WITH CHECK passing.
 *
 * Vacuity guards baked into the probes:
 * - Tenant A and B hold vouchers with the SAME opaque code
 *   (`SHARED-AB34`): uniqueness is per tenant (uq_vouchers_tenant_code), so
 *   without RLS a code lookup would return both tenants' rows.
 * - The ledger is append-only (direct:SI): UPDATE/DELETE must affect 0 rows
 *   even for the OWNING tenant, not just cross-tenant.
 * - vouchers is direct:SIU: cross-tenant UPDATE/DELETE affect 0 rows; own
 *   UPDATE (a D5 reserve/reset transition) must succeed.
 */

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const poolCleanupExtra = { extra: { allowExitOnIdle: true } };

const VOUCHER_TABLES = [
  'voucher_templates',
  'vouchers',
  'voucher_transactions',
] as const;

/**
 * Runs `assertion` on the runtime role inside a rolled-back transaction,
 * bound to `tenantId` through the production set_config binding (or
 * genuinely unbound when `tenantId` is null).
 */
async function asRuntimeRole<T>(
  runtime: DataSource,
  tenantId: string | null,
  assertion: (
    runner: ReturnType<DataSource['createQueryRunner']>,
  ) => Promise<T>,
): Promise<T> {
  const runner = runtime.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    if (tenantId !== null) {
      await runner.query(TENANT_CONTEXT_SET_CONFIG_SQL, [tenantId]);
    }
    return await assertion(runner);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

/**
 * TypeORM's postgres query runner hands DML-with-RETURNING results back as
 * `[rows, affectedRowCount]` while SELECTs arrive as a plain rows array.
 */
function returningRows(
  result: unknown,
): Array<{ id: string; tenant_id?: string }> {
  if (Array.isArray(result) && Array.isArray(result[0])) {
    return result[0] as Array<{ id: string }>;
  }
  return (Array.isArray(result) ? result : []) as Array<{ id: string }>;
}

describe('vouchers engine tenant RLS (Real PostgreSQL DB, migration-built schema)', () => {
  jest.setTimeout(180000);

  let admin: DataSource;
  let runtime: DataSource;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;

  // A and B own the seeded probes; C and D are fresh synthetic tenant
  // contexts for the INSERT proofs (an own-tenant INSERT bound to A or B
  // would sit next to seeded rows, and C/D keep the WITH CHECK proofs free
  // of interference). Tenants exist as real rows because the voucher tables
  // carry real FKs to tenants(id).
  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const tenantCId = randomUUID();
  const tenantDId = randomUUID();

  // Two tenants holding a template with an IDENTICAL name and a voucher
  // with an IDENTICAL opaque code.
  const SHARED_TEMPLATE_NAME = 'Shared Event Coupon';
  const SHARED_VOUCHER_CODE = 'SHARED-AB34';

  // Seeded probe ids, one per tenant (A and B).
  let templateAId = '';
  let templateBId = '';
  let voucherAId = '';
  let voucherBId = '';

  const firstId = (rows: Array<{ id: string }>) => rows[0].id;

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();
    process.stdout.write(
      `[timing] migration-built setup = ${fixture.setupDurationMs} ms (migrations alone: ${fixture.migrationDurationMs} ms)\n`,
    );

    admin = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema: fixture.schema,
      ...poolCleanupExtra,
      extra: {
        ...poolCleanupExtra.extra,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await admin.initialize();

    // Real tenant rows first: the voucher tables FK them.
    await admin.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $9), ($3, $4, $10), ($5, $6, $11), ($7, $8, $12)`,
      [
        tenantAId,
        'vouchers-rls-tenant-a',
        tenantBId,
        'vouchers-rls-tenant-b',
        tenantCId,
        'vouchers-rls-tenant-c',
        tenantDId,
        'vouchers-rls-tenant-d',
        normalizeTenantSlug('vouchers-rls-tenant-a'),
        normalizeTenantSlug('vouchers-rls-tenant-b'),
        normalizeTenantSlug('vouchers-rls-tenant-c'),
        normalizeTenantSlug('vouchers-rls-tenant-d'),
      ],
    );

    // Same-named template per tenant (no unique on name across tenants).
    templateAId = firstId(
      await admin.query(
        `INSERT INTO voucher_templates (tenant_id, name, value_type, value, validity_days)
         VALUES ($1, $2, 'PERCENTAGE_DISCOUNT', 10, 30) RETURNING id`,
        [tenantAId, SHARED_TEMPLATE_NAME],
      ),
    );
    templateBId = firstId(
      await admin.query(
        `INSERT INTO voucher_templates (tenant_id, name, value_type, value, validity_days)
         VALUES ($1, $2, 'PERCENTAGE_DISCOUNT', 10, 30) RETURNING id`,
        [tenantBId, SHARED_TEMPLATE_NAME],
      ),
    );

    // Same opaque code per tenant (uniqueness is per tenant).
    voucherAId = firstId(
      await admin.query(
        `INSERT INTO vouchers (tenant_id, template_id, code, source, expires_at)
         VALUES ($1, $2, $3, 'BATCH', now() + interval '30 days') RETURNING id`,
        [tenantAId, templateAId, SHARED_VOUCHER_CODE],
      ),
    );
    voucherBId = firstId(
      await admin.query(
        `INSERT INTO vouchers (tenant_id, template_id, code, source, expires_at)
         VALUES ($1, $2, $3, 'BATCH', now() + interval '30 days') RETURNING id`,
        [tenantBId, templateBId, SHARED_VOUCHER_CODE],
      ),
    );

    // One ISSUED ledger entry per tenant.
    await admin.query(
      `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
       VALUES ($1, $2, 'ISSUED', 'SYSTEM'), ($3, $4, 'ISSUED', 'SYSTEM')`,
      [tenantAId, voucherAId, tenantBId, voucherBId],
    );

    runtime = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      username: fixture.runtimeRoleName,
      password: fixture.runtimeRolePassword,
      ...poolCleanupExtra,
    });
    await runtime.initialize();
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('seeds both tenants through the superuser and proves the runtime role is a table non-owner that cannot bypass RLS', async () => {
    const vouchers = await admin.query(
      `SELECT count(*)::int AS count FROM vouchers`,
    );
    expect(vouchers[0]).toEqual({ count: 2 });

    const role = (
      await admin.query(
        `SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1`,
        [fixture.runtimeRoleName],
      )
    )[0];
    expect(role).toBeDefined();
    expect(role.rolsuper).toBe(false);
    expect(role.rolbypassrls).toBe(false);

    const ownership = await admin.query(
      `SELECT count(*)::int AS count
         FROM pg_tables
        WHERE schemaname = $1
          AND tablename = ANY($2)
          AND tableowner = $3`,
      [fixture.schema, VOUCHER_TABLES, fixture.runtimeRoleName],
    );
    expect(ownership[0].count).toBe(0);
  });

  it('enables AND forces row level security on all three voucher tables with exactly the declared per-command policy sets', async () => {
    const facts = await admin.query(
      `SELECT c.relname, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1
          AND c.relname = ANY($2)
        ORDER BY c.relname`,
      [fixture.schema, VOUCHER_TABLES],
    );

    expect(facts).toEqual([
      { relname: 'voucher_templates', rls_enabled: true, rls_forced: true },
      { relname: 'voucher_transactions', rls_enabled: true, rls_forced: true },
      { relname: 'vouchers', rls_enabled: true, rls_forced: true },
    ]);

    const policies = await admin.query(
      `SELECT tablename, policyname, cmd FROM pg_policies
        WHERE schemaname = $1 AND tablename = ANY($2)
        ORDER BY tablename, cmd`,
      [fixture.schema, VOUCHER_TABLES],
    );
    // EXACTLY the declared sets (direct:SIUD / direct:SI / direct:SIU in
    // scripts/schema-rls-coverage-manifest.txt): an extra policy would
    // widen access beyond the tenant contract, a missing one narrows it.
    expect(policies).toEqual([
      {
        tablename: 'voucher_templates',
        policyname: 'voucher_templates_tenant_delete',
        cmd: 'DELETE',
      },
      {
        tablename: 'voucher_templates',
        policyname: 'voucher_templates_tenant_insert',
        cmd: 'INSERT',
      },
      {
        tablename: 'voucher_templates',
        policyname: 'voucher_templates_tenant_select',
        cmd: 'SELECT',
      },
      {
        tablename: 'voucher_templates',
        policyname: 'voucher_templates_tenant_update',
        cmd: 'UPDATE',
      },
      {
        tablename: 'voucher_transactions',
        policyname: 'voucher_transactions_tenant_insert',
        cmd: 'INSERT',
      },
      {
        tablename: 'voucher_transactions',
        policyname: 'voucher_transactions_tenant_select',
        cmd: 'SELECT',
      },
      {
        tablename: 'vouchers',
        policyname: 'vouchers_tenant_insert',
        cmd: 'INSERT',
      },
      {
        tablename: 'vouchers',
        policyname: 'vouchers_tenant_select',
        cmd: 'SELECT',
      },
      {
        tablename: 'vouchers',
        policyname: 'vouchers_tenant_update',
        cmd: 'UPDATE',
      },
    ]);
  });

  it('denies an unbound runtime role every row of all three voucher tables', async () => {
    await asRuntimeRole(runtime, null, async (runner) => {
      for (const table of VOUCHER_TABLES) {
        const rows = (await runner.query(
          `SELECT count(*)::int AS count FROM ${table}`,
        )) as Array<{ count: number }>;
        expect(rows[0].count).toBe(0);
      }
    });
  });

  it('shows tenant A only its own rows on all three tables, never tenant B’s', async () => {
    await asRuntimeRole(runtime, tenantAId, async (runner) => {
      const templates = (await runner.query(
        `SELECT id FROM voucher_templates`,
      )) as Array<{ id: string }>;
      expect(templates.map((r) => r.id)).toEqual([templateAId]);

      // Same-code probe: uniqueness is per tenant; without RLS a code
      // lookup would return BOTH tenants' vouchers.
      const sameCode = (await runner.query(
        `SELECT id, tenant_id FROM vouchers WHERE code = $1`,
        [SHARED_VOUCHER_CODE],
      )) as Array<{ id: string; tenant_id: string }>;
      expect(sameCode).toEqual([{ id: voucherAId, tenant_id: tenantAId }]);

      const ledger = (await runner.query(
        `SELECT voucher_id FROM voucher_transactions`,
      )) as Array<{ voucher_id: string }>;
      expect(ledger.map((r) => r.voucher_id)).toEqual([voucherAId]);
    });
  });

  it('shows tenant B only its own rows (triangulation)', async () => {
    await asRuntimeRole(runtime, tenantBId, async (runner) => {
      const sameCode = (await runner.query(
        `SELECT id, tenant_id FROM vouchers WHERE code = $1`,
        [SHARED_VOUCHER_CODE],
      )) as Array<{ id: string; tenant_id: string }>;
      expect(sameCode).toEqual([{ id: voucherBId, tenant_id: tenantBId }]);

      const templates = (await runner.query(
        `SELECT id FROM voucher_templates`,
      )) as Array<{ id: string }>;
      expect(templates.map((r) => r.id)).toEqual([templateBId]);
    });
  });

  it('accepts a tenant-bound runtime role inserting its own template, voucher and ledger entry', async () => {
    await asRuntimeRole(runtime, tenantCId, async (runner) => {
      const template = returningRows(
        await runner.query(
          `INSERT INTO voucher_templates (tenant_id, name, value_type, value)
           VALUES ($1, 'insert-proof-template', 'FIXED_DISCOUNT', 25) RETURNING id, tenant_id`,
          [tenantCId],
        ),
      );
      expect(template).toHaveLength(1);
      expect(template[0].tenant_id).toBe(tenantCId);

      const voucher = returningRows(
        await runner.query(
          `INSERT INTO vouchers (tenant_id, template_id, code, source)
           VALUES ($1, $2, 'OWN-C-0001', 'MANUAL') RETURNING id, tenant_id`,
          [tenantCId, template[0].id],
        ),
      );
      expect(voucher).toHaveLength(1);
      expect(voucher[0].tenant_id).toBe(tenantCId);

      const ledger = returningRows(
        await runner.query(
          `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
           VALUES ($1, $2, 'ISSUED', 'SYSTEM') RETURNING id, tenant_id`,
          [tenantCId, voucher[0].id],
        ),
      );
      expect(ledger).toHaveLength(1);
      expect(ledger[0].tenant_id).toBe(tenantCId);
    });
  });

  it('rejects a tenant-bound runtime role inserting a foreign-tenant row into any of the three tables', async () => {
    // Each proof runs in its own rolled-back transaction: a rejected insert
    // aborts its transaction, so the proofs cannot share one.
    await asRuntimeRole(runtime, tenantCId, async (runner) => {
      await expect(
        runner.query(
          `INSERT INTO voucher_templates (tenant_id, name, value_type, value)
           VALUES ($1, 'foreign-template', 'FIXED_DISCOUNT', 25) RETURNING id`,
          [tenantDId],
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    await asRuntimeRole(runtime, tenantCId, async (runner) => {
      await expect(
        runner.query(
          `INSERT INTO vouchers (tenant_id, template_id, code, source)
           VALUES ($1, $2, 'foreign-voucher', 'MANUAL') RETURNING id`,
          [tenantDId, templateAId],
        ),
      ).rejects.toThrow(/row-level security/i);
    });

    await asRuntimeRole(runtime, tenantCId, async (runner) => {
      await expect(
        runner.query(
          `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
           VALUES ($1, $2, 'ISSUED', 'SYSTEM') RETURNING id`,
          [tenantDId, voucherAId],
        ),
      ).rejects.toThrow(/row-level security/i);
    });
  });

  it('lets tenant A mutate its own template and run a D5 reserve/reset transition on its own voucher', async () => {
    await asRuntimeRole(runtime, tenantAId, async (runner) => {
      const updated = returningRows(
        await runner.query(
          `UPDATE voucher_templates SET is_active = false WHERE id = $1 RETURNING id`,
          [templateAId],
        ),
      );
      expect(updated.map((r) => r.id)).toEqual([templateAId]);
      await runner.query(
        `UPDATE voucher_templates SET is_active = true WHERE id = $1`,
        [templateAId],
      );

      // D5 two-step redemption: ACTIVE → RESERVED (TTL) and back to ACTIVE.
      const reserved = returningRows(
        await runner.query(
          `UPDATE vouchers
              SET status = 'RESERVED', reserved_at = now(), reserved_until = now() + interval '5 minutes'
            WHERE id = $1 RETURNING id`,
          [voucherAId],
        ),
      );
      expect(reserved.map((r) => r.id)).toEqual([voucherAId]);
      const reset = returningRows(
        await runner.query(
          `UPDATE vouchers
              SET status = 'ACTIVE', reserved_at = NULL, reserved_until = NULL
            WHERE id = $1 RETURNING id`,
          [voucherAId],
        ),
      );
      expect(reset.map((r) => r.id)).toEqual([voucherAId]);
    });
  });

  it('stops tenant A’s UPDATE and DELETE from touching tenant B’s rows on templates and vouchers', async () => {
    await asRuntimeRole(runtime, tenantAId, async (runner) => {
      const updated = returningRows(
        await runner.query(
          `UPDATE vouchers SET status = 'VOID' WHERE id = $1 RETURNING id`,
          [voucherBId],
        ),
      );
      expect(updated).toEqual([]);

      const deleted = returningRows(
        await runner.query(`DELETE FROM vouchers WHERE id = $1 RETURNING id`, [
          voucherBId,
        ]),
      );
      expect(deleted).toEqual([]);

      const templateUpdated = returningRows(
        await runner.query(
          `UPDATE voucher_templates SET is_active = false WHERE id = $1 RETURNING id`,
          [templateBId],
        ),
      );
      expect(templateUpdated).toEqual([]);
    });
  });

  it('keeps the voucher_transactions ledger append-only: UPDATE and DELETE affect 0 rows even for the owning tenant', async () => {
    await asRuntimeRole(runtime, tenantAId, async (runner) => {
      const updated = returningRows(
        await runner.query(
          `UPDATE voucher_transactions SET type = 'VOID' RETURNING id`,
        ),
      );
      expect(updated).toEqual([]);

      const deleted = returningRows(
        await runner.query(`DELETE FROM voucher_transactions RETURNING id`),
      );
      expect(deleted).toEqual([]);

      const ledger = (await runner.query(
        `SELECT count(*)::int AS count FROM voucher_transactions`,
      )) as Array<{ count: number }>;
      expect(ledger[0].count).toBe(1);
    });
  });

  it('cross-tenant-proofs the composite FKs on the migration-built schema', async () => {
    // Superuser-seeded writes (RLS bypasses) still cannot cross tenants: the
    // FK edges are tenant-composite, independent of the policies.
    await expect(
      admin.query(
        `INSERT INTO vouchers (tenant_id, template_id, code, source)
         VALUES ($1, $2, 'x-tenant', 'MANUAL')`,
        [tenantAId, templateBId],
      ),
    ).rejects.toThrow(/fk_vouchers_template/);

    await expect(
      admin.query(
        `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
         VALUES ($1, $2, 'ISSUED', 'SYSTEM')`,
        [tenantAId, voucherBId],
      ),
    ).rejects.toThrow(/fk_voucher_transactions_voucher/);
  });
});
