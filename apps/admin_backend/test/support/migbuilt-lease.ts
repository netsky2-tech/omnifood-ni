import { DataSource } from 'typeorm';

/**
 * The fixture lease (issue #499/S3): the single implementation of the
 * ADVISORY-LOCK PROTOCOL documented in the header of
 * migration-built-schema.helper.ts — a session-level SHARED advisory lock on
 * the fixed key (955, 1), held by every live migration-built fixture from
 * before its `CREATE SCHEMA` until after its `dropAll()`, with EXCLUSIVE use
 * of the same key reserved for stale cleanup.
 *
 * Helpers that emit role/schema DDL OUTSIDE the fixture (the issue #470 RLS
 * test role, the entitlements scratch schema, suite-local isolated schemas)
 * used to run with no lease at all, so their DDL raced a parallel worker's
 * fixture teardown. `withSharedLease` lets them participate in the SAME
 * protocol instead of inventing a second one: it holds the SHARED (955, 1)
 * lock on a short-lived dedicated single-session connection for the duration
 * of `work` — acquired before, released after (always, in a finally), the
 * connection always closed — so the DDL runs under the same serialization a
 * live fixture enjoys without pinning a lease on the caller's own
 * connections. It deliberately never touches the EXCLUSIVE key: only
 * `staleCleanup` may take it, and only via the non-blocking
 * `pg_try_advisory_lock`, so a SHARED acquirer here can only ever wait
 * behind a finishing cleanup, never deadlock with it.
 */
export const MIGBUILT_LOCK_KEY_CLASS = 955;
export const MIGBUILT_LOCK_KEY_OBJECT = 1;
/**
 * Second key object of the same lease, owned exclusively by the
 * `CREATE EXTENSION` serialization inside the fixture (issue #499/S2) so
 * that serializing extension DDL never contends with the (955, 1) fixture
 * lease itself.
 */
export const MIGBUILT_EXTENSION_LOCK_KEY_OBJECT = 2;

const leaseConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

/**
 * One pinned single-session connection for the lease. Session-level
 * advisory locks are tied to one specific backend session, so — exactly like
 * the fixture's own lock session (see the LOAD-BEARING DETAIL in the
 * helper's ADVISORY-LOCK PROTOCOL note) — the pool must be `max: 1` with
 * idle reaping disabled: a multi-connection pool could move queries to
 * different sessions, and a reaped session would silently release the lock.
 */
export function openLeaseSession(): DataSource {
  return new DataSource({
    type: 'postgres',
    ...leaseConnection,
    extra: {
      max: 1,
      // Never reap the pinned lease session while it idles between lock
      // operations (pg Pool's default is 10 s): a reaped session would
      // silently release the advisory lock mid-DDL.
      idleTimeoutMillis: 2147483647,
    },
  });
}

/** Takes the session-level SHARED (955, 1) lease on `session`. */
export async function acquireSharedLease(session: DataSource): Promise<void> {
  await session.query('SELECT pg_advisory_lock_shared($1, $2)', [
    MIGBUILT_LOCK_KEY_CLASS,
    MIGBUILT_LOCK_KEY_OBJECT,
  ]);
}

/** Releases the session-level SHARED (955, 1) lease on `session`. */
export async function releaseSharedLease(session: DataSource): Promise<void> {
  await session.query('SELECT pg_advisory_unlock_shared($1, $2)', [
    MIGBUILT_LOCK_KEY_CLASS,
    MIGBUILT_LOCK_KEY_OBJECT,
  ]);
}

/**
 * Runs `work` while this run holds the SHARED (955, 1) lease on a
 * short-lived dedicated single-session connection: acquire before, release
 * after (always, in a finally), the connection always closed. Destroying
 * the session releases every session-level advisory lock even when the
 * explicit unlock failed, so the lease cannot outlive the call.
 */
export async function withSharedLease<T>(work: () => Promise<T>): Promise<T> {
  const session = openLeaseSession();
  try {
    await session.initialize();
    await acquireSharedLease(session);
    return await work();
  } finally {
    try {
      await releaseSharedLease(session);
    } catch {
      // destroying the session below releases every session-level advisory
      // lock anyway; the original error, if any, takes precedence
    }
    try {
      await session.destroy();
    } catch {
      // same backstop: session end releases the lock regardless
    }
  }
}
