import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/core/app/app.module';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
import {
  provisionDeviceSyncCredential,
  signDeviceSyncAccessToken,
} from '../support/device-sync-e2e.helper';
import { signIdentityJwtAccessToken } from '../support/identity-jwt-test.fixture';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';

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

describe('Inventory P2 Batch 3B (Real HTTP + AppModule + PostgreSQL RLS E2E)', () => {
  jest.setTimeout(180000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let previousDbUser: string | undefined;
  let previousDbPassword: string | undefined;

  let tenantA: string;
  let tenantB: string;
  let tokenOwnerA: string;
  let tokenCashierA: string;
  let tokenOwnerB: string;
  let deviceTokenA: string;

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

  const seedInsumo = async (params: {
    tenantId: string;
    name: string;
    stock: number;
    avgCost: number;
  }): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO insumos
         (id, tenant_id, name, "purchaseUom", "consumptionUom", "conversionFactor", stock, existencia_actual, costo_promedio_nio, is_active, is_perishable)
       VALUES ($1, $2, $3, 'g', 'g', 1, $4, $4, $5, true, false)`,
      [id, params.tenantId, params.name, params.stock, params.avgCost],
    );
    return id;
  };

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'warehouses',
        'warehouse_insumo_balances',
        'warehouse_transfers',
        'insumos',
        'suppliers',
        'inventory_kardex',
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

    tenantA = await seedTenant('P2 Batch 3B Tenant A');
    tenantB = await seedTenant('P2 Batch 3B Tenant B');

    const ownerAEmail = `owner-a-${tenantA.slice(0, 6)}@test.ni`;
    const cashierAEmail = `cashier-a-${tenantA.slice(0, 6)}@test.ni`;
    const ownerBEmail = `owner-b-${tenantB.slice(0, 6)}@test.ni`;

    const ownerA = await seedUser(tenantA, UserRole.OWNER, ownerAEmail);
    const cashierA = await seedUser(tenantA, UserRole.CASHIER, cashierAEmail);
    const ownerB = await seedUser(tenantB, UserRole.OWNER, ownerBEmail);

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

    const device = await provisionDeviceSyncCredential(admin, {
      tenantId: tenantA,
      deviceId: `pos-3b-${tenantA.slice(0, 6)}`,
      schema: fixture.schema,
      scopes: ['sync:push', 'sync:pull'],
    });
    deviceTokenA = signDeviceSyncAccessToken(app, device);
  });

  afterAll(async () => {
    process.env.DB_USERNAME = previousDbUser;
    process.env.DB_PASSWORD = previousDbPassword;
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('warehouse CRUD + inter-warehouse transfer conserves stock/CPP, records paired kardex, enforces RBAC and RLS', async () => {
    const coffeeId = await seedInsumo({
      tenantId: tenantA,
      name: 'Café Bodega 3B',
      stock: 0,
      avgCost: 0,
    });

    // Seed initial stock through the real endpoint so inventory_kardex running balance matches
    await request(app.getHttpServer())
      .post('/api/inventory/adjustments/manual')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: coffeeId,
        adjustmentType: 'INITIAL_STOCK',
        quantity: 1000,
        unitCostNio: 0.75,
        observation: 'Carga inicial QA 3B',
      })
      .expect(201);

    // CASHIER blocked
    await request(app.getHttpServer())
      .get('/api/inventory/warehouses')
      .set('Authorization', `Bearer ${tokenCashierA}`)
      .expect(403);

    // Create two warehouses
    const originRes = await request(app.getHttpServer())
      .post('/api/inventory/warehouses')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({ name: 'Bodega Central 3B', description: 'Almacén principal' })
      .expect(201);
    const destRes = await request(app.getHttpServer())
      .post('/api/inventory/warehouses')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({ name: 'Barra 3B', description: 'Punto de preparación' })
      .expect(201);

    const originId = originRes.body.id as string;
    const destId = destRes.body.id as string;

    // Transfer 250g from origin to destination
    const transferRes = await request(app.getHttpServer())
      .post('/api/inventory/warehouses/transfers')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: coffeeId,
        fromWarehouseId: originId,
        toWarehouseId: destId,
        quantity: 250,
        notes: 'Reposición inicial barra',
      })
      .expect(201);

    expect(transferRes.body.fromBalanceStock).toBe(750);
    expect(transferRes.body.toBalanceStock).toBe(250);
    expect(transferRes.body.transfer.totalCostNio).toBe(187.5);

    // Reject insufficient balance
    await request(app.getHttpServer())
      .post('/api/inventory/warehouses/transfers')
      .set('Authorization', `Bearer ${tokenOwnerA}`)
      .send({
        insumoId: coffeeId,
        fromWarehouseId: destId,
        toWarehouseId: originId,
        quantity: 500,
      })
      .expect(400);

    // Verify paired kardex entries and conserved total stock/CPP
    const [insumoRow] = await admin.query(
      `SELECT stock, costo_promedio_nio FROM insumos WHERE id = $1`,
      [coffeeId],
    );
    expect(Number(insumoRow.stock)).toBe(1000);
    expect(Number(insumoRow.costo_promedio_nio)).toBe(0.75);

    const kardexRows = await admin.query(
      `SELECT source_document_type, quantity FROM inventory_kardex
       WHERE insumo_id = $1 AND source_document_type LIKE 'WAREHOUSE_TRANSFER_%'
       ORDER BY id ASC`,
      [coffeeId],
    );
    expect(kardexRows).toHaveLength(2);
    expect(kardexRows[0].source_document_type).toBe('WAREHOUSE_TRANSFER_OUT');
    expect(Number(kardexRows[0].quantity)).toBe(-250);
    expect(kardexRows[1].source_document_type).toBe('WAREHOUSE_TRANSFER_IN');
    expect(Number(kardexRows[1].quantity)).toBe(250);

    // RLS isolation: Tenant B sees zero warehouses, balances, or transfers
    const bWarehouses = await request(app.getHttpServer())
      .get('/api/inventory/warehouses')
      .set('Authorization', `Bearer ${tokenOwnerB}`)
      .expect(200);
    expect(bWarehouses.body).toEqual([]);

    const bTransfers = await request(app.getHttpServer())
      .get('/api/inventory/warehouses/transfers')
      .set('Authorization', `Bearer ${tokenOwnerB}`)
      .expect(200);
    expect(bTransfers.body).toEqual([]);
  });

  it('POST /inventory/suppliers/sync upserts POS supplier with UUID preservation so subsequent purchase succeeds', async () => {
    const posSupplierId = randomUUID();
    const insumoId = await seedInsumo({
      tenantId: tenantA,
      name: 'Azúcar Sync 3B',
      stock: 0,
      avgCost: 0,
    });

    // First push creates supplier with exact POS UUID
    const syncRes = await request(app.getHttpServer())
      .post('/api/inventory/suppliers/sync')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({
        suppliers: [
          {
            id: posSupplierId,
            name: 'Distribuidora POS Local',
            phone: '2255-8899',
            contactPerson: 'Carlos',
            creditTerms: 'CONTADO',
            isActive: true,
          },
        ],
      })
      .expect(201);

    expect(syncRes.body.acceptedIds).toEqual([posSupplierId]);

    // Idempotent second push updates contact person without duplicating
    await request(app.getHttpServer())
      .post('/api/inventory/suppliers/sync')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({
        suppliers: [
          {
            id: posSupplierId,
            name: 'Distribuidora POS Local',
            contactPerson: 'Carlos Actualizado',
          },
        ],
      })
      .expect(201);

    // Purchase referencing the POS-created supplier UUID now succeeds
    await request(app.getHttpServer())
      .post('/api/inventory/purchases')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({
        id: randomUUID(),
        insumoId,
        supplierId: posSupplierId,
        invoiceNumber: `FAC-3B-${Date.now()}`,
        quantity: 50,
        unitCost: 2.5,
        currency: 'NIO',
        invoiceDate: '2026-12-22',
        entryTimestamp: '2026-12-22T15:00:00.000Z',
      })
      .expect(201);

    // Tenant B cannot see Tenant A's synced supplier
    const bSuppliers = await request(app.getHttpServer())
      .get('/api/inventory/suppliers')
      .set('Authorization', `Bearer ${tokenOwnerB}`)
      .expect(200);
    expect(bSuppliers.body).toEqual([]);
  });
});
