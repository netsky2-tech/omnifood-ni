import { MigrationInterface, QueryRunner } from 'typeorm';
import { resolveTenantRlsPredicate } from '../core/database/tenant-rls-policy';

const TABLES = ['warehouse_insumo_balances', 'warehouse_transfers'] as const;

const quoteIdentifier = (identifier: string): string =>
  `"${identifier.replace(/"/g, '""')}"`;

export class CreateWarehouseTransfers1813000000000 implements MigrationInterface {
  name = 'CreateWarehouseTransfers1813000000000';

  private policyName(table: string, command: string): string {
    return `${table}_tenant_${command}`;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "warehouse_insumo_balances" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "warehouse_id" uuid NOT NULL,
        "insumo_id" uuid NOT NULL,
        "stock" decimal(14,4) NOT NULL DEFAULT 0,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_warehouse_insumo_balances" PRIMARY KEY ("id"),
        CONSTRAINT "uq_warehouse_insumo_balances_tenant_wh_insumo" UNIQUE ("tenant_id", "warehouse_id", "insumo_id"),
        CONSTRAINT "fk_wib_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id"),
        CONSTRAINT "fk_wib_warehouse" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id"),
        CONSTRAINT "fk_wib_insumo" FOREIGN KEY ("insumo_id") REFERENCES "insumos"("id")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_warehouse_insumo_balances_tenant_wh"
      ON "warehouse_insumo_balances" ("tenant_id", "warehouse_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "warehouse_transfers" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id" uuid NOT NULL,
        "insumo_id" uuid NOT NULL,
        "from_warehouse_id" uuid NOT NULL,
        "to_warehouse_id" uuid NOT NULL,
        "quantity" decimal(14,4) NOT NULL,
        "unit_cost_nio" decimal(14,4) NOT NULL DEFAULT 0,
        "total_cost_nio" decimal(14,4) NOT NULL DEFAULT 0,
        "notes" text,
        "performed_by" varchar,
        "occurred_at" timestamptz NOT NULL DEFAULT now(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "pk_warehouse_transfers" PRIMARY KEY ("id"),
        CONSTRAINT "fk_wt_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id"),
        CONSTRAINT "fk_wt_insumo" FOREIGN KEY ("insumo_id") REFERENCES "insumos"("id"),
        CONSTRAINT "fk_wt_from_warehouse" FOREIGN KEY ("from_warehouse_id") REFERENCES "warehouses"("id"),
        CONSTRAINT "fk_wt_to_warehouse" FOREIGN KEY ("to_warehouse_id") REFERENCES "warehouses"("id")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_warehouse_transfers_tenant_occurred"
      ON "warehouse_transfers" ("tenant_id", "occurred_at" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_warehouse_transfers_tenant_insumo"
      ON "warehouse_transfers" ("tenant_id", "insumo_id")
    `);

    for (const table of TABLES) {
      const tableId = quoteIdentifier(table);
      await queryRunner.query(
        `ALTER TABLE ${tableId} ENABLE ROW LEVEL SECURITY`,
      );
      await queryRunner.query(
        `ALTER TABLE ${tableId} FORCE ROW LEVEL SECURITY`,
      );

      const tenantPredicate = await resolveTenantRlsPredicate(
        queryRunner,
        table,
      );

      const policies = [
        {
          command: 'select',
          expression: `FOR SELECT USING (${tenantPredicate})`,
        },
        {
          command: 'insert',
          expression: `FOR INSERT WITH CHECK (${tenantPredicate})`,
        },
        {
          command: 'update',
          expression: `FOR UPDATE USING (${tenantPredicate}) WITH CHECK (${tenantPredicate})`,
        },
        {
          command: 'delete',
          expression: `FOR DELETE USING (${tenantPredicate})`,
        },
      ];

      for (const policy of policies) {
        const name = this.policyName(table, policy.command);
        await queryRunner.query(
          `DROP POLICY IF EXISTS ${quoteIdentifier(name)} ON ${tableId}`,
        );
        await queryRunner.query(`
          DO $$ BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM pg_policies
              WHERE schemaname = current_schema()
                AND tablename = '${table}'
                AND policyname = '${name}'
            ) THEN
              CREATE POLICY ${quoteIdentifier(name)} ON ${tableId}
              ${policy.expression};
            END IF;
          END $$;
        `);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of TABLES) {
      const tableId = quoteIdentifier(table);
      for (const command of ['select', 'insert', 'update', 'delete']) {
        await queryRunner.query(
          `DROP POLICY IF EXISTS ${quoteIdentifier(this.policyName(table, command))} ON ${tableId}`,
        );
      }
      await queryRunner.query(
        `ALTER TABLE ${tableId} NO FORCE ROW LEVEL SECURITY`,
      );
    }

    await queryRunner.query(`DROP TABLE IF EXISTS "warehouse_transfers"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "warehouse_insumo_balances"`);
  }
}
