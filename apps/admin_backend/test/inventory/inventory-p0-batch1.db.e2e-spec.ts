import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/core/app/app.module';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
import { drawBatchOutflow } from '../../src/modules/inventory/batch-allocation';
import { REFUND_REASON_POLICY } from '../../src/modules/sales/dto/sync-invoice.dto';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { signIdentityJwtAccessToken } from '../support/identity-jwt-test.fixture';

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const poolCleanupExtra = {
  extra: { max: 2, allowExitOnIdle: true },
} as const;

describe('Inventory P0 Batch 1 (Real HTTP + AppModule + PostgreSQL RLS E2E)', () => {
  jest.setTimeout(180000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;
  let app: INestApplication<App>;
  let runtime: DataSource;
  let jwtService: JwtService;
  let previousDbUser: string | undefined;
  let previousDbPassword: string | undefined;

  let tenantA: string;
  let tenantB: string;
  let ownerA: string;
  let ownerB: string;
  let supplierA: string;
  let tokenA: string;
  let tokenB: string;

  const seedTenant = async (label: string): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [
        id,
        label,
        `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id.slice(0, 8)}`,
      ],
    );
    await admin.query(
      `INSERT INTO tenant_subscription (tenant_id, plan_code, status)
       VALUES ($1, 'PRO', 'active')`,
      [id],
    );
    return id;
  };

  const seedOwner = async (
    tenantId: string,
    email: string,
  ): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, role, name, is_active, security_version)
       VALUES ($1, $2, $3, 'hash-unused', 'OWNER', $4, true, 1)`,
      [id, tenantId, email, `Owner ${tenantId.slice(0, 4)}`],
    );
    return id;
  };

  const seedSupplier = async (
    tenantId: string,
    name: string,
  ): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO suppliers (id, tenant_id, name, is_active)
       VALUES ($1, $2, $3, true)`,
      [id, tenantId, name],
    );
    return id;
  };

  const seedInsumo = async (input: {
    tenantId: string;
    name: string;
    uom: string;
    stock: number;
    avgCost: number;
    isPerishable: boolean;
  }): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO insumos
         (id, tenant_id, name, "purchaseUom", "consumptionUom", stock, existencia_actual, costo_promedio_nio, is_active, is_perishable)
       VALUES ($1, $2, $3, $4, $4, $5, $5, $6, true, $7)`,
      [
        id,
        input.tenantId,
        input.name,
        input.uom,
        input.stock,
        input.avgCost,
        input.isPerishable,
      ],
    );
    return id;
  };

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();
    admin = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema: fixture.schema,
      ...poolCleanupExtra,
      extra: {
        ...poolCleanupExtra.extra,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await admin.initialize();

    previousDbUser = process.env.DB_USERNAME;
    previousDbPassword = process.env.DB_PASSWORD;
    process.env.DB_USERNAME = fixture.runtimeRoleName;
    process.env.DB_PASSWORD = fixture.runtimeRolePassword;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    runtime = app.get(DataSource);
    jwtService = app.get(JwtService);

    tenantA = await seedTenant('P0 Batch 1 Tenant A');
    tenantB = await seedTenant('P0 Batch 1 Tenant B');
    ownerA = await seedOwner(tenantA, `owner-a-${tenantA.slice(0, 6)}@test.ni`);
    ownerB = await seedOwner(tenantB, `owner-b-${tenantB.slice(0, 6)}@test.ni`);
    supplierA = await seedSupplier(tenantA, 'Proveedor QA P0');

    tokenA = signIdentityJwtAccessToken(jwtService, {
      sub: ownerA,
      tenant_id: tenantA,
      role: UserRole.OWNER,
      email: `owner-a-${tenantA.slice(0, 6)}@test.ni`,
    });
    tokenB = signIdentityJwtAccessToken(jwtService, {
      sub: ownerB,
      tenant_id: tenantB,
      role: UserRole.OWNER,
      email: `owner-b-${tenantB.slice(0, 6)}@test.ni`,
    });
  });

  afterAll(async () => {
    process.env.DB_USERNAME = previousDbUser;
    process.env.DB_PASSWORD = previousDbPassword;
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('P0-1: persists grossQuantity / yieldQuantity in recipe_details even with 20% technicalShrinkPct and isolates tenants via RLS', async () => {
    const beefId = await seedInsumo({
      tenantId: tenantA,
      name: 'Carne molida QA',
      uom: 'g',
      stock: 1000,
      avgCost: 0.5,
      isPerishable: false,
    });
    const burgerId = randomUUID();
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, "sellPrice", stock, "averageCost", product_type, is_active, tax_rate, is_tax_exempt)
       VALUES ($1, $2, 'Hamburguesa clásica', 'und', 220, 0, 0, 'COMPOUND', true, 0, true)`,
      [burgerId, tenantA],
    );

    const res = await request(app.getHttpServer())
      .post(`/api/recipes/products/${burgerId}/versions`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        productId: burgerId,
        productName: 'Hamburguesa clásica',
        versionNumber: 1,
        yieldQuantity: 1,
        technicalShrinkPct: 0,
        components: [
          {
            ingredientId: beefId,
            ingredientName: 'Carne molida QA',
            ingredientType: 'INSUMO',
            grossQuantity: 200,
            technicalShrinkPct: 20,
            componentUom: 'g',
          },
        ],
      })
      .expect(201);

    const versionId = (res.body as { recipeVersion: { id: string } })
      .recipeVersion.id;

    const rows = await admin.query(
      `SELECT gross_quantity, technical_shrink_pct, quantity
       FROM recipe_details
       WHERE tenant_id = $1 AND recipe_version_id = $2`,
      [tenantA, versionId],
    );

    expect(rows).toHaveLength(1);
    expect(Number(rows[0].gross_quantity)).toBe(200);
    expect(Number(rows[0].technical_shrink_pct)).toBe(20);
    // P0-1: physical deduction MUST be 200 (gross / yield), NOT 160 (net).
    expect(Number(rows[0].quantity)).toBe(200);

    // Tenant B must not see Tenant A's recipe version under RLS.
    const crossTenant = await request(app.getHttpServer())
      .get(`/api/recipes/${versionId}/snapshot`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect([403, 404]).toContain(crossTenant.status);
  });

  it('P0-2: correctPurchase deducts the origin batch remaining_stock to maintain parity with insumos.stock', async () => {
    const milkId = await seedInsumo({
      tenantId: tenantA,
      name: 'Leche entera P0-2',
      uom: 'ml',
      stock: 0,
      avgCost: 0,
      isPerishable: true,
    });

    const purchaseRes = await request(app.getHttpServer())
      .post('/api/inventory/purchases/manual')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        insumoId: milkId,
        supplierId: supplierA,
        invoiceNumber: `FAC-P02-${randomUUID().slice(0, 6)}`,
        quantity: 10,
        unitCost: 50,
        currency: 'NIO',
        invoiceDate: '2026-12-20',
        entryTimestamp: '2026-12-20T12:00:00.000Z',
        lotCode: 'LOT-P02-CORR',
        receivedDate: '2026-12-20',
        expirationDate: '2027-01-20',
      });
    if (purchaseRes.status !== 201) {
      throw new Error(
        `purchase status=${purchaseRes.status} body=${JSON.stringify(purchaseRes.body)}`,
      );
    }

    const purchaseDocId = (
      purchaseRes.body as { purchaseDocument: { id: string } }
    ).purchaseDocument.id;

    const [beforeInsumo] = await admin.query(
      `SELECT stock FROM insumos WHERE id = $1`,
      [milkId],
    );
    const [beforeBatch] = await admin.query(
      `SELECT remaining_stock FROM batches WHERE tenant_id = $1 AND insumo_id = $2 AND batch_number = 'LOT-P02-CORR'`,
      [tenantA, milkId],
    );
    expect(Number(beforeInsumo.stock)).toBe(10);
    expect(Number(beforeBatch.remaining_stock)).toBe(10);

    await request(app.getHttpServer())
      .post(`/api/inventory/purchases/${purchaseDocId}/correction`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reason: 'Factura duplicada QA' })
      .expect(201);

    const [afterInsumo] = await admin.query(
      `SELECT stock FROM insumos WHERE id = $1`,
      [milkId],
    );
    const [afterBatch] = await admin.query(
      `SELECT remaining_stock FROM batches WHERE tenant_id = $1 AND insumo_id = $2 AND batch_number = 'LOT-P02-CORR'`,
      [tenantA, milkId],
    );
    expect(Number(afterInsumo.stock)).toBe(0);
    expect(Number(afterBatch.remaining_stock)).toBe(0);
  });

  it('P0-2: partial and full admin credit notes restore traced batches proportionally and preserve parity with insumos.stock', async () => {
    const milkId = await seedInsumo({
      tenantId: tenantA,
      name: 'Leche CN P0-2',
      uom: 'ml',
      stock: 0,
      avgCost: 0,
      isPerishable: true,
    });

    await request(app.getHttpServer())
      .post('/api/inventory/purchases/manual')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        insumoId: milkId,
        supplierId: supplierA,
        invoiceNumber: `FAC-CN-${randomUUID().slice(0, 6)}`,
        quantity: 10,
        unitCost: 20,
        currency: 'NIO',
        invoiceDate: '2026-12-20',
        entryTimestamp: '2026-12-20T12:00:00.000Z',
        lotCode: 'LOT-CN-1',
        receivedDate: '2026-12-20',
        expirationDate: '2027-01-20',
      })
      .expect(201);

    const invoiceId = randomUUID();
    const invoiceItemId = randomUUID();
    const productId = randomUUID();
    await admin.query(
      `INSERT INTO sys_parametros_config
         (tenant_id, param_key, param_value, version, effective_from, is_active, created_by)
       VALUES ($1, 'CREDIT_NOTE_SERIES', '{"prefix":"NC-001-","nextNumber":1,"endNumber":9999}'::jsonb, 1, now(), true, $2)`,
      [tenantA, ownerA],
    );
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, "sellPrice", stock, "averageCost", product_type, is_active, tax_rate, is_tax_exempt)
       VALUES ($1, $2, 'Latte CN QA', 'und', 100, 0, 0, 'COMPOUND', true, 0, true)`,
      [productId, tenantA],
    );
    await admin.query(
      `INSERT INTO invoices (id, tenant_id, invoice_number, user_id, subtotal, total_tax, total, type, local_issue_date, created_at)
       VALUES ($1, $2, $3, $4, 200, 0, 200, 'regular', '2026-12-20', '2026-12-20T15:00:00.000Z')`,
      [invoiceId, tenantA, `FAC-SALE-${invoiceId.slice(0, 6)}`, ownerA],
    );
    await admin.query(
      `INSERT INTO invoice_items (id, tenant_id, invoice_id, product_id, product_name, quantity, unit_price, original_tax_rate, applied_tax_rate, tax_amount, total, discount)
       VALUES ($1, $2, $3, $4, 'Latte CN QA', 2, 100, 0, 0, 0, 200, 0)`,
      [invoiceItemId, tenantA, invoiceId, productId],
    );
    const saleMovementRows = await admin.query(
      `INSERT INTO inventory_kardex
         (tenant_id, insumo_id, movement_type, quantity, stock_before, stock_after, average_cost_after_nio, unit_cost_nio, total_cost_nio, source_document_id, source_document_type, origin_invoice_item_id, occurred_at)
       VALUES ($1, $2, 'SALE', -6, 10, 4, 20, 20, -120, $3, 'SALE', $4, '2026-12-20T15:00:00.000Z')
       RETURNING id`,
      [tenantA, milkId, `invoice:${invoiceId}`, invoiceItemId],
    );
    const persistedSaleMovementId = saleMovementRows[0].id;
    await admin.query(
      `UPDATE insumos SET stock = 4, existencia_actual = 4 WHERE id = $1`,
      [milkId],
    );

    // Draw the real batch outflow trace (10 -> 4) in PostgreSQL.
    await runtime.transaction(async (manager) => {
      await manager.query(`SELECT set_config('app.tenant_id', $1, true)`, [
        tenantA,
      ]);
      await drawBatchOutflow({
        manager,
        tenantId: tenantA,
        insumoId: milkId,
        quantity: 6,
        operationDay: '2026-12-20',
        movementId: persistedSaleMovementId,
      });
    });

    // First 50% Credit Note (qty 1 of 2 -> restore 3 ml).
    const cn1Res = await request(app.getHttpServer())
      .post('/api/sales/admin/credit-notes')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        originInvoiceId: invoiceId,
        refundReasonCode: 'DEVOLUCION_PARCIAL',
        refundReasonPolicy: REFUND_REASON_POLICY.RESTOCK_ORIGINAL_BOM,
        items: [{ originInvoiceItemId: invoiceItemId, quantity: 1 }],
      });
    if (cn1Res.status !== 201) {
      throw new Error(
        `cn1 status=${cn1Res.status} body=${JSON.stringify(cn1Res.body)}`,
      );
    }

    const [midInsumo] = await admin.query(
      `SELECT stock FROM insumos WHERE id = $1`,
      [milkId],
    );
    const [midBatch] = await admin.query(
      `SELECT remaining_stock FROM batches WHERE tenant_id = $1 AND insumo_id = $2 AND batch_number = 'LOT-CN-1'`,
      [tenantA, milkId],
    );
    expect(Number(midInsumo.stock)).toBe(7);
    expect(Number(midBatch.remaining_stock)).toBe(7);

    // Second 50% Credit Note (qty 1 of 2 -> restore remaining 3 ml).
    await request(app.getHttpServer())
      .post('/api/sales/admin/credit-notes')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        originInvoiceId: invoiceId,
        refundReasonCode: 'DEVOLUCION_TOTAL',
        refundReasonPolicy: REFUND_REASON_POLICY.RESTOCK_ORIGINAL_BOM,
        items: [{ originInvoiceItemId: invoiceItemId, quantity: 1 }],
      })
      .expect(201);

    const [endInsumo] = await admin.query(
      `SELECT stock FROM insumos WHERE id = $1`,
      [milkId],
    );
    const [endBatch] = await admin.query(
      `SELECT remaining_stock FROM batches WHERE tenant_id = $1 AND insumo_id = $2 AND batch_number = 'LOT-CN-1'`,
      [tenantA, milkId],
    );
    expect(Number(endInsumo.stock)).toBe(10);
    expect(Number(endBatch.remaining_stock)).toBe(10);
  });

  it('P0-3: guards CPP against negative/zero starting stock when recording purchases in PostgreSQL', async () => {
    const negToPosId = await seedInsumo({
      tenantId: tenantA,
      name: 'Cafe neg-to-pos',
      uom: 'g',
      stock: -10,
      avgCost: 100,
      isPerishable: false,
    });
    const negToZeroId = await seedInsumo({
      tenantId: tenantA,
      name: 'Cafe neg-to-zero',
      uom: 'g',
      stock: -10,
      avgCost: 100,
      isPerishable: false,
    });
    // Satisfy the real PostgreSQL enforce_inventory_kardex_running_balance() trigger.
    await admin.query(
      `INSERT INTO inventory_kardex
         (tenant_id, insumo_id, movement_type, quantity, stock_before, stock_after, average_cost_after_nio, unit_cost_nio, total_cost_nio, source_document_id, source_document_type, occurred_at)
       VALUES
         ($1, $2, 'SALE', -10, 0, -10, 100, 100, -1000, $4, 'SALE', '2026-12-19T12:00:00.000Z'),
         ($1, $3, 'SALE', -10, 0, -10, 100, 100, -1000, $5, 'SALE', '2026-12-19T12:00:00.000Z')`,
      [
        tenantA,
        negToPosId,
        negToZeroId,
        `seed:${negToPosId}`,
        `seed:${negToZeroId}`,
      ],
    );

    await request(app.getHttpServer())
      .post('/api/inventory/purchases/manual')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        insumoId: negToPosId,
        supplierId: supplierA,
        invoiceNumber: `FAC-CPP-1-${randomUUID().slice(0, 6)}`,
        quantity: 12,
        unitCost: 60,
        currency: 'NIO',
        invoiceDate: '2026-12-20',
        entryTimestamp: '2026-12-20T12:00:00.000Z',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/inventory/purchases/manual')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        insumoId: negToZeroId,
        supplierId: supplierA,
        invoiceNumber: `FAC-CPP-2-${randomUUID().slice(0, 6)}`,
        quantity: 10,
        unitCost: 60,
        currency: 'NIO',
        invoiceDate: '2026-12-20',
        entryTimestamp: '2026-12-20T12:00:00.000Z',
      })
      .expect(201);

    const [row1] = await admin.query(
      `SELECT stock, costo_promedio_nio FROM insumos WHERE id = $1`,
      [negToPosId],
    );
    const [row2] = await admin.query(
      `SELECT stock, costo_promedio_nio FROM insumos WHERE id = $1`,
      [negToZeroId],
    );

    expect(Number(row1.stock)).toBe(2);
    expect(Number(row1.costo_promedio_nio)).toBe(60);
    expect(Number(row2.stock)).toBe(0);
    expect(Number(row2.costo_promedio_nio)).toBe(60);
  });
});
