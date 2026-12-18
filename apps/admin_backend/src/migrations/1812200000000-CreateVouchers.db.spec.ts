import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { CreateVouchers1812200000000 } from './1812200000000-CreateVouchers';

/**
 * Issue #924 (S6/S7/S9, D1) — real PostgreSQL proof for the CreateVouchers
 * migration: idempotent up/down, the D1 MVP CHECK constraints, the
 * per-tenant unique code, and the cross-tenant-proof composite FKs.
 *
 * The fixture builds an isolated scratch schema with a minimal `tenants`
 * parent and runs the REAL migration class. RLS is deliberately NOT asserted
 * here: per D6 the policy work lives in
 * 1812300000000-EnforceVouchersRls, and this spec pins the split by
 * asserting the tables are born with row-level security DISABLED.
 */
describe('CreateVouchers1812200000000 (real PostgreSQL)', () => {
  let ds: DataSource;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      host: process.env.DB_HOST?.trim() || '127.0.0.1',
      port: Number(process.env.DB_PORT?.trim() || 5432),
      username: process.env.DB_USERNAME?.trim() || 'postgres',
      password: process.env.DB_PASSWORD?.trim() || 'postgres',
      database: process.env.DB_DATABASE?.trim() || 'omnifood',
      synchronize: false,
    });
    await ds.initialize();
  });

  afterAll(async () => {
    if (ds?.isInitialized) {
      await ds.destroy();
    }
  });

  it('creates the three voucher tables with D1 CHECKs, per-tenant code uniqueness and composite tenant FKs, and reverses cleanly', async () => {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const schema = `vch_${suffix}`;
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const migration = new CreateVouchers1812200000000();

    const qr = ds.createQueryRunner();
    await qr.connect();

    try {
      await qr.query(`CREATE SCHEMA "${schema}"`);
      await qr.query(`SET search_path TO "${schema}"`);
      await qr.query(`CREATE TABLE tenants (id uuid PRIMARY KEY)`);
      await qr.query(`INSERT INTO tenants (id) VALUES ($1), ($2)`, [
        tenantA,
        tenantB,
      ]);

      await migration.up(qr);
      // Idempotent double-run: a re-run against a converged database is a no-op.
      await migration.up(qr);

      // 1) All three tables exist — with row-level security still DISABLED:
      //    the policy work belongs to 1812300000000-EnforceVouchersRls (D6).
      const tables = (await qr.query(
        `SELECT c.relname, c.relrowsecurity AS rls
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = $1
            AND c.relname IN ('voucher_templates', 'vouchers', 'voucher_transactions')
          ORDER BY c.relname`,
        [schema],
      )) as Array<{ relname: string; rls: boolean }>;
      expect(tables).toEqual([
        { relname: 'voucher_templates', rls: false },
        { relname: 'voucher_transactions', rls: false },
        { relname: 'vouchers', rls: false },
      ]);

      // 2) The structural constraints exist under their declared names.
      const constraints = (await qr.query(
        `SELECT conname FROM pg_constraint
          WHERE conname IN (
            'uq_voucher_templates_tenant_id',
            'uq_vouchers_tenant_id',
            'uq_vouchers_tenant_code',
            'fk_voucher_templates_tenant',
            'fk_vouchers_tenant',
            'fk_vouchers_template',
            'fk_voucher_transactions_tenant',
            'fk_voucher_transactions_voucher'
          )
          ORDER BY conname`,
      )) as Array<{ conname: string }>;
      expect(constraints.map((c) => c.conname).sort()).toEqual(
        [
          'fk_voucher_templates_tenant',
          'fk_voucher_transactions_tenant',
          'fk_voucher_transactions_voucher',
          'fk_vouchers_tenant',
          'fk_vouchers_template',
          'uq_voucher_templates_tenant_id',
          'uq_vouchers_tenant_code',
          'uq_vouchers_tenant_id',
        ].sort(),
      );

      // 3) D1 MVP cut: the CHECK constraints reject what phase 2 would add.
      await expect(
        qr.query(
          `INSERT INTO voucher_templates (tenant_id, name, value_type, value)
           VALUES ($1, 'free-item', 'FREE_ITEM', 1)`,
          [tenantA],
        ),
      ).rejects.toThrow(/voucher_templates_value_type_check/i);
      await expect(
        qr.query(
          `INSERT INTO voucher_templates (tenant_id, name, value_type, value, usage_policy)
           VALUES ($1, 'multi', 'FIXED_DISCOUNT', 5, 'multi_use')`,
          [tenantA],
        ),
      ).rejects.toThrow(/usage_policy_check/i);
      await expect(
        qr.query(
          `INSERT INTO voucher_templates (tenant_id, name, value_type, value)
           VALUES ($1, 'free', 'FIXED_DISCOUNT', 0)`,
          [tenantA],
        ),
      ).rejects.toThrow(/voucher_templates_value_check/i);

      // A valid template per tenant, seeded for the voucher probes.
      const templateA = (
        (
          await qr.query(
            `INSERT INTO voucher_templates (tenant_id, name, value_type, value, validity_days)
           VALUES ($1, 'Cupón de evento', 'PERCENTAGE_DISCOUNT', 10, 30)
           RETURNING id`,
            [tenantA],
          )
        )[0] as { id: string }
      ).id;
      const templateB = (
        (
          await qr.query(
            `INSERT INTO voucher_templates (tenant_id, name, value_type, value, validity_days)
           VALUES ($1, 'Cupón de evento', 'PERCENTAGE_DISCOUNT', 10, 30)
           RETURNING id`,
            [tenantB],
          )
        )[0] as { id: string }
      ).id;

      // 4) S7/D5 lifecycle CHECKs on vouchers.
      await expect(
        qr.query(
          `INSERT INTO vouchers (tenant_id, template_id, code, source, status)
           VALUES ($1, $2, 'X1', 'MANUAL', 'BURNED')`,
          [tenantA, templateA],
        ),
      ).rejects.toThrow(/vouchers_status_check/i);
      await expect(
        qr.query(
          `INSERT INTO vouchers (tenant_id, template_id, code, source)
           VALUES ($1, $2, 'X2', 'RULE')`,
          [tenantA, templateA],
        ),
      ).rejects.toThrow(/vouchers_source_check/i);

      // The same opaque code MAY exist in two tenants (unique is per tenant).
      await qr.query(
        `INSERT INTO vouchers (tenant_id, template_id, code, source, expires_at)
         VALUES ($1, $2, 'EVT-2026-AB34', 'BATCH', now() + interval '30 days')`,
        [tenantA, templateA],
      );
      await qr.query(
        `INSERT INTO vouchers (tenant_id, template_id, code, source, expires_at)
         VALUES ($1, $2, 'EVT-2026-AB34', 'BATCH', now() + interval '30 days')`,
        [tenantB, templateB],
      );
      // …but never twice in one tenant.
      await expect(
        qr.query(
          `INSERT INTO vouchers (tenant_id, template_id, code, source)
           VALUES ($1, $2, 'EVT-2026-AB34', 'MANUAL')`,
          [tenantA, templateA],
        ),
      ).rejects.toThrow(/uq_vouchers_tenant_code/);

      // 5) Composite FKs make a cross-tenant reference impossible on both edges.
      await expect(
        qr.query(
          `INSERT INTO vouchers (tenant_id, template_id, code, source)
           VALUES ($1, $2, 'X3', 'MANUAL')`,
          [tenantA, templateB],
        ),
      ).rejects.toThrow(/fk_vouchers_template/);

      const voucherA = (
        (
          await qr.query(
            `SELECT id FROM vouchers WHERE tenant_id = $1 LIMIT 1`,
            [tenantA],
          )
        )[0] as { id: string }
      ).id;
      const voucherB = (
        (
          await qr.query(
            `SELECT id FROM vouchers WHERE tenant_id = $1 LIMIT 1`,
            [tenantB],
          )
        )[0] as { id: string }
      ).id;

      await qr.query(
        `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
         VALUES ($1, $2, 'ISSUED', 'SYSTEM')`,
        [tenantA, voucherA],
      );
      await expect(
        qr.query(
          `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
           VALUES ($1, $2, 'ISSUED', 'SYSTEM')`,
          [tenantA, voucherB],
        ),
      ).rejects.toThrow(/fk_voucher_transactions_voucher/);
      await expect(
        qr.query(
          `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
           VALUES ($1, $2, 'STOLEN', 'SYSTEM')`,
          [tenantA, voucherA],
        ),
      ).rejects.toThrow(/voucher_transactions_type_check/i);

      // 6) down() reverses this migration only; up() is replayable after it.
      await migration.down(qr);
      const tablesAfterDown = (await qr.query(
        `SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = $1
            AND c.relname IN ('voucher_templates', 'vouchers', 'voucher_transactions')`,
        [schema],
      )) as unknown[];
      expect(tablesAfterDown).toHaveLength(0);

      await migration.up(qr);
      const tablesAfterReplay = (await qr.query(
        `SELECT count(*)::int AS n FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1
           AND c.relname IN ('voucher_templates', 'vouchers', 'voucher_transactions')`,
        [schema],
      )) as Array<{ n: number }>;
      expect(tablesAfterReplay[0].n).toBe(3);

      await migration.down(qr);
    } finally {
      await qr.query(`SET search_path TO public`).catch(() => undefined);
      await qr
        .query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
        .catch(() => undefined);
      await qr.release();
    }
  }, 60000);
});
