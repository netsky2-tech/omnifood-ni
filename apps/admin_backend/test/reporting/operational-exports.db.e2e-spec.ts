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
import { EntitlementsService } from '../../src/modules/entitlements/entitlements.service';
import { CapabilitiesGuard } from '../../src/modules/entitlements/guards/capabilities.guard';
import { InventoryReportsController } from '../../src/modules/inventory/controllers/inventory-reports.controller';
import { InventoryMovementController } from '../../src/modules/inventory/inventory-movement.controller';
import { InventoryReportsService } from '../../src/modules/inventory/services/inventory-reports.service';
import { CountSessionPrintableService } from '../../src/modules/inventory/services/count-session-printable.service';
import { InventoryValuationService } from '../../src/modules/inventory/inventory-valuation.service';
import { TheoreticalCostService } from '../../src/modules/inventory/services/theoretical-cost.service';
import {
  FX_RATE_RESOLVER,
  InventoryPurchaseService,
} from '../../src/modules/inventory/inventory-purchase.service';
import { CostCalculatorService } from '../../src/modules/inventory/cost-calculator.service';
import { UomConversionCalculator } from '../../src/modules/inventory/uom-conversion-calculator';
import { FxRateResolverService } from '../../src/modules/inventory/fx-rate-resolver.service';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { ShrinkageService } from '../../src/modules/inventory/shrinkage.service';
import { CountSessionService } from '../../src/modules/inventory/count-session.service';
import { ProductionService } from '../../src/modules/inventory/production.service';
import { InventoryAdjustmentService } from '../../src/modules/inventory/services/inventory-adjustment.service';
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
import { AuditSummaryController } from '../../src/modules/audit/audit-summary.controller';
import { AuditSummaryService } from '../../src/modules/audit/audit-summary.service';
import { AuditEventsService } from '../../src/modules/audit/audit-events.service';
import { AuditLogsService } from '../../src/modules/audit/audit-logs.service';
import { SupervisionReviewService } from '../../src/modules/audit/supervision-review.service';
import { ChangeLogService } from '../../src/modules/audit/change-log.service';
import { ChangeLog } from '../../src/modules/audit/entities/change-log.entity';
import { AuditIntegrityAlert } from '../../src/modules/identity/entities/audit-integrity-alert.entity';
import { ForensicAlert } from '../../src/modules/inventory/entities/forensic-alert.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { Insumo } from '../../src/modules/inventory/entities/insumo.entity';
import { UomConversion } from '../../src/modules/inventory/entities/uom-conversion.entity';
import { InventoryMovement } from '../../src/modules/inventory/entities/inventory-movement.entity';
import { Supplier } from '../../src/modules/inventory/entities/supplier.entity';
import { PurchaseDocument } from '../../src/modules/inventory/entities/purchase-document.entity';
import { Product } from '../../src/modules/inventory/entities/product.entity';
import { Recipe } from '../../src/modules/inventory/entities/recipe.entity';
import { RecipeVersion } from '../../src/modules/inventory/entities/recipe-version.entity';
import { RecipeDetail } from '../../src/modules/inventory/entities/recipe-detail.entity';
import { Batch } from '../../src/modules/inventory/entities/batch.entity';
import { BcnFxRate } from '../../src/modules/inventory/entities/bcn-fx-rate.entity';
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

describe('Operational CSV/XLSX Exports (Real HTTP + PostgreSQL RLS E2E, #1017)', () => {
  jest.setTimeout(180000);

  let app: INestApplication<App>;
  let admin: DataSource;
  let runtime: DataSource;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let jwtService: JwtService;

  let tenantA: string;
  let tenantB: string;
  let tenantEsencial: string;
  let ownerAId: string;
  let ownerEsencialId: string;
  let cashierAId: string;

  const seedTenantAndOwner = async (
    label: string,
    planCode: string,
  ): Promise<{ tenantId: string; ownerId: string }> => {
    const tenantId = randomUUID();
    const ownerId = randomUUID();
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
    await admin.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, name, role, is_active, security_version)
       VALUES ($1, $2, $3, 'hash', $4, 'OWNER', true, 1)`,
      [
        ownerId,
        tenantId,
        `owner-${tenantId.slice(0, 6)}@test.local`,
        `${label} Owner`,
      ],
    );
    return { tenantId, ownerId };
  };

  const seedDomainData = async (
    tenantId: string,
    ownerId: string,
    prefix: string,
  ) => {
    const insumoId = randomUUID();
    await admin.query(
      `INSERT INTO insumos (id, tenant_id, name, "purchaseUom", "consumptionUom", stock, costo_promedio_nio, is_active)
       VALUES ($1, $2, $3, 'kg', 'kg', 12.5, 100, true)`,
      [insumoId, tenantId, `${prefix} Café Grano`],
    );

    const supplierId = randomUUID();
    await admin.query(
      `INSERT INTO suppliers (id, tenant_id, name, is_active)
       VALUES ($1, $2, $3, true)`,
      [supplierId, tenantId, `${prefix} Proveedor`],
    );

    await admin.query(
      `INSERT INTO inventory_purchase_documents
         (id, tenant_id, insumo_id, supplier_id, invoice_number, document_type, invoice_date, entry_date, entry_timestamp, quantity, unit_cost, currency, bcn_rate, unit_cost_nio, projected_cpp_nio)
       VALUES ($1, $2, $3, $4, $5, 'PURCHASE', '2026-12-05', '2026-12-05', '2026-12-05T15:00:00Z', 10, 100, 'NIO', 1, 100, 100)`,
      [randomUUID(), tenantId, insumoId, supplierId, `${prefix}-FAC-001`],
    );

    await admin.query(
      `INSERT INTO inventory_kardex
         (tenant_id, insumo_id, movement_type, quantity, stock_before, stock_after, unit_cost_nio, total_cost_nio, source_document_type, source_document_id, occurred_at)
       VALUES ($1, $2, 'PURCHASE', 12.5, 0, 12.5, 100, 1250, 'PURCHASE', $3, '2026-12-05T15:00:00Z')`,
      [tenantId, insumoId, `${prefix}-FAC-001`],
    );

    const productId = randomUUID();
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, "sellPrice", product_type, is_active)
       VALUES ($1, $2, $3, 'unit', 180, 'COMPOUND', true)`,
      [productId, tenantId, `${prefix} Latte Especial`],
    );

    const recipeVersionId = randomUUID();
    await admin.query(
      `INSERT INTO recipe_versions (id, tenant_id, product_id, version_number, yield_quantity, publication_state, is_active)
       VALUES ($1, $2, $3, 1, 1, 'PUBLISHED', true)`,
      [recipeVersionId, tenantId, productId],
    );

    await admin.query(
      `INSERT INTO recipe_details (id, tenant_id, recipe_version_id, insumo_id, ingredient_type, quantity)
       VALUES ($1, $2, $3, $4, 'INSUMO', 0.25)`,
      [randomUUID(), tenantId, recipeVersionId, insumoId],
    );

    await admin.query(
      `INSERT INTO invoices
         (id, tenant_id, invoice_number, user_id, subtotal, total_tax, total, is_canceled, created_at)
       VALUES ($1, $2, $3, $4, 360, 0, 360, false, '2026-12-05T18:00:00Z')`,
      [randomUUID(), tenantId, `${prefix}-001-001`, ownerId],
    );

    await admin.query(
      `INSERT INTO change_log (tenant_id, target_type, target_id, action, user_id, created_at)
       VALUES ($1, 'product', $2, 'CREATE', $3, '2026-12-05T16:00:00Z')`,
      [tenantId, productId, ownerId],
    );

    await admin.query(
      `INSERT INTO audit_logs
         (tenant_id, user_id, action, target_type, target_id, device_id, sequence_no, entry_hash, timestamp)
       VALUES ($1, $2, 'SALE_VOIDED', 'invoice', $3, $4, 1, $5, '2026-12-05T17:00:00Z')`,
      [
        tenantId,
        ownerId,
        `${prefix}-INV-VOID`,
        `${prefix}-POS-1`,
        `${prefix}-hash-1`,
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
        AuditIntegrityAlert,
        ForensicAlert,
        ChangeLog,
        Insumo,
        UomConversion,
        InventoryMovement,
        Supplier,
        PurchaseDocument,
        Product,
        Recipe,
        RecipeVersion,
        RecipeDetail,
        Batch,
        BcnFxRate,
        Invoice,
        InvoiceItem,
        InvoiceItemModifier,
        Payment,
        CashShiftSession,
      ],
      ...poolCleanupExtra,
    });
    await runtime.initialize();

    const a = await seedTenantAndOwner('Tenant A Pro', 'PRO');
    const b = await seedTenantAndOwner('Tenant B Pro', 'PRO');
    const c = await seedTenantAndOwner('Tenant C Esencial', 'ESENCIAL');
    tenantA = a.tenantId;
    ownerAId = a.ownerId;
    tenantB = b.tenantId;
    tenantEsencial = c.tenantId;
    ownerEsencialId = c.ownerId;

    cashierAId = randomUUID();
    await admin.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, name, role, is_active, security_version)
       VALUES ($1, $2, 'cashier-a@test.local', 'hash', 'Cashier A', 'CASHIER', true, 1)`,
      [cashierAId, tenantA],
    );

    await seedDomainData(tenantA, ownerAId, 'TENANT_A');
    await seedDomainData(tenantB, b.ownerId, 'TENANT_B');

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
      controllers: [
        InventoryReportsController,
        InventoryMovementController,
        ReportsController,
        AuditSummaryController,
      ],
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
          provide: getRepositoryToken(ChangeLog),
          useValue: runtime.getRepository(ChangeLog),
        },
        {
          provide: getRepositoryToken(AuditLog),
          useValue: runtime.getRepository(AuditLog),
        },
        {
          provide: getRepositoryToken(AuditIntegrityAlert),
          useValue: runtime.getRepository(AuditIntegrityAlert),
        },
        {
          provide: getRepositoryToken(ForensicAlert),
          useValue: runtime.getRepository(ForensicAlert),
        },
        {
          provide: getRepositoryToken(RecipeVersion),
          useValue: runtime.getRepository(RecipeVersion),
        },
        {
          provide: getRepositoryToken(RecipeDetail),
          useValue: runtime.getRepository(RecipeDetail),
        },
        {
          provide: getRepositoryToken(BcnFxRate),
          useValue: runtime.getRepository(BcnFxRate),
        },
        UomConversionCalculator,
        InventoryReportsService,
        InventoryValuationService,
        TheoreticalCostService,
        RecipeService,
        CostCalculatorService,
        InventoryPurchaseService,
        FxRateResolverService,
        { provide: FX_RATE_RESOLVER, useExisting: FxRateResolverService },
        { provide: CountSessionPrintableService, useValue: {} },
        { provide: ShrinkageService, useValue: {} },
        { provide: CountSessionService, useValue: {} },
        { provide: ProductionService, useValue: {} },
        { provide: InventoryAdjustmentService, useValue: {} },
        SalesReportsService,
        { provide: FiscalReportsService, useValue: {} },
        { provide: SalesExportService, useValue: {} },
        { provide: VetExonerationReportService, useValue: {} },
        ChangeLogService,
        AuditEventsService,
        AuditLogsService,
        { provide: AuditSummaryService, useValue: {} },
        { provide: SupervisionReviewService, useValue: {} },
        EntitlementsService,
        CapabilitiesGuard,
        AuthGuard,
        AuthoritativeCurrentUserGuard,
        CurrentUserAuthorizationService,
        RolesGuard,
        TenantInterceptor,
        Reflector,
        createIdentityJwtTestConfigProvider(),
        createIdentityJwtConfigProvider(),
        { provide: DEVICE_SYNC_JWT_CONFIG, useValue: IDENTITY_JWT_TEST_CONFIG },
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

  const parseXlsxFirstSheetText = async (buf: Buffer): Promise<string> => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const sheet = wb.worksheets[0];
    if (!sheet) return '';
    const lines: string[] = [];
    sheet.eachRow((row) => {
      lines.push(
        (row.values as Array<string | number | null | undefined>)
          .slice(1)
          .map((v) => (v == null ? '' : String(v)))
          .join('|'),
      );
    });
    return lines.join('\n');
  };

  it('exports all 5 operational reports (7 routes) in CSV and XLSX with real PostgreSQL RLS isolation', async () => {
    const tokenA = signIdentityJwtAccessToken(jwtService, {
      sub: ownerAId,
      tenant_id: tenantA,
      role: UserRole.OWNER,
      email: 'owner-a@test.local',
    });

    const cases: Array<{
      path: string;
      filenameBase: string;
      expectedTenantAText: string;
      forbiddenTenantBText: string;
    }> = [
      {
        path: '/inventory/reports/valuation/export',
        filenameBase: 'valoracion-inventario',
        expectedTenantAText: 'TENANT_A Café Grano',
        forbiddenTenantBText: 'TENANT_B Café Grano',
      },
      {
        path: '/inventory/reports/kardex/export?from=2026-12-01&to=2026-12-10&type=PURCHASE',
        filenameBase: 'kardex-movimientos',
        expectedTenantAText: 'TENANT_A-FAC-001',
        forbiddenTenantBText: 'TENANT_B-FAC-001',
      },
      {
        path: '/inventory/purchases/export?startDate=2026-12-01&endDate=2026-12-10',
        filenameBase: 'historial-compras',
        expectedTenantAText: 'TENANT_A Proveedor',
        forbiddenTenantBText: 'TENANT_B Proveedor',
      },
      {
        path: '/inventory/reports/dish-margins/export?from=2026-12-01&to=2026-12-10',
        filenameBase: 'margen-por-plato',
        expectedTenantAText: 'TENANT_A Latte Especial',
        forbiddenTenantBText: 'TENANT_B Latte Especial',
      },
      {
        path: '/sales/reports/export/cashier-performance?startDate=2026-12-01&endDate=2026-12-10',
        filenameBase: 'desempeno-cajeros',
        expectedTenantAText: 'Tenant A Pro Owner',
        forbiddenTenantBText: 'Tenant B Pro Owner',
      },
      {
        path: '/operations/audit/events/export?startDate=2026-12-01&endDate=2026-12-10&severity=INFO',
        filenameBase: 'auditoria-eventos',
        expectedTenantAText: 'CREATE',
        forbiddenTenantBText: 'TENANT_B',
      },
      {
        path: '/operations/audit/ledger/export?startDate=2026-12-01&endDate=2026-12-10&action=SALE_VOIDED',
        filenameBase: 'auditoria-pos-ledger',
        expectedTenantAText: 'TENANT_A-POS-1',
        forbiddenTenantBText: 'TENANT_B-POS-1',
      },
    ];

    for (const c of cases) {
      const sep = c.path.includes('?') ? '&' : '?';

      const csvRes = await request(app.getHttpServer())
        .get(`${c.path}${sep}format=csv`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200);

      expect(csvRes.headers['content-type']).toContain('text/csv');
      expect(csvRes.headers['content-disposition']).toContain(
        `${c.filenameBase}.csv`,
      );
      expect(csvRes.text.startsWith('\uFEFF')).toBe(true);
      expect(csvRes.text).toContain(c.expectedTenantAText);
      expect(csvRes.text).not.toContain(c.forbiddenTenantBText);

      const xlsxRes = await request(app.getHttpServer())
        .get(`${c.path}${sep}format=xlsx`)
        .set('Authorization', `Bearer ${tokenA}`)
        .buffer(true)
        .parse(binaryParser)
        .expect(200);

      expect(xlsxRes.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(xlsxRes.headers['content-disposition']).toContain(
        `${c.filenameBase}.xlsx`,
      );
      const sheetText = await parseXlsxFirstSheetText(xlsxRes.body as Buffer);
      expect(sheetText).toContain(c.expectedTenantAText);
      expect(sheetText).not.toContain(c.forbiddenTenantBText);
    }
  });

  it('enforces format validation (400), role guard (403 CASHIER), and entitlements (403 ESENCIAL)', async () => {
    const tokenA = signIdentityJwtAccessToken(jwtService, {
      sub: ownerAId,
      tenant_id: tenantA,
      role: UserRole.OWNER,
      email: 'owner-a@test.local',
    });
    const cashierToken = signIdentityJwtAccessToken(jwtService, {
      sub: cashierAId,
      tenant_id: tenantA,
      role: UserRole.CASHIER,
      email: 'cashier-a@test.local',
    });
    const esencialToken = signIdentityJwtAccessToken(jwtService, {
      sub: ownerEsencialId,
      tenant_id: tenantEsencial,
      role: UserRole.OWNER,
      email: 'owner-esencial@test.local',
    });

    await request(app.getHttpServer())
      .get('/inventory/reports/valuation/export?format=pdf')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/sales/reports/export/cashier-performance?format=csv')
      .set('Authorization', `Bearer ${cashierToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/inventory/purchases/export?format=csv')
      .set('Authorization', `Bearer ${esencialToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/inventory/reports/dish-margins/export?format=xlsx')
      .set('Authorization', `Bearer ${esencialToken}`)
      .expect(403);
  });
});
