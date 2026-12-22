import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/core/app/app.module';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
import { SaleInventoryOutcomeService } from '../../src/modules/sales/services/sale-inventory-outcome.service';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { signIdentityJwtAccessToken } from '../support/identity-jwt-test.fixture';
import { bindTenantContext } from '../../src/core/database/tenant-transaction';
import type { SyncInvoiceDto } from '../../src/modules/sales/dto/sync-invoice.dto';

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

describe('Inventory P1 Batch 2 (Real HTTP + AppModule + PostgreSQL RLS E2E)', () => {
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

  const seedInsumo = async (params: {
    tenantId: string;
    name: string;
    uom: string;
    stock: number;
    avgCost: number;
    isPerishable?: boolean;
  }): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO insumos
         (id, tenant_id, name, "purchaseUom", "consumptionUom", stock, existencia_actual, costo_promedio_nio, is_active, is_perishable)
       VALUES ($1, $2, $3, $4, $4, $5, $5, $6, true, $7)`,
      [
        id,
        params.tenantId,
        params.name,
        params.uom,
        params.stock,
        params.avgCost,
        params.isPerishable ?? false,
      ],
    );
    return id;
  };

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'inventory_purchase_documents',
        'inventory_kardex',
        'recipe_versions',
        'recipe_details',
        'invoices',
        'batches',
      ],
    });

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

    tenantA = await seedTenant('P1 Batch 2 Tenant A');
    tenantB = await seedTenant('P1 Batch 2 Tenant B');
    ownerA = await seedOwner(tenantA, `owner-a-${tenantA.slice(0, 6)}@test.ni`);
    ownerB = await seedOwner(tenantB, `owner-b-${tenantB.slice(0, 6)}@test.ni`);
    supplierA = await seedSupplier(tenantA, 'Proveedor QA P1');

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

  it('P1-5: supports atomic multi-line purchase invoice, rejects duplicate insumo on same invoice, allows single-line correction, and enforces RLS', async () => {
    const coffeeId = await seedInsumo({
      tenantId: tenantA,
      name: 'Café P1-5',
      uom: 'g',
      stock: 0,
      avgCost: 0,
    });
    const sugarId = await seedInsumo({
      tenantId: tenantA,
      name: 'Azúcar P1-5',
      uom: 'g',
      stock: 0,
      avgCost: 0,
    });
    const invoiceNumber = `FAC-P15-${randomUUID().slice(0, 6)}`;
    const nowIso = new Date().toISOString();

    // 1. Atomic 2-line invoice succeeds.
    const batchRes = await request(app.getHttpServer())
      .post('/api/inventory/purchases/manual/batch')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        supplierId: supplierA,
        invoiceNumber,
        currency: 'NIO',
        invoiceDate: nowIso,
        entryTimestamp: nowIso,
        lines: [
          { insumoId: coffeeId, quantity: 500, unitCost: 0.5 },
          { insumoId: sugarId, quantity: 1000, unitCost: 0.1 },
        ],
      })
      .expect(201);

    const body = batchRes.body as {
      lineCount: number;
      lines: Array<{ purchaseDocument: { id: string } }>;
    };
    expect(body.lineCount).toBe(2);
    expect(body.lines).toHaveLength(2);
    const coffeeDocId = body.lines[0].purchaseDocument.id;

    // 2. Duplicate same insumo on same (supplier, invoice) returns 409.
    await request(app.getHttpServer())
      .post('/api/inventory/purchases/manual')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        insumoId: coffeeId,
        supplierId: supplierA,
        invoiceNumber,
        quantity: 100,
        unitCost: 0.5,
        currency: 'NIO',
        invoiceDate: nowIso,
        entryTimestamp: nowIso,
      })
      .expect(409);

    // 3. Tenant B cannot correct Tenant A's line (RLS isolation).
    const crossRes = await request(app.getHttpServer())
      .post(`/api/inventory/purchases/${coffeeDocId}/correction`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ reason: 'Intento cross-tenant' });
    expect([403, 404]).toContain(crossRes.status);

    // 4. Tenant A corrects ONLY the coffee line; sugar line remains intact.
    await request(app.getHttpServer())
      .post(`/api/inventory/purchases/${coffeeDocId}/correction`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ reason: 'Error de cantidad en línea de café' })
      .expect(201);

    const coffeeStock = await admin.query(
      `SELECT stock FROM insumos WHERE tenant_id = $1 AND id = $2`,
      [tenantA, coffeeId],
    );
    const sugarStock = await admin.query(
      `SELECT stock FROM insumos WHERE tenant_id = $1 AND id = $2`,
      [tenantA, sugarId],
    );
    expect(Number(coffeeStock[0].stock)).toBe(0);
    expect(Number(sugarStock[0].stock)).toBe(1000);
  });

  it('P1-6: counts APPLIED_WITH_DIVERGENCE sale with costed SALE movement as COMPLETE in COGS report', async () => {
    const insumoId = await seedInsumo({
      tenantId: tenantA,
      name: 'Harina P1-6',
      uom: 'g',
      stock: 500,
      avgCost: 0.25,
    });
    const invoiceId = randomUUID();

    await admin.query(
      `INSERT INTO invoices (id, tenant_id, invoice_number, user_id, subtotal, total_tax, total, payment_status, type, is_canceled, inventory_outcome, inventory_outcome_reason, created_at)
       VALUES ($1, $2, $3, $4, 150, 0, 150, 'PAID', 'regular', false, 'APPLIED_WITH_DIVERGENCE', $5::jsonb, NOW())`,
      [
        invoiceId,
        tenantA,
        `F-P16-${invoiceId.slice(0, 6)}`,
        ownerA,
        JSON.stringify({ code: 'INVENTORY_DIVERGENCE_DECLARED', lines: [] }),
      ],
    );
    await admin.query(
      `INSERT INTO inventory_kardex (tenant_id, insumo_id, movement_type, quantity, stock_before, stock_after, unit_cost_nio, total_cost_nio, source_document_id, source_document_type)
       VALUES
         ($1, $2, 'INITIAL_STOCK', 500, 0, 500, 0.25, 125, $3, 'INITIAL_STOCK'),
         ($1, $2, 'SALE', -100, 500, 400, 0.25, 25, $4, 'SALE')`,
      [tenantA, insumoId, `init:${invoiceId}`, `invoice:${invoiceId}`],
    );

    const cogsRes = await request(app.getHttpServer())
      .get('/api/inventory/reports/cogs')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const cogs = cogsRes.body as {
      salesCogsNio: number;
      inventoryCoverage: {
        status: string;
        costedSalesCount: number;
        uncostedSalesCount: number;
      };
    };
    expect(cogs.salesCogsNio).toBe(25);
    expect(cogs.inventoryCoverage.status).toBe('COMPLETE');
    expect(cogs.inventoryCoverage.costedSalesCount).toBe(1);
    expect(cogs.inventoryCoverage.uncostedSalesCount).toBe(0);
  });

  it('P1-7: isolates PENDING_RECIPE per line and remediates ONLY the pending line quantity', async () => {
    const waterInsumoId = await seedInsumo({
      tenantId: tenantA,
      name: 'Agua 500ml P1-7',
      uom: 'und',
      stock: 20,
      avgCost: 10,
    });
    const flourId = await seedInsumo({
      tenantId: tenantA,
      name: 'Harina brownie P1-7',
      uom: 'g',
      stock: 1000,
      avgCost: 0.2,
    });
    await admin.query(
      `INSERT INTO inventory_kardex (tenant_id, insumo_id, movement_type, quantity, stock_before, stock_after, unit_cost_nio, total_cost_nio, source_document_id, source_document_type)
       VALUES ($1, $2, 'INITIAL_STOCK', 1000, 0, 1000, 0.2, 200, $3, 'INITIAL_STOCK')`,
      [tenantA, flourId, `init:${flourId}`],
    );

    const waterProductId = randomUUID();
    const brownieProductId = randomUUID();
    const mappingId = randomUUID();
    const invId = randomUUID();
    const itemDirectId = randomUUID();
    const itemPendingId = randomUUID();

    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, "sellPrice", stock, "averageCost", product_type, is_active, tax_rate, is_tax_exempt)
       VALUES ($1, $2, 'Agua 500ml QA', 'und', 25, 20, 10, 'SIMPLE', true, 0, true)`,
      [waterProductId, tenantA],
    );
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, "sellPrice", stock, "averageCost", product_type, is_active, tax_rate, is_tax_exempt)
       VALUES ($1, $2, 'Brownie QA P1-7', 'und', 70, 0, 0, 'COMPOUND', true, 0, true)`,
      [brownieProductId, tenantA],
    );
    await admin.query(
      `INSERT INTO product_inventory_mapping_versions (id, tenant_id, product_id, insumo_id)
       VALUES ($1, $2, $3, $4)`,
      [mappingId, tenantA, waterProductId, waterInsumoId],
    );

    const outcomeService = app.get(SaleInventoryOutcomeService);
    const fakeInvoice = {
      id: invId,
      items: [
        {
          id: itemDirectId,
          productId: waterProductId,
          quantity: 2,
          inventorySnapshotVersion: 'SALE_TIME_V1',
          inventorySnapshot: {
            classification: 'SIMPLE',
            disposition: 'DIRECT',
            reasonCode: null,
            catalogRevision: 'rev-1',
            mappingVersionId: mappingId,
            bindings: [
              {
                bindingOrdinal: 0,
                insumoId: waterInsumoId,
                quantityPerSaleUnit: 1,
                saleCorrelationId: `corr-${invId}-0`,
              },
            ],
          },
        },
        {
          id: itemPendingId,
          productId: brownieProductId,
          quantity: 1,
          inventorySnapshotVersion: 'SALE_TIME_V1',
          inventorySnapshot: {
            classification: 'COMPOUND',
            disposition: 'PENDING_RECIPE',
            reasonCode: 'MISSING_PUBLISHED_RECIPE',
            catalogRevision: 'rev-1',
            bindings: [],
          },
        },
      ],
    } as unknown as SyncInvoiceDto;

    const validation = await runtime.transaction(async (manager) => {
      await bindTenantContext(manager, tenantA);
      return outcomeService.validateSaleTimeSnapshot(
        tenantA,
        fakeInvoice,
        manager,
      );
    });

    expect(validation).not.toBeNull();
    expect(validation?.outcome).toBe('APPLIED_INVENTORY_PENDING');
    expect(validation?.bindingsToApply).toHaveLength(1);
    expect(validation?.bindingsToApply[0].item.id).toBe(itemDirectId);
    expect(validation?.acknowledgedMovementCorrelationIds).toEqual([
      `corr-${invId}-0`,
    ]);
    expect(validation?.reason).toEqual({
      code: 'MISSING_PUBLISHED_RECIPE',
      lines: [itemPendingId],
    });

    // Seed invoice + items to verify retroactive remediation deducts ONLY 1x brownie (NOT 2+1=3x).
    await admin.query(
      `INSERT INTO invoices (id, tenant_id, invoice_number, user_id, subtotal, total_tax, total, payment_status, type, is_canceled, inventory_outcome, inventory_outcome_reason, created_at)
       VALUES ($1, $2, $3, $4, 120, 0, 120, 'PAID', 'regular', false, 'APPLIED_INVENTORY_PENDING', $5::jsonb, NOW())`,
      [
        invId,
        tenantA,
        `F-P17-${invId.slice(0, 6)}`,
        ownerA,
        JSON.stringify({
          code: 'MISSING_PUBLISHED_RECIPE',
          lines: [itemPendingId],
        }),
      ],
    );
    await admin.query(
      `INSERT INTO invoice_items (id, tenant_id, invoice_id, product_id, product_name, quantity, unit_price, original_tax_rate, applied_tax_rate, tax_amount, total, discount)
       VALUES
         ($1, $2, $3, $4, 'Agua 500ml QA', 2, 25, 0, 0, 0, 50, 0),
         ($5, $2, $3, $6, 'Brownie QA P1-7', 1, 70, 0, 0, 0, 70, 0)`,
      [
        itemDirectId,
        tenantA,
        invId,
        waterProductId,
        itemPendingId,
        brownieProductId,
      ],
    );

    const recipeRes = await request(app.getHttpServer())
      .post(`/api/recipes/products/${brownieProductId}/versions`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        productId: brownieProductId,
        productName: 'Brownie QA P1-7',
        versionNumber: 1,
        yieldQuantity: 1,
        components: [
          {
            ingredientId: flourId,
            ingredientName: 'Harina brownie P1-7',
            ingredientType: 'INSUMO',
            grossQuantity: 100,
            technicalShrinkPct: 0,
            componentUom: 'g',
          },
        ],
      })
      .expect(201);
    const brownieVersionId = (
      recipeRes.body as { recipeVersion: { id: string } }
    ).recipeVersion.id;

    await request(app.getHttpServer())
      .post('/api/inventory/remediations/sale-inventory')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        idempotencyKey: `rem-${invId}`,
        invoiceId: invId,
        recipeVersionId: brownieVersionId,
        reason: 'Receta de brownie publicada',
      })
      .expect(201);

    const flourAfter = await admin.query(
      `SELECT stock FROM insumos WHERE tenant_id = $1 AND id = $2`,
      [tenantA, flourId],
    );
    // 1000 - (1 brownie * 100g) = 900 (NOT 1000 - 3*100 = 700).
    expect(Number(flourAfter[0].stock)).toBe(900);
  });

  it('P1-8: accepts universal UoM (oz -> g) and omitted technicalShrinkPct when creating a recipe version', async () => {
    const cocoaId = await seedInsumo({
      tenantId: tenantA,
      name: 'Cacao P1-8',
      uom: 'g',
      stock: 500,
      avgCost: 0.8,
    });
    const drinkId = randomUUID();
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, "sellPrice", stock, "averageCost", product_type, is_active, tax_rate, is_tax_exempt)
       VALUES ($1, $2, 'Moka P1-8', 'und', 120, 0, 0, 'PREPARED', true, 0, true)`,
      [drinkId, tenantA],
    );

    const res = await request(app.getHttpServer())
      .post(`/api/recipes/products/${drinkId}/versions`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        productId: drinkId,
        productName: 'Moka P1-8',
        versionNumber: 1,
        yieldQuantity: 1,
        components: [
          {
            ingredientId: cocoaId,
            ingredientName: 'Cacao P1-8',
            ingredientType: 'INSUMO',
            grossQuantity: 1,
            technicalShrinkPct: 0,
            componentUom: 'oz',
          },
        ],
      })
      .expect(201);

    const versionId = (res.body as { recipeVersion: { id: string } })
      .recipeVersion.id;
    const rows = await admin.query(
      `SELECT gross_quantity, quantity, component_uom
       FROM recipe_details
       WHERE tenant_id = $1 AND recipe_version_id = $2`,
      [tenantA, versionId],
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].quantity)).toBeCloseTo(28.3495, 3);
    expect(rows[0].component_uom).toBe('oz');
  });
});
