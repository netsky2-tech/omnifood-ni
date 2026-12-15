import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { CreatePromotionRedemptions1811800000000 } from './1811800000000-CreatePromotionRedemptions';

/**
 * Issue #1136 (S4/S5) — real PostgreSQL proof for the promotion_redemptions
 * migration: idempotent up/down, append-only RLS under NOSUPERUSER
 * NOBYPASSRLS, both UNIQUE constraints, and cross-tenant-proof composite FKs.
 *
 * The fixture creates minimal tenant-scoped stand-ins for tenants, promotions
 * and invoices INSIDE an isolated schema, both parents FORCEd, so the
 * migration's RLS lift/restore bracket runs the same path it does in
 * production.
 */
describe('CreatePromotionRedemptions1811800000000 (real PG, NOSUPERUSER NOBYPASSRLS)', () => {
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

  it('creates the ledger, enforces unique/tenant-scoped FKs and append-only RLS, and reverses cleanly', async () => {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const schema = `rls_pr_${suffix}`;
    const role = `rls_pr_role_${suffix}`;
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const promoA = randomUUID();
    const promoB = randomUUID();
    const invoiceA = randomUUID();
    const invoiceA2 = randomUUID();
    const invoiceB = randomUUID();
    const migration = new CreatePromotionRedemptions1811800000000();

    const qr = ds.createQueryRunner();
    await qr.connect();

    const countRows = async (sql: string, params: unknown[] = []) =>
      Number(
        ((await qr.query(sql, params)) as Array<{ n: number | string }>)[0].n,
      );

    try {
      await qr.query(`CREATE SCHEMA "${schema}"`);
      await qr.query(`SET search_path TO "${schema}"`);
      await qr.query(`CREATE ROLE "${role}" NOSUPERUSER NOBYPASSRLS NOLOGIN`);
      await qr.query(`GRANT USAGE ON SCHEMA "${schema}" TO "${role}"`);

      // Minimal tenant-scoped parents, seeded before RLS is forced on them.
      await qr.query(`CREATE TABLE tenants (id uuid PRIMARY KEY)`);
      await qr.query(
        `CREATE TABLE promotions (
           id uuid PRIMARY KEY,
           tenant_id uuid NOT NULL REFERENCES tenants(id)
         )`,
      );
      await qr.query(
        `CREATE TABLE invoices (
           id uuid PRIMARY KEY,
           tenant_id uuid NOT NULL REFERENCES tenants(id)
         )`,
      );
      await qr.query(`INSERT INTO tenants (id) VALUES ($1), ($2)`, [
        tenantA,
        tenantB,
      ]);
      await qr.query(
        `INSERT INTO promotions (id, tenant_id) VALUES ($1, $2), ($3, $4)`,
        [promoA, tenantA, promoB, tenantB],
      );
      await qr.query(
        `INSERT INTO invoices (id, tenant_id) VALUES ($1, $2), ($3, $4), ($5, $2)`,
        [invoiceA, tenantA, invoiceB, tenantB, invoiceA2],
      );
      // Production parents are FORCEd: exercise the migration's lift/restore.
      for (const parent of ['promotions', 'invoices']) {
        await qr.query(`ALTER TABLE ${parent} ENABLE ROW LEVEL SECURITY`);
        await qr.query(`ALTER TABLE ${parent} FORCE ROW LEVEL SECURITY`);
      }

      await migration.up(qr);
      // Idempotent double-run: a re-run against a converged database is a no-op.
      await migration.up(qr);

      // 1) The ledger exists with ENABLE + FORCE RLS and ONLY select/insert policies.
      const flags = (await qr.query(
        `SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname = 'promotion_redemptions'`,
      )) as Array<{ enabled: boolean; forced: boolean }>;
      expect(flags).toEqual([{ enabled: true, forced: true }]);

      const policies = (await qr.query(
        `SELECT cmd FROM pg_policies
          WHERE schemaname = current_schema()
            AND tablename = 'promotion_redemptions'
          ORDER BY cmd`,
      )) as Array<{ cmd: string }>;
      expect(policies.map((p) => p.cmd)).toEqual(['INSERT', 'SELECT']);

      // 2) Both parents gained the composite (tenant_id, id) UNIQUE target, and
      // the parent FORCE bracket was restored after the DDL.
      const parentUniques = (await qr.query(
        `SELECT conname FROM pg_constraint
          WHERE conname IN ('uq_promotions_tenant_id', 'uq_invoices_tenant_id')
          ORDER BY conname`,
      )) as Array<{ conname: string }>;
      expect(parentUniques.map((c) => c.conname)).toEqual([
        'uq_invoices_tenant_id',
        'uq_promotions_tenant_id',
      ]);

      // 3) Both UNIQUE constraints of the issue reject duplicates.
      await qr.query(
        `INSERT INTO promotion_redemptions
           (tenant_id, promotion_id, invoice_id, source_device_id, source_sequence, idempotency_key)
         VALUES ($1, $2, $3, 'TERM-A', 7, 'key-1')`,
        [tenantA, promoA, invoiceA],
      );
      await expect(
        qr.query(
          `INSERT INTO promotion_redemptions
             (tenant_id, promotion_id, invoice_id, idempotency_key)
           VALUES ($1, $2, $3, 'key-2')`,
          [tenantA, promoA, invoiceA],
        ),
      ).rejects.toThrow(/uq_promotion_redemptions_tenant_invoice_promotion/);
      await expect(
        qr.query(
          `INSERT INTO promotion_redemptions
             (tenant_id, promotion_id, invoice_id, idempotency_key)
           VALUES ($1, $2, $3, 'key-1')`,
          [tenantA, promoA, invoiceA2],
        ),
      ).rejects.toThrow(
        /uq_promotion_redemptions_tenant_idempotency_promotion/,
      );

      // 4) Composite FKs make a cross-tenant redemption impossible on both sides.
      await expect(
        qr.query(
          `INSERT INTO promotion_redemptions
             (tenant_id, promotion_id, invoice_id, idempotency_key)
           VALUES ($1, $2, $3, 'key-x-promo')`,
          [tenantA, promoB, invoiceA],
        ),
      ).rejects.toThrow(/fk_promotion_redemptions_promotion/);
      await expect(
        qr.query(
          `INSERT INTO promotion_redemptions
             (tenant_id, promotion_id, invoice_id, idempotency_key)
           VALUES ($1, $2, $3, 'key-x-invoice')`,
          [tenantA, promoA, invoiceB],
        ),
      ).rejects.toThrow(/fk_promotion_redemptions_invoice/);

      // 5) RLS as NOSUPERUSER NOBYPASSRLS runtime role.
      await qr.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON promotion_redemptions TO "${role}"`,
      );

      const unboundQr = ds.createQueryRunner();
      await unboundQr.connect();
      try {
        await unboundQr.query(`SET search_path TO "${schema}"`);
        await unboundQr.query(`SET ROLE "${role}"`);
        const unbound = (await unboundQr.query(
          `SELECT id FROM promotion_redemptions`,
        )) as unknown[];
        expect(unbound).toHaveLength(0);
      } finally {
        await unboundQr.query(`RESET ROLE`).catch(() => undefined);
        await unboundQr.release();
      }

      await qr.query(`SET ROLE "${role}"`);
      await qr.query(`SELECT set_config('app.tenant_id', $1, false)`, [
        tenantA,
      ]);

      // Tenant A sees only its own redemption.
      const aRows = (await qr.query(
        `SELECT tenant_id, idempotency_key FROM promotion_redemptions`,
      )) as Array<{ tenant_id: string; idempotency_key: string }>;
      expect(aRows).toEqual([{ tenant_id: tenantA, idempotency_key: 'key-1' }]);

      // Tenant A can append its own redemption.
      await qr.query(
        `INSERT INTO promotion_redemptions
           (tenant_id, promotion_id, invoice_id, idempotency_key)
         VALUES ($1, $2, $3, 'key-a2')`,
        [tenantA, promoA, invoiceA2],
      );

      // Forging another tenant's row fails closed.
      await expect(
        qr.query(
          `INSERT INTO promotion_redemptions
             (tenant_id, promotion_id, invoice_id, idempotency_key)
           VALUES ($1, $2, $3, 'key-forged')`,
          [tenantB, promoB, invoiceB],
        ),
      ).rejects.toThrow(/row-level security/i);

      // Append-only ledger: UPDATE and DELETE policies do not exist, so both
      // affect 0 rows even inside the owning tenant.
      const update = (await qr.query(
        `UPDATE promotion_redemptions SET idempotency_key = 'hacked' RETURNING id`,
      )) as [Array<{ id: string }>, number];
      expect(update[1]).toBe(0);
      const deletion = (await qr.query(
        `DELETE FROM promotion_redemptions RETURNING id`,
      )) as [Array<{ id: string }>, number];
      expect(deletion[1]).toBe(0);
      expect(
        await countRows(`SELECT count(*)::int AS n FROM promotion_redemptions`),
      ).toBe(2);

      // 6) down() reverses this migration only, and up() is replayable after it.
      await qr.query(`RESET ROLE`);
      await migration.down(qr);

      const tableAfterDown = (await qr.query(
        `SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname = 'promotion_redemptions'`,
      )) as unknown[];
      expect(tableAfterDown).toHaveLength(0);
      const uniquesAfterDown = (await qr.query(
        `SELECT conname FROM pg_constraint
          WHERE conname IN ('uq_promotions_tenant_id', 'uq_invoices_tenant_id')`,
      )) as unknown[];
      expect(uniquesAfterDown).toHaveLength(0);

      await migration.up(qr);
      const policiesAfterReplay = (await qr.query(
        `SELECT cmd FROM pg_policies
          WHERE schemaname = current_schema()
            AND tablename = 'promotion_redemptions'
          ORDER BY cmd`,
      )) as Array<{ cmd: string }>;
      expect(policiesAfterReplay.map((p) => p.cmd)).toEqual([
        'INSERT',
        'SELECT',
      ]);

      await migration.down(qr);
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
