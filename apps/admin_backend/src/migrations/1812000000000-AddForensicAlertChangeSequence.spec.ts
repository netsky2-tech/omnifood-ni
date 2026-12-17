import type { QueryRunner } from 'typeorm';
import { AddForensicAlertChangeSequence1812000000000 } from './1812000000000-AddForensicAlertChangeSequence';

/**
 * Issue #489 (S1, S6, S10 — D1/D7): the `forensic_alerts.change_seq`
 * migration.
 *
 * Unit-level shape contract (the migration's own SQL, mocked runner — the
 * real PostgreSQL behaviour is exercised by
 * test/sales/inbound-sync-forensic-alert-cursor.db.e2e-spec.ts and by every
 * db e2e suite that builds the full migration set):
 *
 * - up() creates the sequence, the BEFORE INSERT OR UPDATE trigger and the
 *   (tenant_id, change_seq) index IDEMPOTENTLY (`IF NOT EXISTS` /
 *   `CREATE OR REPLACE FUNCTION` / `DROP TRIGGER IF EXISTS`), adds the column
 *   with `ADD COLUMN IF NOT EXISTS`, backfills ONLY the `change_seq IS NULL`
 *   rows in `(created_at, id)` order, and only then sets the DEFAULT and
 *   NOT NULL — so a partially migrated database converges instead of failing
 *   (D7).
 * - the trigger function is `CREATE OR REPLACE`d and always overwrites
 *   `NEW.change_seq` with `nextval('forensic_alerts_change_seq')`, so every
 *   insert — including a later row with an older `created_at` — and every
 *   update (a `resolved_at` resolution) receives a strictly greater value
 *   (D1).
 * - up()/down() keep the FORCE-RLS lift/restore bracket:
 *   `forensic_alerts` is relforcerowsecurity = true (1809310000000) and the
 *   migration role is its table OWNER, so the backfill UPDATE would match
 *   zero rows under a NULL tenant predicate if run while FORCE is still set.
 * - down() reverses ONLY this migration's effect: index, trigger, function,
 *   column and sequence, each with `IF EXISTS`.
 */
describe('AddForensicAlertChangeSequence1812000000000', () => {
  type RecordedQuery = { sql: string; params?: unknown[] };

  function makeRunner(options: { alertsForced?: boolean } = {}): {
    runner: QueryRunner;
    recorded: RecordedQuery[];
  } {
    const recorded: RecordedQuery[] = [];
    const query = jest.fn(async (sql: string, params?: unknown[]) => {
      recorded.push({ sql, params });
      if (sql.includes('relforcerowsecurity')) {
        return [{ forced: options.alertsForced ?? true }];
      }
      return [];
    });
    return { runner: { query } as unknown as QueryRunner, recorded };
  }

  const squash = (sql: string): string => sql.replace(/\s+/g, ' ').trim();

  it('creates the sequence idempotently before any backfill on up', async () => {
    const { runner, recorded } = makeRunner();
    await new AddForensicAlertChangeSequence1812000000000().up(runner);

    const sequenceIndex = recorded.findIndex(({ sql }) =>
      squash(sql).includes(
        'CREATE SEQUENCE IF NOT EXISTS forensic_alerts_change_seq',
      ),
    );
    const backfillIndex = recorded.findIndex(({ sql }) =>
      sql.includes('change_seq IS NULL'),
    );
    expect(sequenceIndex).toBeGreaterThanOrEqual(0);
    expect(backfillIndex).toBeGreaterThan(sequenceIndex);
  });

  it('adds the column with ADD COLUMN IF NOT EXISTS (no default, no NOT NULL yet)', async () => {
    const { runner, recorded } = makeRunner();
    await new AddForensicAlertChangeSequence1812000000000().up(runner);

    const addColumn = recorded.find(({ sql }) =>
      squash(sql).includes(
        'ALTER TABLE forensic_alerts ADD COLUMN IF NOT EXISTS change_seq bigint',
      ),
    );
    expect(addColumn).toBeDefined();
    // NOT NULL and the DEFAULT are applied only AFTER the backfill, never in
    // the ADD COLUMN itself (D7's ordering).
    expect(addColumn?.sql).not.toContain('NOT NULL');
    expect(addColumn?.sql).not.toContain('DEFAULT');
  });

  it('backfills only NULL rows in (created_at, id) order on up', async () => {
    const { runner, recorded } = makeRunner();
    await new AddForensicAlertChangeSequence1812000000000().up(runner);

    const backfill = recorded.find(({ sql }) =>
      sql.includes('change_seq IS NULL'),
    );
    expect(backfill).toBeDefined();
    const normalized = squash(backfill?.sql ?? '');
    // nextval feeds the backfill so the pre-existing rows receive the first
    // sequence values, oldest alert first (D1).
    expect(normalized).toContain("nextval('forensic_alerts_change_seq')");
    expect(normalized).toContain('ORDER BY created_at ASC, id ASC');
    expect(normalized).toContain('WHERE change_seq IS NULL');
  });

  it('sets DEFAULT nextval and NOT NULL only after the backfill on up', async () => {
    const { runner, recorded } = makeRunner();
    await new AddForensicAlertChangeSequence1812000000000().up(runner);

    const backfillIndex = recorded.findIndex(({ sql }) =>
      sql.includes('change_seq IS NULL'),
    );
    const constraintIndex = recorded.findIndex(({ sql }) => {
      const normalized = squash(sql);
      return (
        normalized.includes(
          "SET DEFAULT nextval('forensic_alerts_change_seq')",
        ) && normalized.includes('SET NOT NULL')
      );
    });
    expect(backfillIndex).toBeGreaterThanOrEqual(0);
    expect(constraintIndex).toBeGreaterThan(backfillIndex);
  });

  it('creates the BEFORE INSERT OR UPDATE trigger via CREATE OR REPLACE function and DROP/CREATE TRIGGER on up', async () => {
    const { runner, recorded } = makeRunner();
    await new AddForensicAlertChangeSequence1812000000000().up(runner);

    const functionSql = recorded.find(({ sql }) =>
      squash(sql).includes(
        'CREATE OR REPLACE FUNCTION forensic_alerts_assign_change_seq()',
      ),
    );
    expect(functionSql).toBeDefined();
    expect(squash(functionSql?.sql ?? '')).toContain(
      "NEW.change_seq := nextval('forensic_alerts_change_seq')",
    );

    const dropIndex = recorded.findIndex(({ sql }) =>
      squash(sql).includes(
        'DROP TRIGGER IF EXISTS forensic_alerts_assign_change_seq ON forensic_alerts',
      ),
    );
    const createIndex = recorded.findIndex(({ sql }) =>
      squash(sql).includes('CREATE TRIGGER forensic_alerts_assign_change_seq'),
    );
    expect(dropIndex).toBeGreaterThanOrEqual(0);
    expect(createIndex).toBeGreaterThan(dropIndex);

    const triggerSql = squash(recorded[createIndex].sql);
    expect(triggerSql).toContain('BEFORE INSERT OR UPDATE ON forensic_alerts');
    expect(triggerSql).toContain('FOR EACH ROW');
  });

  it('creates the tenant change_seq index idempotently on up', async () => {
    const { runner, recorded } = makeRunner();
    await new AddForensicAlertChangeSequence1812000000000().up(runner);

    expect(
      recorded.some(({ sql }) =>
        squash(sql).includes(
          'CREATE INDEX IF NOT EXISTS idx_forensic_alerts_tenant_change_seq',
        ),
      ),
    ).toBe(true);
    expect(
      recorded.some(({ sql }) =>
        squash(sql).includes('ON forensic_alerts (tenant_id, change_seq)'),
      ),
    ).toBe(true);
  });

  it('lifts FORCE RLS before the writes and restores it after (up)', async () => {
    const { runner, recorded } = makeRunner({ alertsForced: true });
    await new AddForensicAlertChangeSequence1812000000000().up(runner);

    const liftIndex = recorded.findIndex(({ sql }) =>
      sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    const columnIndex = recorded.findIndex(({ sql }) =>
      sql.includes('ADD COLUMN IF NOT EXISTS change_seq'),
    );
    const restoreIndex = recorded.findIndex(
      ({ sql }) =>
        sql.includes('FORCE ROW LEVEL SECURITY') &&
        !sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    expect(liftIndex).toBeGreaterThanOrEqual(0);
    expect(columnIndex).toBeGreaterThan(liftIndex);
    expect(restoreIndex).toBeGreaterThan(columnIndex);
  });

  it('does not lift anything when forensic_alerts is not FORCEd (up stays a no-op bracket)', async () => {
    const { runner, recorded } = makeRunner({ alertsForced: false });
    await new AddForensicAlertChangeSequence1812000000000().up(runner);

    expect(
      recorded.some(({ sql }) => sql.includes('NO FORCE ROW LEVEL SECURITY')),
    ).toBe(false);
    expect(
      recorded.some(({ sql }) =>
        sql.includes('ADD COLUMN IF NOT EXISTS change_seq'),
      ),
    ).toBe(true);
  });

  it('drops the index, trigger, function, column and sequence with IF EXISTS on down', async () => {
    const { runner, recorded } = makeRunner();
    await new AddForensicAlertChangeSequence1812000000000().down(runner);

    const downSql = recorded.map(({ sql }) => squash(sql)).join('\n');
    expect(downSql).toContain(
      'DROP INDEX IF EXISTS idx_forensic_alerts_tenant_change_seq',
    );
    expect(downSql).toContain(
      'DROP TRIGGER IF EXISTS forensic_alerts_assign_change_seq ON forensic_alerts',
    );
    expect(downSql).toContain(
      'DROP FUNCTION IF EXISTS forensic_alerts_assign_change_seq()',
    );
    expect(downSql).toContain(
      'ALTER TABLE forensic_alerts DROP COLUMN IF EXISTS change_seq',
    );
    expect(downSql).toContain(
      'DROP SEQUENCE IF EXISTS forensic_alerts_change_seq',
    );
  });

  it('keeps the down() drops inside the FORCE-RLS bracket', async () => {
    const { runner, recorded } = makeRunner({ alertsForced: true });
    await new AddForensicAlertChangeSequence1812000000000().down(runner);

    const liftIndex = recorded.findIndex(({ sql }) =>
      sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    const dropColumnIndex = recorded.findIndex(({ sql }) =>
      sql.includes('DROP COLUMN IF EXISTS change_seq'),
    );
    const restoreIndex = recorded.findIndex(
      ({ sql }) =>
        sql.includes('FORCE ROW LEVEL SECURITY') &&
        !sql.includes('NO FORCE ROW LEVEL SECURITY'),
    );
    expect(liftIndex).toBeGreaterThanOrEqual(0);
    expect(dropColumnIndex).toBeGreaterThan(liftIndex);
    expect(restoreIndex).toBeGreaterThan(dropColumnIndex);
  });
});
