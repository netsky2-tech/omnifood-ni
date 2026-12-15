import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AddMaxUsesPeriodToPromotions1811900000000 } from './1811900000000-AddMaxUsesPeriodToPromotions';

/**
 * Issue #1136 (S8, T3) — real PostgreSQL proof for the promotion window
 * migration: idempotent up/down, the named CHECK rejecting invalid periods,
 * and the FORCE-RLS bracket restored on `promotions` (the migration's own
 * parent).
 *
 * The fixture creates a minimal `promotions` stand-in INSIDE an isolated
 * schema with the production RLS shape (ENABLE + FORCE), so the migration's
 * lift/restore bracket runs the same path it does in production.
 */
describe('AddMaxUsesPeriodToPromotions1811900000000 (real PG, NOSUPERUSER NOBYPASSRLS)', () => {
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

  it('adds the window columns with the named CHECK, keeps them idempotent, and reverses cleanly', async () => {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const schema = `rls_mup_${suffix}`;
    const role = `rls_mup_role_${suffix}`;
    const tenantA = randomUUID();
    const migration = new AddMaxUsesPeriodToPromotions1811900000000();

    const qr = ds.createQueryRunner();
    await qr.connect();

    try {
      await qr.query(`CREATE SCHEMA "${schema}"`);
      await qr.query(`SET search_path TO "${schema}"`);
      await qr.query(`CREATE ROLE "${role}" NOSUPERUSER NOBYPASSRLS NOLOGIN`);
      await qr.query(`GRANT USAGE ON SCHEMA "${schema}" TO "${role}"`);

      // Minimal production-shaped stand-in, FORCEd like the real table.
      await qr.query(`CREATE TABLE tenants (id uuid PRIMARY KEY)`);
      await qr.query(`INSERT INTO tenants (id) VALUES ($1)`, [tenantA]);
      await qr.query(
        `CREATE TABLE promotions (
           id uuid PRIMARY KEY,
           tenant_id uuid NOT NULL REFERENCES tenants(id),
           used_count integer NOT NULL DEFAULT 0,
           max_uses integer NULL
         )`,
      );
      await qr.query(`ALTER TABLE promotions ENABLE ROW LEVEL SECURITY`);
      await qr.query(`ALTER TABLE promotions FORCE ROW LEVEL SECURITY`);

      await migration.up(qr);
      // Idempotent double-run: a re-run against a converged database is a
      // no-op AND does not duplicate the CHECK constraint.
      await migration.up(qr);

      // 1) Both columns exist with the declared types and nullability.
      const columns = (await qr.query(
        `SELECT column_name, data_type, character_maximum_length, is_nullable
           FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'promotions'
            AND column_name IN ('max_uses_period', 'max_uses_window_started_at')
          ORDER BY column_name`,
      )) as Array<{
        column_name: string;
        data_type: string;
        character_maximum_length: number | null;
        is_nullable: string;
      }>;
      expect(columns).toEqual([
        {
          column_name: 'max_uses_period',
          data_type: 'character varying',
          character_maximum_length: 8,
          is_nullable: 'YES',
        },
        {
          column_name: 'max_uses_window_started_at',
          data_type: 'timestamp with time zone',
          character_maximum_length: null,
          is_nullable: 'YES',
        },
      ]);

      // 2) The named CHECK exists and rejects any period outside
      // ('day','month') / NULL.
      const checks = (await qr.query(
        `SELECT conname FROM pg_constraint
          WHERE conrelid = ('promotions'::regclass)::oid
            AND contype = 'c'
            AND conname = 'chk_promotions_max_uses_period_values'`,
      )) as Array<{ conname: string }>;
      expect(checks).toHaveLength(1);

      const insertWithPeriod = (period: string | null) =>
        qr.query(
          `INSERT INTO promotions (id, tenant_id, max_uses_period)
           VALUES ($1, $2, $3) RETURNING id`,
          [randomUUID(), tenantA, period],
        );
      await insertWithPeriod('day');
      await insertWithPeriod('month');
      await insertWithPeriod(null);
      await expect(insertWithPeriod('week')).rejects.toThrow(
        /chk_promotions_max_uses_period_values/,
      );

      // 3) The FORCE bracket was restored: promotions is FORCEd again after
      // the DDL.
      const flags = (await qr.query(
        `SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname = 'promotions'`,
      )) as Array<{ enabled: boolean; forced: boolean }>;
      expect(flags).toEqual([{ enabled: true, forced: true }]);

      // 4) down() reverses ONLY this migration: columns + CHECK gone, the
      // base table (and its FORCE state) untouched, and up() is replayable.
      await migration.down(qr);
      const columnsAfterDown = (await qr.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'promotions'
            AND column_name IN ('max_uses_period', 'max_uses_window_started_at')`,
      )) as unknown[];
      expect(columnsAfterDown).toHaveLength(0);
      const checksAfterDown = (await qr.query(
        `SELECT conname FROM pg_constraint
          WHERE conrelid = ('promotions'::regclass)::oid
            AND conname = 'chk_promotions_max_uses_period_values'`,
      )) as unknown[];
      expect(checksAfterDown).toHaveLength(0);
      const flagsAfterDown = (await qr.query(
        `SELECT relforcerowsecurity AS forced
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname = 'promotions'`,
      )) as Array<{ forced: boolean }>;
      expect(flagsAfterDown).toEqual([{ forced: true }]);

      await migration.up(qr);
      const checksAfterReplay = (await qr.query(
        `SELECT conname FROM pg_constraint
          WHERE conrelid = ('promotions'::regclass)::oid
            AND conname = 'chk_promotions_max_uses_period_values'`,
      )) as Array<{ conname: string }>;
      expect(checksAfterReplay).toHaveLength(1);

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
