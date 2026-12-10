import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import * as ExcelJS from 'exceljs';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { PermissionsGuard } from '../../src/modules/identity/guards/permissions.guard';
import {
  User,
  UserRole,
} from '../../src/modules/identity/entities/user.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { ImportStagingController } from '../../src/modules/onboarding/controllers/import-staging.controller';
import { ImportStagingService } from '../../src/modules/onboarding/services/import-staging.service';
import { CanonicalCsvParserService } from '../../src/modules/onboarding/services/canonical-csv-parser.service';
import { ImportStaging } from '../../src/modules/onboarding/entities/import-staging.entity';
import { ProductImportSession } from '../../src/modules/onboarding/entities/product-import-session.entity';
import { LegacyOnboardingMigrationReceipt } from '../../src/modules/onboarding/entities/legacy-migration-receipt.entity';
import { Product } from '../../src/modules/inventory/entities/product.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { DEVICE_SYNC_JWT_CONFIG } from '../../src/modules/identity/config/device-sync-jwt.config';
import {
  createIdentityJwtConfigProvider,
  createIdentityJwtTestConfigProvider,
  IDENTITY_JWT_TEST_CONFIG,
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

const binaryParser = (
  res: request.Response,
  callback: (err: Error | null, data: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

describe('Migration Report & Dry-Run (Real HTTP + PostgreSQL RLS E2E, #1039)', () => {
  jest.setTimeout(180000);

  let app: INestApplication<App>;
  let admin: DataSource;
  let runtime: DataSource;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let jwtService: JwtService;

  let tenantA: string;
  let tenantB: string;
  let ownerAId: string;
  let cashierAId: string;
  let ownerBId: string;

  const seedTenantAndUser = async (
    label: string,
    role: UserRole,
  ): Promise<{ tenantId: string; userId: string }> => {
    const tenantId = randomUUID();
    const userId = randomUUID();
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
       VALUES ($1, 'PRO', 'active')`,
      [tenantId],
    );
    await admin.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, name, role, is_active, security_version)
       VALUES ($1, $2, $3, 'hash', $4, $5, true, 1)`,
      [
        userId,
        tenantId,
        `${role.toLowerCase()}-${tenantId.slice(0, 6)}@test.local`,
        `${label} ${role}`,
        role,
      ],
    );
    return { tenantId, userId };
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
      entities: [
        Tenant,
        User,
        SecurityProfile,
        Product,
        ImportStaging,
        ProductImportSession,
        LegacyOnboardingMigrationReceipt,
      ],
      ...poolCleanupExtra,
    });
    await runtime.initialize();

    const a = await seedTenantAndUser('Tenant A Mig', UserRole.OWNER);
    tenantA = a.tenantId;
    ownerAId = a.userId;

    cashierAId = randomUUID();
    await admin.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, name, role, is_active, security_version)
       VALUES ($1, $2, 'cashier-mig@test.local', 'hash', 'Cashier A', 'CASHIER', true, 1)`,
      [cashierAId, tenantA],
    );

    const b = await seedTenantAndUser('Tenant B Mig', UserRole.OWNER);
    tenantB = b.tenantId;
    ownerBId = b.userId;

    // Seed 1 existing product in Tenant A to verify duplicate detection
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type, "sellPrice", is_active)
       VALUES ($1, $2, 'Café Espresso', 'VASO', 'SIMPLE', 65, true)`,
      [randomUUID(), tenantA],
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ImportStagingController],
      providers: [
        { provide: DataSource, useValue: runtime },
        {
          provide: getRepositoryToken(ImportStaging),
          useValue: runtime.getRepository(ImportStaging),
        },
        {
          provide: getRepositoryToken(Product),
          useValue: runtime.getRepository(Product),
        },
        {
          provide: getRepositoryToken(ProductImportSession),
          useValue: runtime.getRepository(ProductImportSession),
        },
        {
          provide: getRepositoryToken(LegacyOnboardingMigrationReceipt),
          useValue: runtime.getRepository(LegacyOnboardingMigrationReceipt),
        },
        CanonicalCsvParserService,
        ImportStagingService,
        AuthGuard,
        RolesGuard,
        PermissionsGuard,
        TenantInterceptor,
        Reflector,
        createIdentityJwtTestConfigProvider(),
        createIdentityJwtConfigProvider(),
        {
          provide: DEVICE_SYNC_JWT_CONFIG,
          useValue: {
            secret: IDENTITY_JWT_TEST_CONFIG.secret,
            issuer: IDENTITY_JWT_TEST_CONFIG.issuer,
            audience: 'omnifood-sync',
            accessTtlSeconds: 900,
            clockToleranceSeconds: 5,
          },
        },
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

  const signToken = (
    userId: string,
    tenantId: string,
    role: UserRole,
    email: string,
  ): string =>
    signIdentityJwtAccessToken(jwtService, {
      sub: userId,
      tenant_id: tenantId,
      role,
      email,
    });

  it('supports dry-run simulation without mutating products, commits with MigrationReport, enforces RBAC/RLS, and exports CSV/XLSX/JSON', async () => {
    const server = app.getHttpServer();
    const ownerEmail = 'owner-a@test.local';
    const ownerAToken = signToken(
      ownerAId,
      tenantA,
      UserRole.OWNER,
      ownerEmail,
    );
    const cashierAToken = signToken(
      cashierAId,
      tenantA,
      UserRole.CASHIER,
      'cashier-mig@test.local',
    );
    const ownerBToken = signToken(
      ownerBId,
      tenantB,
      UserRole.OWNER,
      'owner-b@test.local',
    );

    const sessionToken = randomUUID();

    // Upload staging batch
    const uploadRes = await request(server)
      .post('/onboarding/import/upload')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        sessionToken,
        rows: [
          {
            nombre: 'Té Helado Limón',
            sku: 'TE-01',
            precioVenta: 75,
            costoInsumo: 22,
            categoria: 'Bebidas',
            uom: 'VASO',
            stockInicial: 0,
          },
          {
            nombre: 'Galleta Sin Costo',
            sku: 'GAL-01',
            precioVenta: 45,
            uom: 'UNIDAD',
            stockInicial: 12,
          },
          {
            nombre: 'Café Espresso',
            sku: 'ESP-01',
            precioVenta: 70,
            costoInsumo: 20,
            categoria: 'Café',
            uom: 'VASO',
          },
          {
            nombre: 'Fila Mala',
            sku: 'BAD-01',
            precioVenta: -5,
          },
        ],
      })
      .expect(201);

    expect(uploadRes.body.totalRows).toBe(4);
    expect(uploadRes.body.validRows).toBe(3);
    expect(uploadRes.body.errorRows).toBe(1);

    // 1. Dry-run simulation must NOT mutate products table
    const dryRunRes = await request(server)
      .post('/onboarding/import/commit')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        sessionToken,
        mode: 'VALID_ONLY',
        duplicateResolution: 'REPLACE',
        dryRun: true,
      })
      .expect(201);

    expect(dryRunRes.body.executionType).toBe('dry_run');
    expect(dryRunRes.body.productsCreated).toBe(2);
    expect(dryRunRes.body.productsUpdated).toBe(1);
    expect(dryRunRes.body.migrationReport).toMatchObject({
      executionType: 'dry_run',
      executedBy: ownerEmail,
      totalReceived: 4,
      totalImported: 3,
      totalRejected: 1,
      duplicatesDetectedCount: 1,
      itemsWithoutCostCount: 1,
      itemsWithoutCategoryCount: 1,
      stockDiscrepanciesCount: 1,
    });

    const [{ count: productCountBeforeCommit }] = await admin.query(
      `SELECT count(*)::int AS count FROM products WHERE tenant_id = $1`,
      [tenantA],
    );
    expect(productCountBeforeCommit).toBe(1); // Only the pre-seeded Café Espresso

    // 2. Real commit
    const commitRes = await request(server)
      .post('/onboarding/import/commit')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        sessionToken,
        mode: 'VALID_ONLY',
        duplicateResolution: 'REPLACE',
      })
      .expect(201);

    expect(commitRes.body.executionType).toBe('committed');
    expect(commitRes.body.totalCommitted).toBe(3);
    expect(commitRes.body.migrationReport.executionType).toBe('committed');
    expect(commitRes.body.migrationReport.executedBy).toBe(ownerEmail);

    const [{ count: productCountAfterCommit }] = await admin.query(
      `SELECT count(*)::int AS count FROM products WHERE tenant_id = $1`,
      [tenantA],
    );
    expect(productCountAfterCommit).toBe(3);

    // 3. Auth, RBAC & RLS isolation on GET migration-report
    await request(server)
      .get(`/onboarding/import/migration-report/${sessionToken}`)
      .expect(401);

    await request(server)
      .get(`/onboarding/import/migration-report/${sessionToken}`)
      .set('Authorization', `Bearer ${cashierAToken}`)
      .expect(403);

    await request(server)
      .get(`/onboarding/import/migration-report/${sessionToken}`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .expect(404);

    const reportRes = await request(server)
      .get(`/onboarding/import/migration-report/${sessionToken}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(reportRes.body.executionType).toBe('committed');
    expect(reportRes.body.itemsWithoutCost[0].productName).toBe(
      'Galleta Sin Costo',
    );

    // 4. Exports: CSV, XLSX, JSON, and 400 on invalid format
    const csvRes = await request(server)
      .get(
        `/onboarding/import/migration-report/${sessionToken}/export?format=csv`,
      )
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Galleta Sin Costo');
    expect(csvRes.text).toContain('ERROR_FILA');

    const xlsxRes = await request(server)
      .get(
        `/onboarding/import/migration-report/${sessionToken}/export?format=xlsx`,
      )
      .set('Authorization', `Bearer ${ownerAToken}`)
      .buffer(true)
      .parse(binaryParser)
      .expect(200);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);
    const sheet = wb.getWorksheet('Informe Migracion');
    expect(sheet).toBeDefined();
    expect(sheet.rowCount).toBeGreaterThan(10);

    const jsonRes = await request(server)
      .get(
        `/onboarding/import/migration-report/${sessionToken}/export?format=json`,
      )
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');

    await request(server)
      .get(
        `/onboarding/import/migration-report/${sessionToken}/export?format=pdf`,
      )
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(400);
  });
});
