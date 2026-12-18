import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { CreateVouchers1812200000000 } from './1812200000000-CreateVouchers';
import { EnforceVouchersRls1812300000000 } from './1812300000000-EnforceVouchersRls';

/**
 * Issue #924 (S3/S9, D6) — real PostgreSQL proof for the EnforceVouchersRls
 * migration, run on top of the REAL CreateVouchers tables inside an isolated
 * scratch schema: exact per-command policy sets (SIUD / SIU / SI), ENABLE +
 * FORCE under a NOSUPERUSER NOBYPASSRLS runtime role, tenant isolation for
 * all three tables, and the append-only ledger verdict.
 *
 * The runtime role owns nothing and holds ordinary DML grants; every query
 * it makes is subject to the migrated policies. The connection acting as the
 * role is the superuser session narrowed with SET ROLE — the same pattern as
 * 1811300000000-EnforceCashierSessionsRls.db.spec.ts. Full end-to-end
 * isolation against the migration-built schema (all migrations, seeded
 * tenants) lives in test/vouchers/vouchers-rls.db.e2e-spec.ts.
 */
describe('EnforceVouchersRls1812300000000 (real PG, NOSUPERUSER NOBYPASSRLS)', () => {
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

  it('enforces the exact SIUD/SIU/SI policy sets with tenant isolation and an append-only ledger', async () => {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const schema = `vchrls_${suffix}`;
    const role = `vchrls_role_${suffix}`;
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const createMigration = new CreateVouchers1812200000000();
    const rlsMigration = new EnforceVouchersRls1812300000000();

    const qr = ds.createQueryRunner();
    await qr.connect();

    try {
      await qr.query(`CREATE SCHEMA "${schema}"`);
      await qr.query(`SET search_path TO "${schema}"`);
      await qr.query(`CREATE ROLE "${role}" NOSUPERUSER NOBYPASSRLS NOLOGIN`);
      await qr.query(`GRANT USAGE ON SCHEMA "${schema}" TO "${role}"`);

      // Real parents (tenants) and the real create migration's tables, so the
      // RLS migration runs against exactly what it will meet in production.
      await qr.query(`CREATE TABLE tenants (id uuid PRIMARY KEY)`);
      await qr.query(`INSERT INTO tenants (id) VALUES ($1), ($2)`, [
        tenantA,
        tenantB,
      ]);
      await createMigration.up(qr);

      // Seed probe rows through the superuser (RLS not yet forced): one
      // template, one voucher with the SAME opaque code, one ledger entry
      // per tenant. The same-code pair is the vacuity guard: without RLS
      // both tenants' rows are mutually visible.
      const templateA = (
        (
          await qr.query(
            `INSERT INTO voucher_templates (tenant_id, name, value_type, value)
           VALUES ($1, 'Cupón compartido', 'PERCENTAGE_DISCOUNT', 10) RETURNING id`,
            [tenantA],
          )
        )[0] as { id: string }
      ).id;
      const templateB = (
        (
          await qr.query(
            `INSERT INTO voucher_templates (tenant_id, name, value_type, value)
           VALUES ($1, 'Cupón compartido', 'PERCENTAGE_DISCOUNT', 10) RETURNING id`,
            [tenantB],
          )
        )[0] as { id: string }
      ).id;
      const voucherA = (
        (
          await qr.query(
            `INSERT INTO vouchers (tenant_id, template_id, code, source)
           VALUES ($1, $2, 'SHARED-AB34', 'MANUAL') RETURNING id`,
            [tenantA, templateA],
          )
        )[0] as { id: string }
      ).id;
      const voucherB = (
        (
          await qr.query(
            `INSERT INTO vouchers (tenant_id, template_id, code, source)
           VALUES ($1, $2, 'SHARED-AB34', 'MANUAL') RETURNING id`,
            [tenantB, templateB],
          )
        )[0] as { id: string }
      ).id;
      await qr.query(
        `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
         VALUES ($1, $2, 'ISSUED', 'SYSTEM')`,
        [tenantA, voucherA],
      );
      await qr.query(
        `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
         VALUES ($1, $2, 'ISSUED', 'SYSTEM')`,
        [tenantB, voucherB],
      );

      await rlsMigration.up(qr);
      // Idempotent double-run (scenario-2 replay).
      await rlsMigration.up(qr);

      // 1) ENABLE + FORCE on all three tables.
      const flags = (await qr.query(
        `SELECT c.relname, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = $1
            AND c.relname IN ('voucher_templates', 'vouchers', 'voucher_transactions')
          ORDER BY c.relname`,
        [schema],
      )) as Array<{ relname: string; enabled: boolean; forced: boolean }>;
      expect(flags).toEqual([
        { relname: 'voucher_templates', enabled: true, forced: true },
        { relname: 'voucher_transactions', enabled: true, forced: true },
        { relname: 'vouchers', enabled: true, forced: true },
      ]);

      // 2) EXACT policy sets: SIUD / SIU / SI. An extra policy would widen
      //    access beyond the tenant contract, a missing one narrows it.
      const policies = (await qr.query(
        `SELECT tablename, cmd FROM pg_policies
          WHERE schemaname = $1
            AND tablename IN ('voucher_templates', 'vouchers', 'voucher_transactions')
          ORDER BY tablename, cmd`,
        [schema],
      )) as Array<{ tablename: string; cmd: string }>;
      expect(policies).toEqual([
        { tablename: 'voucher_templates', cmd: 'DELETE' },
        { tablename: 'voucher_templates', cmd: 'INSERT' },
        { tablename: 'voucher_templates', cmd: 'SELECT' },
        { tablename: 'voucher_templates', cmd: 'UPDATE' },
        { tablename: 'voucher_transactions', cmd: 'INSERT' },
        { tablename: 'voucher_transactions', cmd: 'SELECT' },
        { tablename: 'vouchers', cmd: 'INSERT' },
        { tablename: 'vouchers', cmd: 'SELECT' },
        { tablename: 'vouchers', cmd: 'UPDATE' },
      ]);

      // 3) The runtime role is a non-owner with ordinary DML grants.
      await qr.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${schema}" TO "${role}"`,
      );

      const unboundQr = ds.createQueryRunner();
      await unboundQr.connect();
      try {
        await unboundQr.query(`SET search_path TO "${schema}"`);
        await unboundQr.query(`SET ROLE "${role}"`);
        for (const table of [
          'voucher_templates',
          'vouchers',
          'voucher_transactions',
        ]) {
          const rows = (await unboundQr.query(
            `SELECT id FROM ${table}`,
          )) as unknown[];
          expect(rows).toHaveLength(0);
        }
      } finally {
        await unboundQr.query(`RESET ROLE`).catch(() => undefined);
        await unboundQr.release();
      }

      // 4) Tenant-bound isolation under the runtime role.
      await qr.query(`SET ROLE "${role}"`);
      await qr.query(`SELECT set_config('app.tenant_id', $1, false)`, [
        tenantA,
      ]);

      // Same-code probe: A sees exactly its own voucher, never B's.
      const sameCode = (await qr.query(
        `SELECT tenant_id FROM vouchers WHERE code = 'SHARED-AB34'`,
      )) as Array<{ tenant_id: string }>;
      expect(sameCode).toEqual([{ tenant_id: tenantA }]);

      const aTemplates = (await qr.query(
        `SELECT count(*)::int AS n FROM voucher_templates`,
      )) as Array<{ n: number }>;
      expect(aTemplates[0].n).toBe(1);
      const aLedger = (await qr.query(
        `SELECT count(*)::int AS n FROM voucher_transactions`,
      )) as Array<{ n: number }>;
      expect(aLedger[0].n).toBe(1);

      // Own-tenant inserts are the WITH CHECK halves passing.
      await qr.query(
        `INSERT INTO vouchers (tenant_id, template_id, code, source)
         VALUES ($1, $2, 'OWN-A-01', 'MANUAL')`,
        [tenantA, templateA],
      );
      await qr.query(
        `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
         VALUES ($1, $2, 'ISSUED', 'SYSTEM')`,
        [tenantA, templateA === voucherA ? voucherA : voucherA],
      );

      // Forging another tenant's row fails closed on every table.
      await expect(
        qr.query(
          `INSERT INTO voucher_templates (tenant_id, name, value_type, value)
           VALUES ($1, 'forged', 'FIXED_DISCOUNT', 5)`,
          [tenantB],
        ),
      ).rejects.toThrow(/row-level security/i);
      await expect(
        qr.query(
          `INSERT INTO vouchers (tenant_id, template_id, code, source)
           VALUES ($1, $2, 'forged', 'MANUAL')`,
          [tenantB, templateB],
        ),
      ).rejects.toThrow(/row-level security/i);
      await expect(
        qr.query(
          `INSERT INTO voucher_transactions (tenant_id, voucher_id, type, actor_type)
           VALUES ($1, $2, 'ISSUED', 'SYSTEM')`,
          [tenantB, voucherB],
        ),
      ).rejects.toThrow(/row-level security/i);

      // 5) State tables mutate in place for their own tenant (S7/D5), but
      //    cross-tenant UPDATE/DELETE affect 0 rows, and the ledger is
      //    append-only even for its owning tenant (direct:SI).
      const reserveOwn = (await qr.query(
        `UPDATE vouchers
            SET status = 'RESERVED', reserved_at = now(), reserved_until = now() + interval '5 minutes'
          WHERE id = $1 RETURNING id`,
        [voucherA],
      )) as [Array<{ id: string }>, number];
      expect(reserveOwn[1]).toBe(1);
      await qr.query(
        `UPDATE vouchers SET status = 'ACTIVE', reserved_at = NULL, reserved_until = NULL WHERE id = $1`,
        [voucherA],
      );

      const crossUpdate = (await qr.query(
        `UPDATE vouchers SET status = 'VOID' WHERE id = $1 RETURNING id`,
        [voucherB],
      )) as [Array<{ id: string }>, number];
      expect(crossUpdate[1]).toBe(0);
      const crossDelete = (await qr.query(
        `DELETE FROM vouchers WHERE id = $1 RETURNING id`,
        [voucherB],
      )) as [Array<{ id: string }>, number];
      expect(crossDelete[1]).toBe(0);

      const ledgerUpdate = (await qr.query(
        `UPDATE voucher_transactions SET type = 'VOID' RETURNING id`,
      )) as [Array<{ id: string }>, number];
      expect(ledgerUpdate[1]).toBe(0);
      const ledgerDelete = (await qr.query(
        `DELETE FROM voucher_transactions RETURNING id`,
      )) as [Array<{ id: string }>, number];
      expect(ledgerDelete[1]).toBe(0);

      // 6) down() drops the policies and the FORCE bracket, keeps the data.
      await qr.query(`RESET ROLE`);
      await rlsMigration.down(qr);

      const policiesAfterDown = (await qr.query(
        `SELECT count(*)::int AS n FROM pg_policies
          WHERE schemaname = $1
            AND tablename IN ('voucher_templates', 'vouchers', 'voucher_transactions')`,
        [schema],
      )) as Array<{ n: number }>;
      expect(policiesAfterDown[0].n).toBe(0);

      const flagsAfterDown = (await qr.query(
        `SELECT c.relname, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = $1
            AND c.relname IN ('voucher_templates', 'vouchers', 'voucher_transactions')
          ORDER BY c.relname`,
        [schema],
      )) as Array<{ relname: string; enabled: boolean; forced: boolean }>;
      expect(flagsAfterDown).toEqual([
        { relname: 'voucher_templates', enabled: true, forced: false },
        { relname: 'voucher_transactions', enabled: true, forced: false },
        { relname: 'vouchers', enabled: true, forced: false },
      ]);

      // up() is replayable after down().
      await rlsMigration.up(qr);
      const policiesAfterReplay = (await qr.query(
        `SELECT count(*)::int AS n FROM pg_policies
          WHERE schemaname = $1
            AND tablename IN ('voucher_templates', 'vouchers', 'voucher_transactions')`,
        [schema],
      )) as Array<{ n: number }>;
      expect(policiesAfterReplay[0].n).toBe(9);
    } finally {
      await qr.query(`RESET ROLE`).catch(() => undefined);
      await qr.query(`RESET app.tenant_id`).catch(() => undefined);
      await qr.query(`SET search_path TO public`).catch(() => undefined);
      await qr
        .query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
        .catch(() => undefined);
      await qr.query(`DROP ROLE IF EXISTS "${role}"`).catch(() => undefined);
      await qr.release();
    }
  }, 60000);
});
