import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import * as ExcelJS from 'exceljs';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../../src/modules/identity/guards/authoritative-current-user.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { CurrentUserAuthorizationService } from '../../src/modules/identity/services/current-user-authorization.service';
import {
  User,
  UserRole,
} from '../../src/modules/identity/entities/user.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { AuditLog } from '../../src/modules/identity/entities/audit-log.entity';
import { ReportsController } from '../../src/modules/sales/controllers/reports.controller';
import { SalesReportsService } from '../../src/modules/sales/services/sales-reports.service';
import { FiscalReportsService } from '../../src/modules/sales/services/fiscal-reports.service';
import { SalesExportService } from '../../src/modules/sales/services/sales-export.service';
import { VetExonerationReportService } from '../../src/modules/sales/services/vet-exoneration-report.service';
import {
  REPORTS_PER_TENANT_LIMIT,
  REPORT_THROTTLE_TTL_MS,
  TENANT_REPORT_THROTTLER_NAME,
} from '../../src/modules/sales/security/report-throttle.config';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { Insumo } from '../../src/modules/inventory/entities/insumo.entity';
import { UomConversion } from '../../src/modules/inventory/entities/uom-conversion.entity';
import { Product } from '../../src/modules/inventory/entities/product.entity';
import { ProductInventoryMappingVersion } from '../../src/modules/inventory/entities/product-inventory-mapping-version.entity';
import { CatalogValue } from '../../src/modules/catalog/entities/catalog-value.entity';
import { Invoice } from '../../src/modules/sales/entities/invoice.entity';
import { InvoiceItem } from '../../src/modules/sales/entities/invoice-item.entity';
import { InvoiceItemModifier } from '../../src/modules/sales/entities/invoice-item-modifier.entity';
import { Payment } from '../../src/modules/sales/entities/payment.entity';
import { CashShiftSession } from '../../src/modules/sales/entities/cash-shift.entity';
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
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

describe('Low-Rotation & Zero-Sales Report (Real HTTP + PostgreSQL RLS E2E, #1028)', () => {
  jest.setTimeout(180000);

  let app: INestApplication<App>;
  let admin: DataSource;
  let runtime: DataSource;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let jwtService: JwtService;

  let tenantA: string;
  let tenantB: string;
  let ownerAId: string;
  let managerAId: string;
  let cashierAId: string;
  let ownerBId: string;

  const seedTenant = async (label: string): Promise<{ tenantId: string }> => {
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
       VALUES ($1, 'PRO', 'active')`,
      [tenantId],
    );
    return { tenantId };
  };

  const seedUser = async (
    tenantId: string,
    role: UserRole,
    label: string,
  ): Promise<string> => {
    const userId = randomUUID();
    await admin.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, name, role, is_active, security_version)
       VALUES ($1, $2, $3, 'hash', $4, $5, true, 1)`,
      [
        userId,
        tenantId,
        `${role.toLowerCase()}-${userId.slice(0, 6)}@test.local`,
        label,
        role,
      ],
    );
    return userId;
  };

  const seedDirectProduct = async (params: {
    tenantId: string;
    name: string;
    categoryCode: string;
    sellPrice: number;
    stock: number;
    averageCost: number;
    isActive?: boolean;
  }): Promise<string> => {
    const productId = randomUUID();
    const insumoId = randomUUID();
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type, inventory_policy, category_code, stock, "averageCost", "sellPrice", is_active)
       VALUES ($1, $2, $3, 'UNIDAD', 'SIMPLE', 'DIRECT_STOCK', $4, $5, $6, $7, $8)`,
      [
        productId,
        params.tenantId,
        params.name,
        params.categoryCode,
        params.stock,
        params.averageCost,
        params.sellPrice,
        params.isActive ?? true,
      ],
    );
    await admin.query(
      `INSERT INTO insumos (id, tenant_id, name, "purchaseUom", "consumptionUom", "conversionFactor", stock, existencia_actual, costo_promedio_nio, catalog_kind, managed_product_id, is_active)
       VALUES ($1, $2, $3, 'UNIDAD', 'UNIDAD', 1, $4, $4, $5, 'PRODUCT_RESALE', $6, true)`,
      [
        insumoId,
        params.tenantId,
        params.name,
        params.stock,
        params.averageCost,
        productId,
      ],
    );
    await admin.query(
      `INSERT INTO product_inventory_mapping_versions (id, tenant_id, product_id, insumo_id)
       VALUES ($1, $2, $3, $4)`,
      [randomUUID(), params.tenantId, productId, insumoId],
    );
    return productId;
  };

  const seedPreparedProduct = async (params: {
    tenantId: string;
    name: string;
    categoryCode: string;
    sellPrice: number;
    isActive?: boolean;
  }): Promise<string> => {
    const productId = randomUUID();
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type, inventory_policy, category_code, stock, "averageCost", "sellPrice", is_active)
       VALUES ($1, $2, $3, 'VASO', 'PREPARED', 'NOT_TRACKED', $4, 0, 0, $5, $6)`,
      [
        productId,
        params.tenantId,
        params.name,
        params.categoryCode,
        params.sellPrice,
        params.isActive ?? true,
      ],
    );
    return productId;
  };

  const seedInvoice = async (params: {
    tenantId: string;
    userId: string;
    productId: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    createdAt: string;
    isCanceled?: boolean;
  }) => {
    const invoiceId = randomUUID();
    const total = params.quantity * params.unitPrice;
    await admin.query(
      `INSERT INTO invoices (id, tenant_id, invoice_number, user_id, type, subtotal, total_tax, total, is_canceled, created_at)
       VALUES ($1, $2, $3, $4, 'invoice', $5, 0, $5, $6, $7)`,
      [
        invoiceId,
        params.tenantId,
        `FAC-${invoiceId.slice(0, 8)}`,
        params.userId,
        total,
        params.isCanceled ?? false,
        params.createdAt,
      ],
    );
    await admin.query(
      `INSERT INTO invoice_items (id, invoice_id, tenant_id, product_id, product_name, quantity, unit_price, original_tax_rate, applied_tax_rate, tax_amount, total, discount)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 0, 0, $8, 0)`,
      [
        randomUUID(),
        invoiceId,
        params.tenantId,
        params.productId,
        params.productName,
        params.quantity,
        params.unitPrice,
        total,
      ],
    );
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
        AuditLog,
        Insumo,
        UomConversion,
        Product,
        ProductInventoryMappingVersion,
        CatalogValue,
        Invoice,
        InvoiceItem,
        InvoiceItemModifier,
        Payment,
        CashShiftSession,
      ],
      ...poolCleanupExtra,
    });
    await runtime.initialize();

    tenantA = (await seedTenant('Tenant A LowRot')).tenantId;
    tenantB = (await seedTenant('Tenant B LowRot')).tenantId;
    ownerAId = await seedUser(tenantA, UserRole.OWNER, 'Owner A');
    managerAId = await seedUser(tenantA, UserRole.MANAGER, 'Manager A');
    cashierAId = await seedUser(tenantA, UserRole.CASHIER, 'Cashier A');
    ownerBId = await seedUser(tenantB, UserRole.OWNER, 'Owner B');

    await admin.query(
      `INSERT INTO catalog_values (id, tenant_id, catalog_type, code, label, is_active, sort_order)
       VALUES ($1, $2, 'PRODUCT_CATEGORY', 'CAFE', 'Café Empacado', true, 1),
              ($3, $2, 'PRODUCT_CATEGORY', 'MERCH', 'Mercancía', true, 2)`,
      [randomUUID(), tenantA, randomUUID()],
    );

    // 1. Zero sales in period, sold 45 days ago, direct stock (10 * 120 = 1200 NIO)
    const pZeroOld = await seedDirectProduct({
      tenantId: tenantA,
      name: 'Café Molido 500g',
      categoryCode: 'CAFE',
      sellPrice: 280,
      stock: 10,
      averageCost: 120,
    });
    await seedInvoice({
      tenantId: tenantA,
      userId: ownerAId,
      productId: pZeroOld,
      productName: 'Café Molido 500g',
      quantity: 2,
      unitPrice: 280,
      createdAt: '2026-10-20T16:00:00.000Z',
    });

    // 2. Zero sales in period, never sold, direct stock (4 * 150 = 600 NIO)
    await seedDirectProduct({
      tenantId: tenantA,
      name: 'Termo Acero 500ml',
      categoryCode: 'MERCH',
      sellPrice: 450,
      stock: 4,
      averageCost: 150,
    });

    // 3. Zero sales (only canceled invoice in period), NOT_TRACKED
    const pZeroCanceledOnly = await seedPreparedProduct({
      tenantId: tenantA,
      name: 'Smoothie Fresa',
      categoryCode: 'BEBIDAS',
      sellPrice: 120,
    });
    await seedInvoice({
      tenantId: tenantA,
      userId: ownerAId,
      productId: pZeroCanceledOnly,
      productName: 'Smoothie Fresa',
      quantity: 3,
      unitPrice: 120,
      createdAt: '2026-12-01T16:00:00.000Z',
      isCanceled: true,
    });

    // 4. Low rotation: 1 unit sold
    const pLow1 = await seedPreparedProduct({
      tenantId: tenantA,
      name: 'Croissant Almendras',
      categoryCode: 'PAN',
      sellPrice: 95,
    });
    await seedInvoice({
      tenantId: tenantA,
      userId: ownerAId,
      productId: pLow1,
      productName: 'Croissant Almendras',
      quantity: 1,
      unitPrice: 95,
      createdAt: '2026-12-05T16:00:00.000Z',
    });

    // 5. Higher rotation: 5 units sold
    const pLow5 = await seedPreparedProduct({
      tenantId: tenantA,
      name: 'Americano Grande',
      categoryCode: 'CAFE',
      sellPrice: 80,
    });
    await seedInvoice({
      tenantId: tenantA,
      userId: ownerAId,
      productId: pLow5,
      productName: 'Americano Grande',
      quantity: 5,
      unitPrice: 80,
      createdAt: '2026-12-06T16:00:00.000Z',
    });

    // 6. Inactive product (must be excluded)
    await seedDirectProduct({
      tenantId: tenantA,
      name: 'Producto Inactivo',
      categoryCode: 'MERCH',
      sellPrice: 100,
      stock: 20,
      averageCost: 50,
      isActive: false,
    });

    // Tenant B product (must never leak to Tenant A)
    await seedDirectProduct({
      tenantId: tenantB,
      name: 'Secreto Tenant B',
      categoryCode: 'CAFE',
      sellPrice: 999,
      stock: 50,
      averageCost: 500,
    });

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          {
            name: TENANT_REPORT_THROTTLER_NAME,
            ttl: REPORT_THROTTLE_TTL_MS,
            limit: REPORTS_PER_TENANT_LIMIT,
          },
        ]),
      ],
      controllers: [ReportsController],
      providers: [
        { provide: DataSource, useValue: runtime },
        {
          provide: getRepositoryToken(Invoice),
          useValue: runtime.getRepository(Invoice),
        },
        {
          provide: getRepositoryToken(InvoiceItem),
          useValue: runtime.getRepository(InvoiceItem),
        },
        {
          provide: getRepositoryToken(Payment),
          useValue: runtime.getRepository(Payment),
        },
        {
          provide: getRepositoryToken(User),
          useValue: runtime.getRepository(User),
        },
        {
          provide: getRepositoryToken(CashShiftSession),
          useValue: runtime.getRepository(CashShiftSession),
        },
        {
          provide: getRepositoryToken(SecurityProfile),
          useValue: runtime.getRepository(SecurityProfile),
        },
        {
          provide: getRepositoryToken(AuditLog),
          useValue: runtime.getRepository(AuditLog),
        },
        SalesReportsService,
        {
          provide: FiscalReportsService,
          useValue: {},
        },
        {
          provide: SalesExportService,
          useValue: {},
        },
        {
          provide: VetExonerationReportService,
          useValue: {},
        },
        CurrentUserAuthorizationService,
        AuthGuard,
        AuthoritativeCurrentUserGuard,
        RolesGuard,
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
  ): string =>
    signIdentityJwtAccessToken(jwtService, {
      sub: userId,
      tenant_id: tenantId,
      role,
      email: `${role.toLowerCase()}@test.local`,
    });

  it('enforces auth (401), RBAC (403 CASHIER, 200 OWNER/MANAGER), RLS isolation, stock/capital math, and sorting', async () => {
    const server = app.getHttpServer();

    await request(server)
      .get(
        '/sales/reports/low-rotation?startDate=2026-11-11&endDate=2026-12-10',
      )
      .expect(401);

    const cashierToken = signToken(cashierAId, tenantA, UserRole.CASHIER);
    await request(server)
      .get(
        '/sales/reports/low-rotation?startDate=2026-11-11&endDate=2026-12-10',
      )
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(403);

    const ownerAToken = signToken(ownerAId, tenantA, UserRole.OWNER);
    const managerAToken = signToken(managerAId, tenantA, UserRole.MANAGER);

    const res = await request(server)
      .get(
        '/sales/reports/low-rotation?startDate=2026-11-11&endDate=2026-12-10',
      )
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(res.body.periodDays).toBe(30);
    expect(res.body.summary).toEqual({
      totalActiveProducts: 5,
      zeroSalesCount: 3,
      withSalesCount: 2,
      zeroSalesWithStockCount: 2,
      zeroSalesImmobilizedCapitalNio: 1800,
      trackedDirectStockCount: 2,
    });

    const zeroNames = (
      res.body.zeroSalesProducts as Array<{ productName: string }>
    ).map((p) => p.productName);
    expect(zeroNames).toEqual([
      'Café Molido 500g',
      'Termo Acero 500ml',
      'Smoothie Fresa',
    ]);
    expect(zeroNames).not.toContain('Producto Inactivo');
    expect(zeroNames).not.toContain('Secreto Tenant B');

    expect(res.body.zeroSalesProducts[0]).toMatchObject({
      categoryLabel: 'Café Empacado',
      currentStock: 10,
      unitCostNio: 120,
      immobilizedCapitalNio: 1200,
    });
    expect(res.body.zeroSalesProducts[0].lastSoldAt).not.toBeNull();
    expect(res.body.zeroSalesProducts[1].lastSoldAt).toBeNull();
    expect(res.body.zeroSalesProducts[1].daysSinceLastSale).toBeNull();
    expect(res.body.zeroSalesProducts[2].currentStock).toBeNull();
    expect(res.body.zeroSalesProducts[2].immobilizedCapitalNio).toBeNull();

    const lowNames = (
      res.body.lowRotationProducts as Array<{ productName: string }>
    ).map((p) => p.productName);
    expect(lowNames).toEqual(['Croissant Almendras', 'Americano Grande']);

    // MANAGER also has access
    await request(server)
      .get(
        '/sales/reports/low-rotation?startDate=2026-11-11&endDate=2026-12-10',
      )
      .set('Authorization', `Bearer ${managerAToken}`)
      .expect(200);

    // Tenant B sees only its own data
    const ownerBToken = signToken(ownerBId, tenantB, UserRole.OWNER);
    const resB = await request(server)
      .get(
        '/sales/reports/low-rotation?startDate=2026-11-11&endDate=2026-12-10',
      )
      .set('Authorization', `Bearer ${ownerBToken}`)
      .expect(200);

    expect(resB.body.summary.totalActiveProducts).toBe(1);
    expect(resB.body.zeroSalesProducts[0].productName).toBe('Secreto Tenant B');
  });

  it('exports valid CSV and XLSX files and rejects invalid format or inverted date range', async () => {
    const server = app.getHttpServer();
    const ownerAToken = signToken(ownerAId, tenantA, UserRole.OWNER);

    const csvRes = await request(server)
      .get(
        '/sales/reports/export/low-rotation?startDate=2026-11-11&endDate=2026-12-10&format=csv&segment=zero_sales',
      )
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Café Molido 500g');
    expect(csvRes.text).toContain('Nunca vendido');
    expect(csvRes.text).not.toContain('Americano Grande');

    const xlsxRes = await request(server)
      .get(
        '/sales/reports/export/low-rotation?startDate=2026-11-11&endDate=2026-12-10&format=xlsx&segment=all',
      )
      .set('Authorization', `Bearer ${ownerAToken}`)
      .buffer(true)
      .parse(binaryParser)
      .expect(200);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);
    const sheet = wb.getWorksheet('Baja Rotacion');
    expect(sheet).toBeDefined();
    expect(sheet.rowCount).toBe(6); // 1 header + 5 active products
    expect(sheet.getRow(1).getCell(2).value).toBe('Producto');
    expect(sheet.getRow(2).getCell(2).value).toBe('Café Molido 500g');

    await request(server)
      .get('/sales/reports/export/low-rotation?format=pdf')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(400);

    await request(server)
      .get(
        '/sales/reports/low-rotation?startDate=2026-12-10&endDate=2026-11-01',
      )
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(400);
  });
});
