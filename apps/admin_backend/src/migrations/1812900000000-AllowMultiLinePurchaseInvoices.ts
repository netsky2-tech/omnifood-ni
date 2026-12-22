import { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowMultiLinePurchaseInvoices1812900000000 implements MigrationInterface {
  name = 'AllowMultiLinePurchaseInvoices1812900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_inventory_purchase_documents_tenant_supplier_invoice"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_inventory_purchase_documents_tenant_supplier_invoice_insumo" ON "inventory_purchase_documents" ("tenant_id", "supplier_id", "invoice_number", "insumo_id") WHERE "document_type" = 'PURCHASE'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_inventory_purchase_documents_tenant_supplier_invoice_insumo"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_inventory_purchase_documents_tenant_supplier_invoice" ON "inventory_purchase_documents" ("tenant_id", "supplier_id", "invoice_number")`,
    );
  }
}
