import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AddPromotionIdToInvoiceItems1812100000000 } from './1812100000000-AddPromotionIdToInvoiceItems';

/**
 * Issue #949 (S5, T1) — real PostgreSQL proof for the per-line promotion
 * traceability migration: idempotent up/down, the COMPOSITE tenant-scoped
 * FK rejecting a cross-tenant promotion id, the partial index, and the
 * FORCE-RLS bracket restored on both touched tables (`invoice_items` and
 * `promotions`, the FK's parent).
 *
 * The fixture creates minimal `tenants`/`promotions`/`invoice_items`
 * stand-ins INSIDE an isolated schema with the production RLS shape
 * (ENABLE + FORCE), so the migration's lift/restore bracket runs the same
 * path it does in production.
 */
describe('AddPromotionIdToInvoiceItems1812100000000 (real PG, NOSUPERUSER NOBYPASSRLS)', () => {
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

  async function createFixture(
    qr: ReturnType<DataSource['createQueryRunner']>,
    withUnique = true,
  ) {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const tenantA = randomUUID();
    const tenantB = randomUUID();

    await qr.query(`CREATE SCHEMA "rls_pii_${suffix}"`);
    await qr.query(`SET search_path TO "rls_pii_${suffix}"`);
    await qr.query(`CREATE TABLE tenants (id uuid PRIMARY KEY)`);
    await qr.query(`INSERT INTO tenants (id) VALUES ($1), ($2)`, [
      tenantA,
      tenantB,
    ]);
    // Production-shaped promotions stand-in: the composite
    // UNIQUE (tenant_id, id) added by
    // 1811800000000-CreatePromotionRedemptions is what makes the
    // tenant-scoped FK target legal at all.
    await qr.query(
      `CREATE TABLE promotions (
         id uuid PRIMARY KEY,
         tenant_id uuid NOT NULL REFERENCES tenants(id)
       )${withUnique ? '' : ' /* missing composite unique for the guard test */'}`,
    );
    if (withUnique) {
      await qr.query(
        `ALTER TABLE promotions
           ADD CONSTRAINT uq_promotions_tenant_id UNIQUE (tenant_id, id)`,
      );
    }
    await qr.query(`ALTER TABLE promotions ENABLE ROW LEVEL SECURITY`);
    await qr.query(`ALTER TABLE promotions FORCE ROW LEVEL SECURITY`);
    await qr.query(
      `CREATE TABLE invoice_items (
         id uuid PRIMARY KEY,
         tenant_id uuid NOT NULL REFERENCES tenants(id)
       )`,
    );
    await qr.query(`ALTER TABLE invoice_items ENABLE ROW LEVEL SECURITY`);
    await qr.query(`ALTER TABLE invoice_items FORCE ROW LEVEL SECURITY`);

    return {
      schema: `rls_pii_${suffix}`,
      tenantA,
      tenantB,
    };
  }

  it('adds the nullable promotion_id with the composite tenant-scoped FK, partial index, idempotent up and clean down', async () => {
    const qr = ds.createQueryRunner();
    await qr.connect();
    const migration = new AddPromotionIdToInvoiceItems1812100000000();
    let fixture: Awaited<ReturnType<typeof createFixture>> | undefined;

    try {
      fixture = await createFixture(qr);
      const { tenantA, tenantB } = fixture;

      const promoA = randomUUID();
      await qr.query(`INSERT INTO promotions (id, tenant_id) VALUES ($1, $2)`, [
        promoA,
        tenantA,
      ]);

      await migration.up(qr);
      // Idempotent double-run: a re-run against a converged database is a
      // clean no-op (no duplicate FK/index).
      await migration.up(qr);

      // 1) The column exists, uuid and nullable.
      const columns = (await qr.query(
        `SELECT data_type, is_nullable FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'invoice_items'
            AND column_name = 'promotion_id'`,
      )) as Array<{ data_type: string; is_nullable: string }>;
      expect(columns).toEqual([{ data_type: 'uuid', is_nullable: 'YES' }]);

      // 2) The FK is COMPOSITE (tenant_id, promotion_id) -> promotions
      //    (tenant_id, id).
      const fk = (await qr.query(
        `SELECT confkey, conkey FROM pg_constraint
          WHERE conrelid = ('invoice_items'::regclass)::oid
            AND contype = 'f'
            AND conname = 'fk_invoice_items_promotion'`,
      )) as Array<{ conkey: number[]; confkey: number[] }>;
      expect(fk).toHaveLength(1);

      // 3) Same-tenant insert with a promotion id succeeds; NULL succeeds
      //    (legacy rows stay NULL, no backfill).
      await qr.query(
        `INSERT INTO invoice_items (id, tenant_id, promotion_id)
         VALUES ($1, $2, $3), ($4, $2, NULL)`,
        [randomUUID(), tenantA, promoA, randomUUID()],
      );

      // 4) A cross-tenant promotion id is rejected by the composite FK.
      const promoB = randomUUID();
      await qr.query(`INSERT INTO promotions (id, tenant_id) VALUES ($1, $2)`, [
        promoB,
        tenantB,
      ]);
      await expect(
        qr.query(
          `INSERT INTO invoice_items (id, tenant_id, promotion_id)
           VALUES ($1, $2, $3)`,
          [randomUUID(), tenantA, promoB],
        ),
      ).rejects.toThrow(/fk_invoice_items_promotion/);

      // 5) The partial index covers the reporting scan.
      const index = (await qr.query(
        `SELECT indexdef FROM pg_indexes
          WHERE schemaname = current_schema()
            AND indexname = 'idx_invoice_items_tenant_promotion'`,
      )) as Array<{ indexdef: string }>;
      expect(index).toHaveLength(1);
      expect(index[0].indexdef).toContain('WHERE (promotion_id IS NOT NULL)');

      // 6) The FORCE bracket was restored on BOTH touched tables.
      const flags = (await qr.query(
        `SELECT c.relname, c.relforcerowsecurity AS forced
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema()
            AND c.relname IN ('invoice_items', 'promotions')
          ORDER BY c.relname`,
      )) as Array<{ relname: string; forced: boolean }>;
      expect(flags).toEqual([
        { relname: 'invoice_items', forced: true },
        { relname: 'promotions', forced: true },
      ]);

      // 7) down() reverses ONLY this migration: index, FK, column; the
      //    base tables and their FORCE state are untouched; up() replays.
      await migration.down(qr);
      const columnsAfterDown = (await qr.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'invoice_items'
            AND column_name = 'promotion_id'`,
      )) as unknown[];
      expect(columnsAfterDown).toHaveLength(0);
      const indexAfterDown = (await qr.query(
        `SELECT indexname FROM pg_indexes
          WHERE schemaname = current_schema()
            AND indexname = 'idx_invoice_items_tenant_promotion'`,
      )) as unknown[];
      expect(indexAfterDown).toHaveLength(0);
      const fkAfterDown = (await qr.query(
        `SELECT conname FROM pg_constraint
          WHERE conrelid = ('invoice_items'::regclass)::oid
            AND contype = 'f'
            AND conname = 'fk_invoice_items_promotion'`,
      )) as unknown[];
      expect(fkAfterDown).toHaveLength(0);

      await migration.up(qr);
      const columnsAfterReplay = (await qr.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'invoice_items'
            AND column_name = 'promotion_id'`,
      )) as unknown[];
      expect(columnsAfterReplay).toHaveLength(1);

      await migration.down(qr);
    } finally {
      await qr.query(`RESET app.tenant_id`).catch(() => undefined);
      await qr.query(`SET search_path TO public`).catch(() => undefined);
      if (fixture) {
        await qr
          .query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`)
          .catch(() => undefined);
      }
      await qr.release();
    }
  }, 60000);

  it('fails closed with a named error when promotions lacks UNIQUE (tenant_id, id) and leaves invoice_items untouched', async () => {
    const qr = ds.createQueryRunner();
    await qr.connect();
    const migration = new AddPromotionIdToInvoiceItems1812100000000();
    let fixture: Awaited<ReturnType<typeof createFixture>> | undefined;

    try {
      fixture = await createFixture(qr, false);

      await expect(migration.up(qr)).rejects.toThrow(
        /MISSING_COMPOSITE_UNIQUE/,
      );

      const columns = (await qr.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'invoice_items'
            AND column_name = 'promotion_id'`,
      )) as unknown[];
      expect(columns).toHaveLength(0);

      // D4 FORCE bracket on the failure path: both tables must still be
      // forced (the missing-unique abort must not leave RLS lifted).
      const forced = (await qr.query(
        `SELECT c.relname, c.relforcerowsecurity
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema()
            AND c.relname IN ('invoice_items', 'promotions')
          ORDER BY c.relname`,
      )) as Array<{ relname: string; relforcerowsecurity: boolean }>;
      expect(forced).toHaveLength(2);
      expect(forced.every((r) => r.relforcerowsecurity === true)).toBe(true);
    } finally {
      await qr.query(`RESET app.tenant_id`).catch(() => undefined);
      await qr.query(`SET search_path TO public`).catch(() => undefined);
      if (fixture) {
        await qr
          .query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`)
          .catch(() => undefined);
      }
      await qr.release();
    }
  }, 60000);
});
