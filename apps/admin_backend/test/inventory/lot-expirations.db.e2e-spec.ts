import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
import { EntitlementsService } from '../../src/modules/entitlements/entitlements.service';
import { CapabilitiesGuard } from '../../src/modules/entitlements/guards/capabilities.guard';
import { InventoryReportsController } from '../../src/modules/inventory/controllers/inventory-reports.controller';
import { InventoryReportsService } from '../../src/modules/inventory/services/inventory-reports.service';
import { CountSessionPrintableService } from '../../src/modules/inventory/services/count-session-printable.service';
import { InventoryValuationService } from '../../src/modules/inventory/inventory-valuation.service';
import { TheoreticalCostService } from '../../src/modules/inventory/services/theoretical-cost.service';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { Insumo } from '../../src/modules/inventory/entities/insumo.entity';
import { UomConversion } from '../../src/modules/inventory/entities/uom-conversion.entity';
import { Batch } from '../../src/modules/inventory/entities/batch.entity';
import type { LotExpirationAlertsReportDto } from '../../src/modules/inventory/dto/inventory-reports.dto';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import {
  createIdentityJwtConfigProvider,
  createIdentityJwtTestConfigProvider,
  signIdentityJwtAccessToken,
} from '../support/identity-jwt-test.fixture';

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

describe('GET /inventory/reports/lot-expirations (Real HTTP + PostgreSQL RLS E2E, #1026)', () => {
  jest.setTimeout(180000);

  let app: INestApplication<App>;
  let admin: DataSource;
  let runtime: DataSource;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let jwtService: JwtService;

  let tenantA: string;
  let tenantB: string;
  let tenantBasic: string;

  const seedTenant = async (
    label: string,
    planCode: string,
  ): Promise<string> => {
    const tenantId = randomUUID();
    await admin.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [
        tenantId,
        label,
        `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${tenantId.slice(0, 8)}`,
      ],
    );
    await admin.query(
      `INSERT INTO tenant_subscription (tenant_id, plan_code, status)
       VALUES ($1, $2, 'active')`,
      [tenantId, planCode],
    );
    return tenantId;
  };

  const seedInsumo = async (
    tenantId: string,
    name: string,
    uom: string,
  ): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO insumos
         (id, tenant_id, name, "purchaseUom", "consumptionUom", stock, costo_promedio_nio, is_active, is_perishable)
       VALUES ($1, $2, $3, $4, $4, 20, 100, true, true)`,
      [id, tenantId, name, uom],
    );
    return id;
  };

  const seedBatch = async (input: {
    tenantId: string;
    insumoId: string;
    batchNumber: string;
    receivedDate: string;
    expirationDate: string;
    remainingStock: number;
    cost: number;
  }): Promise<string> => {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO batches
         (id, tenant_id, insumo_id, batch_number, received_date, expiration_date, remaining_stock, cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        input.tenantId,
        input.insumoId,
        input.batchNumber,
        input.receivedDate,
        input.expirationDate,
        input.remainingStock,
        input.cost,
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

    runtime = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      username: fixture.runtimeRoleName,
      password: fixture.runtimeRolePassword,
      schema: fixture.schema,
      entities: [Tenant, Insumo, UomConversion, Batch],
      ...poolCleanupExtra,
    });
    await runtime.initialize();

    tenantA = await seedTenant('Tenant A Pro', 'PRO');
    tenantB = await seedTenant('Tenant B Pro', 'PRO');
    tenantBasic = await seedTenant('Tenant C Esencial', 'ESENCIAL');

    const lecheA = await seedInsumo(tenantA, 'Leche Entera', 'lt');
    const quesoA = await seedInsumo(tenantA, 'Queso Mozzarella', 'kg');
    const carneB = await seedInsumo(tenantB, 'Carne B', 'kg');

    // Tenant A: 1 expired, 1 expiring in 10 days, 1 depleted, 1 far-future
    await seedBatch({
      tenantId: tenantA,
      insumoId: lecheA,
      batchNumber: 'LOT-A-EXP',
      receivedDate: '2026-11-01',
      expirationDate: '2026-12-06',
      remainingStock: 4,
      cost: 50,
    });
    await seedBatch({
      tenantId: tenantA,
      insumoId: quesoA,
      batchNumber: 'LOT-A-SOON',
      receivedDate: '2026-11-25',
      expirationDate: '2026-12-20',
      remainingStock: 3,
      cost: 120,
    });
    await seedBatch({
      tenantId: tenantA,
      insumoId: lecheA,
      batchNumber: 'LOT-A-EMPTY',
      receivedDate: '2026-10-01',
      expirationDate: '2026-12-01',
      remainingStock: 0,
      cost: 50,
    });
    await seedBatch({
      tenantId: tenantA,
      insumoId: quesoA,
      batchNumber: 'LOT-A-FAR',
      receivedDate: '2026-12-01',
      expirationDate: '2027-04-01',
      remainingStock: 10,
      cost: 120,
    });

    // Tenant B: expired lot that must never leak to Tenant A
    await seedBatch({
      tenantId: tenantB,
      insumoId: carneB,
      batchNumber: 'LOT-B-EXP',
      receivedDate: '2026-11-01',
      expirationDate: '2026-12-01',
      remainingStock: 8,
      cost: 200,
    });

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [InventoryReportsController],
      providers: [
        { provide: DataSource, useValue: runtime },
        InventoryReportsService,
        InventoryValuationService,
        {
          provide: CountSessionPrintableService,
          useValue: {},
        },
        {
          provide: TheoreticalCostService,
          useValue: {},
        },
        EntitlementsService,
        CapabilitiesGuard,
        AuthGuard,
        RolesGuard,
        TenantInterceptor,
        Reflector,
        createIdentityJwtTestConfigProvider(),
        createIdentityJwtConfigProvider(),
        JwtService,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('rejects unauthenticated requests (401), CASHIER role (403), and BASIC plan without inventory.retail (403)', async () => {
    await request(app.getHttpServer())
      .get('/inventory/reports/lot-expirations')
      .expect(401);

    const cashierToken = signIdentityJwtAccessToken(jwtService, {
      sub: randomUUID(),
      tenant_id: tenantA,
      role: UserRole.CASHIER,
      email: 'cashier@a.test',
    });
    await request(app.getHttpServer())
      .get('/inventory/reports/lot-expirations')
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(403);

    const basicOwnerToken = signIdentityJwtAccessToken(jwtService, {
      sub: randomUUID(),
      tenant_id: tenantBasic,
      role: UserRole.OWNER,
      email: 'owner@basic.test',
    });
    await request(app.getHttpServer())
      .get('/inventory/reports/lot-expirations')
      .set('Authorization', `Bearer ${basicOwnerToken}`)
      .expect(403);
  });

  it('returns FEFO lot expiration alerts with RLS isolation and windowDays filtering', async () => {
    const ownerTokenA = signIdentityJwtAccessToken(jwtService, {
      sub: randomUUID(),
      tenant_id: tenantA,
      role: UserRole.OWNER,
      email: 'owner@a.test',
    });

    const res15 = await request(app.getHttpServer())
      .get('/inventory/reports/lot-expirations?windowDays=15&asOf=2026-12-10')
      .set('Authorization', `Bearer ${ownerTokenA}`)
      .expect(200);

    const body15 = res15.body as LotExpirationAlertsReportDto;
    expect(body15.totalLotsCount).toBe(2);
    expect(body15.expiredCount).toBe(1);
    expect(body15.expiringSoonCount).toBe(1);
    expect(body15.expiredValueNio).toBe(200);
    expect(body15.expiringSoonValueNio).toBe(360);
    expect(body15.lots.map((l) => l.batchNumber)).toEqual([
      'LOT-A-EXP',
      'LOT-A-SOON',
    ]);
    expect(body15.lots.some((l) => l.batchNumber === 'LOT-B-EXP')).toBe(false);

    const res7 = await request(app.getHttpServer())
      .get('/inventory/reports/lot-expirations?windowDays=7&asOf=2026-12-10')
      .set('Authorization', `Bearer ${ownerTokenA}`)
      .expect(200);

    const body7 = res7.body as LotExpirationAlertsReportDto;
    expect(body7.totalLotsCount).toBe(1);
    expect(body7.lots[0]?.batchNumber).toBe('LOT-A-EXP');
  });
});
