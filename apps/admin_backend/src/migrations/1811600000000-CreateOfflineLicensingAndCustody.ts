import { type MigrationInterface, type QueryRunner } from 'typeorm';
import { resolveTenantRlsPredicate } from '../core/database/tenant-rls-policy';

/**
 * Issue #1008 — Offline signed license state, append-only license/custody audit
 * trail, and per-terminal hardware custody registry.
 *
 * All 3 tables are tenant-scoped (`tenant_id uuid`) with ENABLE + FORCE ROW
 * LEVEL SECURITY and per-command policies matching `resolveTenantRlsPredicate`.
 * `tenant_license_events` is hardened as append-only at the database level
 * (BEFORE UPDATE OR DELETE / BEFORE TRUNCATE trigger).
 */
const RLS_TABLES = [
  {
    name: 'tenant_license_state',
    commands: ['select', 'insert', 'update', 'delete'] as const,
  },
  {
    name: 'tenant_license_events',
    commands: ['select', 'insert'] as const,
  },
  {
    name: 'terminal_hardware_custody',
    commands: ['select', 'insert', 'update', 'delete'] as const,
  },
] as const;

type PolicyCommand = 'select' | 'insert' | 'update' | 'delete';

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

function policyExpression(
  command: PolicyCommand,
  tenantPredicate: string,
): string {
  switch (command) {
    case 'select':
      return `FOR SELECT\n      USING (${tenantPredicate})`;
    case 'insert':
      return `FOR INSERT\n      WITH CHECK (${tenantPredicate})`;
    case 'update':
      return `FOR UPDATE\n      USING (${tenantPredicate})\n      WITH CHECK (${tenantPredicate})`;
    case 'delete':
      return `FOR DELETE\n      USING (${tenantPredicate})`;
  }
}

export class CreateOfflineLicensingAndCustody1811600000000 implements MigrationInterface {
  name = 'CreateOfflineLicensingAndCustody1811600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS tenant_license_state (
        tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
        license_status varchar(16) NOT NULL DEFAULT 'ACTIVE'
          CONSTRAINT chk_tenant_license_state_status
          CHECK (license_status IN ('ACTIVE', 'GRACE', 'SUSPENDED')),
        grace_days integer NOT NULL DEFAULT 15
          CONSTRAINT chk_tenant_license_state_grace_days
          CHECK (grace_days >= 1 AND grace_days <= 90),
        grace_override_until timestamptz NULL,
        suspended_at timestamptz NULL,
        lease_version integer NOT NULL DEFAULT 1
          CONSTRAINT chk_tenant_license_state_lease_version
          CHECK (lease_version >= 1),
        reason text NULL,
        updated_by varchar(160) NOT NULL DEFAULT 'system',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS tenant_license_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        event_type varchar(32) NOT NULL
          CONSTRAINT chk_tenant_license_events_type
          CHECK (event_type IN ('STATUS_CHANGED', 'CUSTODY_UPDATED')),
        previous_status varchar(16) NULL,
        new_status varchar(16) NULL,
        terminal_id varchar(128) NULL,
        actor varchar(160) NOT NULL,
        reason text NOT NULL,
        metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
        occurred_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_tenant_license_events_tenant_occurred
        ON tenant_license_events (tenant_id, occurred_at DESC)
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS terminal_hardware_custody (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        terminal_id varchar(128) NOT NULL,
        ownership_mode varchar(16) NOT NULL DEFAULT 'BYOD'
          CONSTRAINT chk_terminal_hardware_custody_mode
          CHECK (ownership_mode IN ('BYOD', 'SOLD', 'FINANCED', 'LOANED')),
        serial_number varchar(128) NULL,
        hardware_model varchar(128) NULL,
        delivered_at timestamptz NULL,
        returned_at timestamptz NULL,
        financing_balance_nio numeric(12,2) NULL
          CONSTRAINT chk_terminal_hardware_custody_balance
          CHECK (financing_balance_nio IS NULL OR financing_balance_nio >= 0),
        notes text NULL,
        updated_by varchar(160) NOT NULL DEFAULT 'system',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_terminal_hardware_custody_tenant_terminal
          UNIQUE (tenant_id, terminal_id)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_terminal_hardware_custody_tenant
        ON terminal_hardware_custody (tenant_id)
    `);

    // Append-only guard for tenant_license_events
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION reject_tenant_license_events_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION
          'tenant_license_events is append-only: % is not allowed',
          TG_OP
          USING ERRCODE = 'restrict_violation';
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(`
      DROP TRIGGER IF EXISTS tenant_license_events_append_only
        ON tenant_license_events;
      CREATE TRIGGER tenant_license_events_append_only
        BEFORE UPDATE OR DELETE ON tenant_license_events
        FOR EACH ROW
        EXECUTE FUNCTION reject_tenant_license_events_mutation();
    `);

    await queryRunner.query(`
      DROP TRIGGER IF EXISTS tenant_license_events_no_truncate
        ON tenant_license_events;
      CREATE TRIGGER tenant_license_events_no_truncate
        BEFORE TRUNCATE ON tenant_license_events
        FOR EACH STATEMENT
        EXECUTE FUNCTION reject_tenant_license_events_mutation();
    `);

    // Enable + force RLS with per-command tenant policies
    for (const table of RLS_TABLES) {
      const tableId = quoteIdentifier(table.name);
      await queryRunner.query(
        `ALTER TABLE ${tableId} ENABLE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `ALTER TABLE ${tableId} FORCE ROW LEVEL SECURITY`,
      );

      const tenantPredicate = await resolveTenantRlsPredicate(
        queryRunner,
        table.name,
      );

      for (const command of table.commands) {
        const policyName = `${table.name}_tenant_${command}`;
        await queryRunner.query(
          `DROP POLICY IF EXISTS ${quoteIdentifier(policyName)} ON ${tableId}`,
        );
        await queryRunner.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM pg_policies
              WHERE schemaname = current_schema()
                AND tablename = '${table.name}'
                AND policyname = '${policyName}'
            ) THEN
              CREATE POLICY ${quoteIdentifier(policyName)} ON ${tableId}
              ${policyExpression(command, tenantPredicate)};
            END IF;
          END $$;
        `);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of RLS_TABLES) {
      const tableId = quoteIdentifier(table.name);
      for (const command of table.commands) {
        await queryRunner.query(
          `DROP POLICY IF EXISTS ${quoteIdentifier(`${table.name}_tenant_${command}`)} ON ${tableId}`,
        );
      }
    }

    await queryRunner.query(`
      DROP TRIGGER IF EXISTS tenant_license_events_no_truncate
        ON tenant_license_events;
      DROP TRIGGER IF EXISTS tenant_license_events_append_only
        ON tenant_license_events;
      DROP FUNCTION IF EXISTS reject_tenant_license_events_mutation();
    `);

    await queryRunner.query(`DROP TABLE IF EXISTS terminal_hardware_custody`);
    await queryRunner.query(`DROP TABLE IF EXISTS tenant_license_events`);
    await queryRunner.query(`DROP TABLE IF EXISTS tenant_license_state`);
  }
}
