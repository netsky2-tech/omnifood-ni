import { DataSource } from 'typeorm';
import { withSharedLease } from './migbuilt-lease';
import { createMigrationBuiltSchemaFixture } from './migration-built-schema.helper';

/**
 * Regression for issue #499 (S1): the migration-built fixture's teardown
 * used to run `REVOKE CONNECT ON DATABASE "<db>" FROM "<role>"` for its
 * three roles inside `dropAll`. The helper never grants CONNECT (it comes
 * from PUBLIC; an explicit grant would create the pg_shdepend entry that
 * blocks DROP ROLE), so every one of those REVOKEs removed a privilege the
 * role never had — yet a no-op REVOKE still performs a heap update on the
 * SHARED `pg_database` row (verified on PostgreSQL 16: `xmin` bumps on a
 * REVOKE that changes nothing at all). Two parallel jest workers therefore
 * updated the same shared catalog row concurrently and collided with
 * `tuple concurrently updated` exactly at `dropAll` (CI run 49881610092,
 * PR #1151: teardown failure, not an assertion failure).
 *
 * Observable rule pinned here: a fixture teardown performs NO statement
 * against the shared database ACL. Because the revoked privilege never
 * existed, the write is invisible in `datacl` — the deterministic observable
 * is the row version itself: the `pg_database` row of the database the
 * fixture runs in must carry the same `xmin` (and the same `datacl`) after
 * `close()` as it did before it. Before the fix this fails because
 * `close()` bumps `xmin` once per role; after the fix nothing in the
 * teardown path touches the shared row (the REVOKE inside `staleCleanup`
 * stays: it runs under the EXCLUSIVE lease key, where no other teardown can
 * be concurrent, and it serves legacy roles that DO carry a CONNECT grant).
 *
 * The measurement holds the SHARED (955, 1) lease for its whole window so a
 * parallel worker's `staleCleanup` (the only remaining REVOKE, EXCLUSIVE on
 * the same key) cannot interleave and bump the row: the tripwire measures
 * this teardown, not another worker's cleanup.
 */

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

interface SharedDatabaseRowState {
  readonly xmin: string;
  readonly datacl: unknown;
}

const sharedDatabaseRowState = async (
  observer: DataSource,
): Promise<SharedDatabaseRowState> => {
  const rows = await observer.query<Array<{ xmin: string; datacl: unknown }>>(
    `SELECT xmin::text AS xmin, datacl
       FROM pg_database
      WHERE datname = current_database()`,
  );
  return { xmin: rows[0].xmin, datacl: rows[0].datacl };
};

describe('migration-built fixture teardown — no writes to the shared database ACL (issue #499 S1)', () => {
  jest.setTimeout(180000);

  it('close() leaves the shared pg_database row (xmin and datacl) untouched', async () => {
    await withSharedLease(async () => {
      const observer = new DataSource({
        type: 'postgres',
        ...postgresConnection,
        extra: { max: 1, idleTimeoutMillis: 2147483647 },
      });
      await observer.initialize();
      try {
        const fixture = await createMigrationBuiltSchemaFixture();
        const before = await sharedDatabaseRowState(observer);
        let closeError: unknown;
        try {
          await fixture.close();
        } catch (error) {
          closeError = error;
        }
        const after = await sharedDatabaseRowState(observer);

        expect(after.xmin).toBe(before.xmin);
        expect(after.datacl).toEqual(before.datacl);
        if (closeError !== undefined) throw closeError;
      } finally {
        await observer.destroy();
      }
    });
  });
});
