import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/core/app/app.module';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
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

describe('Inventory P2 Batch 3A (Real HTTP + AppModule + PostgreSQL RLS E2E)', () => {
  jest.setTimeout(180000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let previousDbUser: string | undefined;
  let previousDbPassword: string | undefined;

  let tenantA: string;
  let tenantB: string;
  let ownerA: string;
  let cashierA: string;
  let ownerB: string;
  let supplierA: string;
  let tokenOwnerA: string;
  let tokenCashierA: string;
  let tokenOwnerB: string;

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

  const seedUser = async (
    tenantId: string,
    role: UserRole,
    email: string,
  ): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, role, name, is_active, security_version)
       VALUES ($1, $2, $3, 'hash-unused', $4, $5, true, 1)`,
      [id, tenantId, email, role, `${role} ${tenantId.slice(0, 4)}`],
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
    purchaseUom: string;
    consumptionUom: string;
    conversionFactor?: number;
    stock?: number;
    avgCost?: number;
    isPerishable?: boolean;
  }): Promise<string> => {
    const id = randomUUID();
    const stock = params.stock ?? 0;
    const avgCost = params.avgCost ?? 0;
    await admin.query(
      `INSERT INTO insumos
         (id, tenant_id, name, "purchaseUom", "consumptionUom", "conversionFactor", stock, existencia_actual, costo_promedio_nio, is_active, is_perishable)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, true, $9)`,
      [
        id,
        params.tenantId,
        params.name,
        params.purchaseUom,
        params.consumptionUom,
        params.conversionFactor ?? 1,
        stock,
        avgCost,
        params.isPerishable ?? false,
      ],
    );
    return id;
  };

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'insumos',
        'products',
        'batches',
        'inventory_kardex',
        'shrinkages',
        'count_sessions',
        'count_session_entries',
        'inventory_purchase_documents',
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

    jwtService = app.get(JwtService);

    tenantA = await seedTenant('P2 Batch 3A Tenant A');
    tenantB = await seedTenant('P2 Batch 3A Tenant B');

    const ownerAEmail = `owner-a-${tenantA.slice(0, 6)}@test.ni`;
    const cashierAEmail = `cashier-a-${tenantA.slice(0, 6)}@test.ni`;
    const ownerBEmail = `owner-b-${tenantB.slice(0, 6)}@test.ni`;

    ownerA = await seedUser(tenantA, UserRole.OWNER, ownerAEmail);
    cashierA = await seedUser(tenantA, UserRole.CASHIER, cashierAEmail);
    ownerB = await seedUser(tenantB, UserRole.OWNER, ownerBEmail);
    supplierA = await seedSupplier(tenantA, 'Proveedor QA 3A');

    tokenOwnerA = signIdentityJwtAccessToken(jwtService, {
      sub: ownerA,
      tenant_id: tenantA,
      role: UserRole.OWNER,
      email: ownerAEmail,
    });
    tokenCashierA = signIdentityJwtAccessToken(jwtService, {
      sub: cashierA,
      tenant_id: tenantA,
      role: UserRole.CASHIER,
      email: cashierAEmail,
    });
    tokenOwnerB = signIdentityJwtAccessToken(jwtService, {
      sub: ownerB,
      tenant_id: tenantB,
      role: UserRole.OWNER,
      email: ownerBEmail,
    });
  });

  afterAll(async () => {
    process.env.DB_USERNAME = previousDbUser;
    process.env.DB_PASSWORD = previousDbPassword;
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('POST /inventory/adjustments/manual handles INITIAL_STOCK + perishable batch, MANUAL_IN, MANUAL_OUT FEFO, RBAC 403, and RLS isolation', async () => {
    const milkId = await seedInsumo({
      tenantId: tenantA,
      name: 'Leche Entera 3A',
      purchaseUom: 'ml',
      consumptionUom: 'ml',
      isPerishable: true,
    });

    // CASHIER is blocked by RolesGuard.
    await request(app.getHttpServer())
      .post('/api/inventory/adjustments/manual')
      .set('Authorization', `Bearer ${tokenCashierA}`)
      .send({
        insumoId: milkId,
        adjustmentType: 'INITIAL_STOCK',
        quantity: 1000,
        unitCostNio: 0.05,
        lotCode: 'L-3A-DENY',
        expirationDate: '2027-06-01',
      })
      .expect(403);

    // Cross-tenant owner gets 404 (cannot see tenantA insumo).
    await request(app.getHttpServer())
      .post('/api/inventory/adjustments/manual')
      .set('Authorization', `Bearer ${tokenOwnerB}`)
      .send({
        insumoId: milkId,
        adjustmentType: 'INITIAL_STOCK',
        quantity: 1000,
        unitCostNio: 0.05,
        lotCode: 'L-3A-CROSS',
        expirationDate: '2027-06-01',
      })
      .expect(404);

    // INITIAL_STOCK creates batch and kardex INITIAL_STOCK row.
    const initRes = await request(app.getHttpServer())
      .post('/api/inventory/adjustments/manual')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: milkId,
        adjustmentType: 'INITIAL_STOCK',
        quantity: 1000,
        unitCostNio: 0.05,
        lotCode: 'L-3A-1',
        expirationDate: '2027-03-01',
        observation: 'Apertura cámara fría',
      })
      .expect(201);

    expect(initRes.body.newStock).toBe(1000);
    expect(initRes.body.averageCostAfterNio).toBe(0.05);
    expect(initRes.body.batchId).toBeTruthy();

    // MANUAL_IN adds second lot with later expiration.
    await request(app.getHttpServer())
      .post('/api/inventory/adjustments/manual')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: milkId,
        adjustmentType: 'MANUAL_IN',
        quantity: 500,
        unitCostNio: 0.08,
        lotCode: 'L-3A-2',
        expirationDate: '2027-05-01',
        observation: 'Reposición interna',
      })
      .expect(201);

    // MANUAL_OUT draws FEFO (consumes from L-3A-1 first).
    const outRes = await request(app.getHttpServer())
      .post('/api/inventory/adjustments/manual')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: milkId,
        adjustmentType: 'MANUAL_OUT',
        quantity: 400,
        observation: 'Muestra interna',
      })
      .expect(201);

    expect(outRes.body.newStock).toBe(1100);

    const batches: Array<{ batch_number: string; remaining_stock: string }> =
      await admin.query(
        `SELECT batch_number, remaining_stock FROM batches WHERE tenant_id = $1 AND insumo_id = $2 ORDER BY expiration_date ASC`,
        [tenantA, milkId],
      );
    expect(batches).toHaveLength(2);
    expect(batches[0].batch_number).toBe('L-3A-1');
    expect(Number(batches[0].remaining_stock)).toBe(600);
    expect(batches[1].batch_number).toBe('L-3A-2');
    expect(Number(batches[1].remaining_stock)).toBe(500);
  });

  it('POST /inventory/shrinkage/manual and POST /inventory/count-sessions/manual persist movements and serve R-05 PDF', async () => {
    const coffeeId = await seedInsumo({
      tenantId: tenantA,
      name: 'Café Grano 3A',
      purchaseUom: 'g',
      consumptionUom: 'g',
      stock: 0,
      avgCost: 0,
    });

    // Seed 500 g via INITIAL_STOCK so the PostgreSQL running-balance trigger holds.
    await request(app.getHttpServer())
      .post('/api/inventory/adjustments/manual')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: coffeeId,
        adjustmentType: 'INITIAL_STOCK',
        quantity: 500,
        unitCostNio: 0.5,
        observation: 'Carga inicial café QA',
      })
      .expect(201);

    // Shrinkage manual deduction.
    await request(app.getHttpServer())
      .post('/api/inventory/shrinkage/manual')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: coffeeId,
        quantity: 50,
        reason: 'DETERIORO_BODEGA',
        observation: 'Bolsa rota en estante',
      })
      .expect(201);

    const afterShrink: Array<{ stock: string }> = await admin.query(
      `SELECT stock FROM insumos WHERE id = $1`,
      [coffeeId],
    );
    expect(Number(afterShrink[0].stock)).toBe(450);

    // Count session manual: physical 430 -> variance -20.
    const countRes = await request(app.getHttpServer())
      .post('/api/inventory/count-sessions/manual')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        countedBy: 'María López',
        warehouseName: 'Bodega QA 3A',
        notes: 'Conteo cierre QA',
        entries: [{ insumoId: coffeeId, physicalQuantity: 430 }],
      })
      .expect(201);

    expect(countRes.body.movementsCreated).toBe(1);
    const sessionId: string = countRes.body.sessionId;

    const afterCount: Array<{ stock: string }> = await admin.query(
      `SELECT stock FROM insumos WHERE id = $1`,
      [coffeeId],
    );
    expect(Number(afterCount[0].stock)).toBe(430);

    // R-05 printable PDF endpoint returns real %PDF bytes.
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/inventory/reports/count-sessions/${sessionId}/printable-list`)
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    const pdfBuf = pdfRes.body as Buffer;
    expect(pdfBuf.subarray(0, 4).toString('utf8')).toBe('%PDF');
  });

  it('supports friendly UoM 454 (lb->g), opt-in density conversion (lb->ml), and SIMPLE resale packaging (caja->unidad)', async () => {
    // 1. Friendly 454 for lb -> g passes.
    await request(app.getHttpServer())
      .post('/api/insumos')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        name: 'Harina 454 QA',
        purchaseUom: 'lb',
        consumptionUom: 'g',
        conversionFactor: 454,
      })
      .expect(201);

    // 2. Mass <-> volume without density flag fails 400.
    await request(app.getHttpServer())
      .post('/api/insumos')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        name: 'Miel Sin Densidad QA',
        purchaseUom: 'lb',
        consumptionUom: 'ml',
        conversionFactor: 320,
      })
      .expect(400);

    // 3. Mass <-> volume WITH allowDensityConversion: true passes.
    await request(app.getHttpServer())
      .post('/api/insumos')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        name: 'Miel Con Densidad QA',
        purchaseUom: 'lb',
        consumptionUom: 'ml',
        conversionFactor: 320,
        allowDensityConversion: true,
      })
      .expect(201);

    // 4. SIMPLE DIRECT_STOCK product with caja -> unidad (24).
    const prodRes = await request(app.getHttpServer())
      .post('/api/products')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        name: 'Coca-Cola 355ml QA',
        uom: 'unidad',
        product_type: 'SIMPLE',
        inventory_policy: 'DIRECT_STOCK',
        sellPrice: 35,
        purchaseUom: 'caja',
        conversionFactor: 24,
      })
      .expect(201);

    expect(prodRes.body.purchaseUom).toBe('caja');
    expect(Number(prodRes.body.conversionFactor)).toBe(24);

    // Verify GET /products/:id hydrates packaging.
    const getProdRes = await request(app.getHttpServer())
      .get(`/api/products/${prodRes.body.id}`)
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .expect(200);
    expect(getProdRes.body.purchaseUom).toBe('caja');
    expect(Number(getProdRes.body.conversionFactor)).toBe(24);

    // Find backing PRODUCT_RESALE insumo and purchase 1 caja -> +24 units.
    const backingRows: Array<{ id: string; conversionFactor: string }> =
      await admin.query(
        `SELECT id, "conversionFactor" FROM insumos WHERE tenant_id = $1 AND managed_product_id = $2`,
        [tenantA, prodRes.body.id],
      );
    expect(backingRows).toHaveLength(1);
    expect(Number(backingRows[0].conversionFactor)).toBe(24);

    await request(app.getHttpServer())
      .post('/api/inventory/purchases/manual')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: backingRows[0].id,
        supplierId: supplierA,
        invoiceNumber: `FAC-CAJA-${randomUUID().slice(0, 6)}`,
        quantity: 1,
        unitCost: 480,
        currency: 'NIO',
        invoiceDate: '2026-12-21',
        entryTimestamp: new Date().toISOString(),
        fxRateMode: 'official',
        costIncludesIva: false,
      })
      .expect(201);

    const updatedProd = await request(app.getHttpServer())
      .get(`/api/products/${prodRes.body.id}`)
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .expect(200);
    expect(Number(updatedProd.body.stock)).toBe(24);
  });
});
