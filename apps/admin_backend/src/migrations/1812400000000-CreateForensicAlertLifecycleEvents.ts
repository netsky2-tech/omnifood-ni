import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Issue #492 (T4, S4/S5/S6):
 * 1. Adds monotonic lifecycle projection columns to `forensic_alerts`
 *    (`lifecycle_status` active|acknowledged|resolved|superseded,
 *    `acknowledged_*`, `resolved_note`, `resolved_by_actor_id`,
 *    `last_lifecycle_event_id`, `last_lifecycle_acted_at`) and backfills
 *    `lifecycle_status = 'resolved'` for already-resolved alerts under a
 *    FORCE RLS lift/restore bracket.
 * 2. Creates the append-only `forensic_alert_lifecycle_events` table with
 *    unique idempotency `(tenant_id, idempotency_key)` and unique OHAC
 *    assertion consumption `(tenant_id, assertion_id)`.
 *
 * RLS is enforced in `1812500000000-EnforceForensicAlertLifecycleEventsRls`.
 */
const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class CreateForensicAlertLifecycleEvents1812400000000 implements MigrationInterface {
  name = 'CreateForensicAlertLifecycleEvents1812400000000';

  private async isForceRowLevelSecurity(
    runner: QueryRunner,
    table: string,
  ): Promise<boolean> {
    const rows = (await runner.query(
      `SELECT c.relforcerowsecurity AS forced
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema()
          AND c.relname = $1`,
      [table],
    )) as Array<{ forced: boolean }>;
    return rows.length > 0 && rows[0].forced === true;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const lifted: string[] = [];
    try {
      if (await this.isForceRowLevelSecurity(queryRunner, 'forensic_alerts')) {
        await queryRunner.query(
          `ALTER TABLE ${quoteIdentifier('forensic_alerts')} NO FORCE ROW LEVEL SECURITY`,
        );
        lifted.push('forensic_alerts');
      }

      await queryRunner.query(`
        ALTER TABLE forensic_alerts
          ADD COLUMN IF NOT EXISTS lifecycle_status varchar(32) NOT NULL DEFAULT 'active',
          ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz NULL,
          ADD COLUMN IF NOT EXISTS acknowledged_note varchar(500) NULL,
          ADD COLUMN IF NOT EXISTS acknowledged_by_actor_id uuid NULL,
          ADD COLUMN IF NOT EXISTS resolved_note varchar(500) NULL,
          ADD COLUMN IF NOT EXISTS resolved_by_actor_id uuid NULL,
          ADD COLUMN IF NOT EXISTS last_lifecycle_event_id uuid NULL,
          ADD COLUMN IF NOT EXISTS last_lifecycle_acted_at timestamptz NULL;

        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = 'chk_forensic_alerts_lifecycle_status'
          ) THEN
            ALTER TABLE forensic_alerts
              ADD CONSTRAINT chk_forensic_alerts_lifecycle_status
              CHECK (lifecycle_status IN ('active', 'acknowledged', 'resolved', 'superseded'));
          END IF;
        END $$;

        UPDATE forensic_alerts
           SET lifecycle_status = 'resolved',
               last_lifecycle_acted_at = COALESCE(last_lifecycle_acted_at, resolved_at)
         WHERE resolved_at IS NOT NULL
           AND lifecycle_status = 'active';
      `);
    } finally {
      for (const table of lifted) {
        await queryRunner.query(
          `ALTER TABLE ${quoteIdentifier(table)} FORCE ROW LEVEL SECURITY`,
        );
      }
    }

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS forensic_alert_lifecycle_events (
        id uuid PRIMARY KEY,
        tenant_id uuid NOT NULL,
        alert_id uuid NOT NULL,
        idempotency_key uuid NOT NULL,
        assertion_id uuid NOT NULL,
        terminal_id varchar NOT NULL,
        device_credential_id uuid NOT NULL,
        device_credential_version varchar NOT NULL,
        epoch_sequence varchar NOT NULL,
        epoch_digest varchar NOT NULL,
        operator_user_id uuid NOT NULL,
        authorizer_user_id uuid NOT NULL,
        authorizer_role varchar(32) NOT NULL,
        permissions_used jsonb NOT NULL,
        trust_level varchar(64) NOT NULL,
        operation_schema varchar(64) NOT NULL,
        operation_digest varchar NOT NULL,
        requested_transition varchar(32) NOT NULL
          CHECK (requested_transition IN ('acknowledged', 'resolved')),
        normalized_note varchar(500) NOT NULL,
        pos_acted_at timestamptz NOT NULL,
        local_monotonic_seq bigint NOT NULL CHECK (local_monotonic_seq > 0),
        source_alert_version varchar NOT NULL,
        local_audit_id uuid NOT NULL,
        receipt_outcome varchar(32) NOT NULL
          CHECK (receipt_outcome IN ('applied', 'accepted_no_effect')),
        projected_status_after varchar(32) NOT NULL
          CHECK (projected_status_after IN ('active', 'acknowledged', 'resolved', 'superseded')),
        acceptance_seq bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
        accepted_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_fale_tenant
          FOREIGN KEY (tenant_id)
          REFERENCES tenants(id)
          ON DELETE CASCADE,
        CONSTRAINT fk_fale_alert
          FOREIGN KEY (alert_id)
          REFERENCES forensic_alerts(id)
          ON DELETE CASCADE,
        CONSTRAINT uq_fale_tenant_idempotency
          UNIQUE (tenant_id, idempotency_key),
        CONSTRAINT uq_fale_tenant_assertion
          UNIQUE (tenant_id, assertion_id)
      );

      CREATE INDEX IF NOT EXISTS idx_fale_tenant_alert_seq
        ON forensic_alert_lifecycle_events (tenant_id, alert_id, acceptance_seq);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_fale_tenant_alert_seq;
      DROP TABLE IF EXISTS forensic_alert_lifecycle_events CASCADE;
      ALTER TABLE forensic_alerts
        DROP CONSTRAINT IF EXISTS chk_forensic_alerts_lifecycle_status,
        DROP COLUMN IF EXISTS last_lifecycle_acted_at,
        DROP COLUMN IF EXISTS last_lifecycle_event_id,
        DROP COLUMN IF EXISTS resolved_by_actor_id,
        DROP COLUMN IF EXISTS resolved_note,
        DROP COLUMN IF EXISTS acknowledged_by_actor_id,
        DROP COLUMN IF EXISTS acknowledged_note,
        DROP COLUMN IF EXISTS acknowledged_at,
        DROP COLUMN IF EXISTS lifecycle_status;
    `);
  }
}
