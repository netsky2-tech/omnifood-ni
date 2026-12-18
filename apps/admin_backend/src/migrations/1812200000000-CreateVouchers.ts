import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Issue #924 (S6/S7/S9, S3 tenant-local scope) — the voucher engine tables.
 *
 * Creates the three tenant-scoped tables of the value-instrument engine:
 *
 *   - `voucher_templates` (S6): the business-configurable template (D1 MVP
 *     cut: `value_type` CHECK admits ONLY `PERCENTAGE_DISCOUNT |
 *     FIXED_DISCOUNT` — FREE_ITEM is phase 2; `usage_policy` CHECK admits
 *     ONLY `single_use` — D3: no balance/multi_use in MVP). Validity is the
 *     simplest join-free shape: an absolute window (`valid_from` /
 *     `valid_until`) and/or N days from issuance (`validity_days`); product
 *     and category scope are nullable jsonb columns (`product_scope` /
 *     `category_scope`), no join tables.
 *   - `vouchers` (S7): emitted instances. The code is opaque and unique PER
 *     TENANT (`UNIQUE (tenant_id, code)`) — the same code may exist in two
 *     tenants without colliding, and a voided code stays burned. Status
 *     covers the full lifecycle incl. the D5 reservation state
 *     (`RESERVED` + `reserved_at`/`reserved_until` TTL, resolved lazily at
 *     validation, S17). `expires_at` is resolved from the template at
 *     issuance. `source` CHECK admits ONLY `BATCH | MANUAL` (RULE is
 *     phase 2, #820/D12).
 *   - `voucher_transactions` (S9/S15): append-only ledger with one entry
 *     per lifecycle transition (ISSUED | RESERVED | REDEEMED | EXPIRED |
 *     VOID), actor (type/id), terminal, invoice and free-form metadata.
 *
 * Isolation & referential integrity
 * ---------------------------------
 * - Every table carries `tenant_id uuid NOT NULL REFERENCES tenants(id) ON
 *   DELETE CASCADE` and a `UNIQUE (tenant_id, id)` — the repo's
 *   cross-tenant-proof composite-FK pattern (see
 *   1811800000000-CreatePromotionRedemptions.ts): a voucher can only point
 *   at its own tenant's template and a ledger row only at its own tenant's
 *   voucher (`fk_vouchers_template`, `fk_voucher_transactions_voucher`).
 * - RLS is deliberately NOT here: per D6 the policies land in the separate
 *   migration 1812300000000-EnforceVouchersRls (pattern
 *   1809300000000-EnforcePromotionsRls), with entries in
 *   scripts/schema-rls-coverage-manifest.txt
 *   (voucher_templates direct:SIUD, vouchers direct:SIU,
 *   voucher_transactions direct:SI).
 * - up() is idempotent (`CREATE TABLE IF NOT EXISTS` /
 *   `CREATE INDEX IF NOT EXISTS`) for the repository's scenario-2
 *   partial-ledger replay; down() drops the three tables ledger-first and
 *   leaves the tables it does not own untouched.
 */
export class CreateVouchers1812200000000 implements MigrationInterface {
  name = 'CreateVouchers1812200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS voucher_templates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        name varchar NOT NULL,
        value_type varchar(32) NOT NULL CHECK (value_type IN ('PERCENTAGE_DISCOUNT', 'FIXED_DISCOUNT')),
        value numeric NOT NULL CHECK (value > 0),
        min_purchase numeric NULL,
        product_scope jsonb NULL,
        category_scope jsonb NULL,
        valid_from timestamptz NULL,
        valid_until timestamptz NULL,
        validity_days integer NULL CHECK (validity_days > 0),
        usage_policy varchar(32) NOT NULL DEFAULT 'single_use' CHECK (usage_policy IN ('single_use')),
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_voucher_templates_tenant
          FOREIGN KEY (tenant_id)
          REFERENCES tenants(id)
          ON DELETE CASCADE,
        CONSTRAINT uq_voucher_templates_tenant_id
          UNIQUE (tenant_id, id)
      );

      CREATE INDEX IF NOT EXISTS idx_voucher_templates_tenant_active
        ON voucher_templates (tenant_id, is_active);

      CREATE TABLE IF NOT EXISTS vouchers (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        template_id uuid NOT NULL,
        code varchar NOT NULL,
        status varchar(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RESERVED', 'REDEEMED', 'EXPIRED', 'VOID')),
        expires_at timestamptz NULL,
        source varchar(32) NOT NULL CHECK (source IN ('BATCH', 'MANUAL')),
        batch_id uuid NULL,
        issued_at timestamptz NOT NULL DEFAULT now(),
        reserved_at timestamptz NULL,
        reserved_until timestamptz NULL,
        redeemed_at timestamptz NULL,
        redeemed_invoice_id uuid NULL,
        redeemed_terminal_id varchar NULL,
        CONSTRAINT fk_vouchers_tenant
          FOREIGN KEY (tenant_id)
          REFERENCES tenants(id)
          ON DELETE CASCADE,
        CONSTRAINT fk_vouchers_template
          FOREIGN KEY (tenant_id, template_id)
          REFERENCES voucher_templates (tenant_id, id),
        CONSTRAINT uq_vouchers_tenant_id
          UNIQUE (tenant_id, id),
        CONSTRAINT uq_vouchers_tenant_code
          UNIQUE (tenant_id, code)
      );

      CREATE INDEX IF NOT EXISTS idx_vouchers_tenant_batch
        ON vouchers (tenant_id, batch_id);

      CREATE INDEX IF NOT EXISTS idx_vouchers_tenant_status
        ON vouchers (tenant_id, status);

      CREATE TABLE IF NOT EXISTS voucher_transactions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        voucher_id uuid NOT NULL,
        type varchar(32) NOT NULL CHECK (type IN ('ISSUED', 'RESERVED', 'REDEEMED', 'EXPIRED', 'VOID')),
        actor_type varchar(32) NOT NULL,
        actor_id varchar NULL,
        terminal_id varchar NULL,
        invoice_id uuid NULL,
        metadata jsonb NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_voucher_transactions_tenant
          FOREIGN KEY (tenant_id)
          REFERENCES tenants(id)
          ON DELETE CASCADE,
        CONSTRAINT fk_voucher_transactions_voucher
          FOREIGN KEY (tenant_id, voucher_id)
          REFERENCES vouchers (tenant_id, id)
      );

      CREATE INDEX IF NOT EXISTS idx_voucher_transactions_tenant_voucher_created
        ON voucher_transactions (tenant_id, voucher_id, created_at);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_voucher_transactions_tenant_voucher_created;
      DROP TABLE IF EXISTS voucher_transactions CASCADE;

      DROP INDEX IF EXISTS idx_vouchers_tenant_status;
      DROP INDEX IF EXISTS idx_vouchers_tenant_batch;
      DROP TABLE IF EXISTS vouchers CASCADE;

      DROP INDEX IF EXISTS idx_voucher_templates_tenant_active;
      DROP TABLE IF EXISTS voucher_templates CASCADE;
    `);
  }
}
