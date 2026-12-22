import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { NextFunction, Request, Response } from 'express';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../../src/modules/identity/guards/authoritative-current-user.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import { CurrentUserAuthorizationService } from '../../src/modules/identity/services/current-user-authorization.service';
import {
  User,
  UserRole,
} from '../../src/modules/identity/entities/user.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { AuditLog } from '../../src/modules/identity/entities/audit-log.entity';
import { ReportsController } from '../../src/modules/sales/controllers/reports.controller';
import { SyncBatchController } from '../../src/modules/sales/controllers/sync-batch.controller';
import { SalesReportsService } from '../../src/modules/sales/services/sales-reports.service';
import { FiscalReportsService } from '../../src/modules/sales/services/fiscal-reports.service';
import { SalesExportService } from '../../src/modules/sales/services/sales-export.service';
import { VetExonerationReportService } from '../../src/modules/sales/services/vet-exoneration-report.service';
import { InvoicesService } from '../../src/modules/sales/services/invoices.service';
import { SyncCreditNoteAuthGuard } from '../../src/modules/sales/guards/sync-credit-note-auth.guard';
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
import { InventoryMovement } from '../../src/modules/inventory/entities/inventory-movement.entity';
import { InventorySyncReceipt } from '../../src/modules/inventory/entities/inventory-sync-receipt.entity';
import { InventorySyncOutbox } from '../../src/modules/inventory/entities/inventory-sync-outbox.entity';
import { Batch } from '../../src/modules/inventory/entities/batch.entity';
import { BatchOutflowTrace } from '../../src/modules/inventory/entities/batch-outflow-trace.entity';
import { Promotion } from '../../src/modules/promotions/entities/promotion.entity';
import { Customer } from '../../src/modules/customers/entities/customer.entity';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { BomExplosionService } from '../../src/modules/inventory/bom-explosion.service';
import type { SyncBatchRecordDto } from '../../src/modules/sales/dto/sync-batch.dto';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { DEVICE_SYNC_JWT_CONFIG } from '../../src/modules/identity/config/device-sync-jwt.config';
import {
  createIdentityJwtConfigProvider,
  createIdentityJwtTestConfigProvider,
  signIdentityJwtAccessToken,
} from '../support/identity-jwt-test.fixture';

/**
 * Issue #949 (S1/S4/S5/S6/S7, T1+T2) — REAL HTTP + real migration-built
 * PostgreSQL + REAL guards (AuthGuard/RolesGuard/ThrottlerGuard +
 * TenantInterceptor) for the convenio report and the per-line promotion
 * traceability:
 *
 * (a) a tenant-A invoice whose item carries `promotion_id` returns an
 *     aggregated row with `totalDiscountNio`/`usageCount`;
 * (b) tenant B cannot see tenant A rows (RLS + tenant predicate);
 * (c) a canceled invoice is excluded;
 * (d) an item with promotion_id NULL but a positive
 *     `discount_origin.promotion` falls into the per-customer legacy
 *     bucket (`promotionId: null`);
 * (e) a REAL sync payload item with `promotionId` persists it
 *     (`invoice_items.promotion_id`), and an OLD payload without the key
 *     still produces the same hash/replay behavior (replay → DUPLICATE,
 *     promotion_id NULL).
 *
 * Harness shapes copied from test/reporting/low-rotation.db.e2e-spec.ts
 * (reports HTTP side) and test/promotions/usage-trace-1132.db.e2e-spec.ts
 * (real sync side; the SyncTransportGuard override is the repo's documented
 * pattern — the device credential machinery is out of scope, the REAL
 * service + runtime role + RLS are under test).
 */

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

const ENTITIES = [
  Tenant,
  User,
  SecurityProfile,
  AuditLog,
  Insumo,
  UomConversion,
  Product,
  ProductInventoryMappingVersion,
  Batch,
  BatchOutflowTrace,
  InventoryMovement,
  InventorySyncReceipt,
  InventorySyncOutbox,
  Invoice,
  InvoiceItem,
  InvoiceItemModifier,
  Payment,
  CashShiftSession,
  Promotion,
  CatalogValue,
  Customer,
];

describe('Convenio report & per-line promotion traceability (Real HTTP + PostgreSQL RLS E2E, issue #949)', () => {
  jest.setTimeout(300000);

  let app: INestApplication<App>;
  let admin: DataSource;
  let runtime: DataSource;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let jwtService: JwtService;
  let invoicesService: InvoicesService;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const ownerAId = randomUUID();
  const ownerBId = randomUUID();
  const cashierAId = randomUUID();
  const productAId = randomUUID();
  const productBId = randomUUID();
  const convenioAId = randomUUID();
  const convenioBId = randomUUID();
  const customerAId = randomUUID();
  const customerBId = randomUUID();
  const customerBTenantBId = randomUUID();

  const saleSequenceByDevice = new Map<string, number>();

  function buildSaleRecord(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    userId: string;
    productId: string;
    productName: string;
    customerId?: string;
    customerName?: string;
    itemPromotionId?: string | null;
    promotionDiscount?: number;
  }): SyncBatchRecordDto {
    const sourceSequence =
      (saleSequenceByDevice.get(options.deviceId) ?? 0) + 1;
    saleSequenceByDevice.set(options.deviceId, sourceSequence);
    return {
      idempotencyKey: `sale:${options.deviceId}:${options.invoiceId}`,
      sourceDeviceId: options.deviceId,
      sourceSequence,
      flowType: 'inventory',
      documentType: 'SALE',
      aggregateId: options.invoiceId,
      aggregateType: 'invoice',
      eventId: randomUUID(),
      invoice: {
        id: options.invoiceId,
        number: options.number,
        createdAt: '2026-12-05T15:00:00Z',
        userId: options.userId,
        subtotal: 100,
        totalTax: 15,
        total: 115,
        isCanceled: false,
        paymentStatus: 'paid',
        type: 'regular',
        ...(options.customerId ? { customerId: options.customerId } : {}),
        ...(options.customerName ? { customerName: options.customerName } : {}),
        payments: [
          {
            id: randomUUID(),
            method: 'cash',
            amount: 115,
            currency: 'NIO',
            exchangeRate: 1.0,
          },
        ],
        items: [
          {
            id: randomUUID(),
            productId: options.productId,
            productName: options.productName,
            quantity: 1,
            unitPrice: 100,
            originalTaxRate: 15,
            appliedTaxRate: 15,
            taxAmount: 15,
            discount: options.promotionDiscount ?? 0,
            total: 115,
            ...(options.promotionDiscount
              ? { discountOrigin: { promotion: options.promotionDiscount } }
              : {}),
            // The key is omitted entirely when null (D6 hash rule) — this
            // spread is the exact shape an old terminal sends.
            ...(options.itemPromotionId
              ? { promotionId: options.itemPromotionId }
              : {}),
          },
        ],
      },
    } as unknown as SyncBatchRecordDto;
  }

  async function postBatch(record: SyncBatchRecordDto): Promise<
    request.Response & {
      body: { status?: string; results?: Array<Record<string, unknown>> };
    }
  > {
    return request(app.getHttpServer())
      .post('/v1/sync/batch')
      .send({ records: [record] });
  }

  async function readItemPromotionIds(
    invoiceId: string,
    tenantId: string,
  ): Promise<Array<string | null>> {
    const rows = await admin.query(
      `SELECT promotion_id FROM invoice_items
        WHERE invoice_id = $1 AND tenant_id = $2
        ORDER BY id`,
      [invoiceId, tenantId],
    );
    return rows.map((row) => row.promotion_id);
  }

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();

    admin = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema: fixture.schema,
      synchronize: false,
      logging: false,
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
      entities: ENTITIES,
      synchronize: false,
      logging: false,
      ...poolCleanupExtra,
      extra: {
        ...poolCleanupExtra.extra,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await runtime.initialize();

    await admin.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6)`,
      [
        tenantAId,
        'Convenio Tenant A',
        normalizeTenantSlug(`convenio-a-${fixture.schema}`),
        tenantBId,
        'Convenio Tenant B',
        normalizeTenantSlug(`convenio-b-${fixture.schema}`),
      ],
    );
    await admin.query(
      `INSERT INTO users (id, tenant_id, email, password_hash, name, role, is_active, security_version)
       VALUES ($1, $2, 'owner-convenio-a@test.local', 'hash', 'Owner A', 'OWNER', true, 1),
              ($3, $4, 'owner-convenio-b@test.local', 'hash', 'Owner B', 'OWNER', true, 1),
              ($5, $2, 'cashier-convenio-a@test.local', 'hash', 'Cashier A', 'CASHIER', true, 1)`,
      [ownerAId, tenantAId, ownerBId, tenantBId, cashierAId],
    );
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type)
       VALUES ($1, $2, 'Combo Almuerzo', 'und', 'SIMPLE'),
              ($3, $4, 'Producto Tenant B', 'und', 'SIMPLE')`,
      [productAId, tenantAId, productBId, tenantBId],
    );
    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, used_count, is_active, priority)
       VALUES ($1, $2, 'Convenio Alimentos S.A.', 'percentageDiscount', 'CONV-ALIM', 'customer', 0, true, 0),
              ($3, $4, 'Convenio Exportadora Sur', 'percentageDiscount', 'CONV-EXPORT', 'customer', 0, true, 0)`,
      [convenioAId, tenantAId, convenioBId, tenantBId],
    );
    await admin.query(
      `INSERT INTO customers (id, tenant_id, name)
       VALUES ($1, $2, 'Banco Atlántico'), ($3, $2, 'Mega Textil'), ($4, $5, 'Exportadora Sur')`,
      [customerAId, tenantAId, customerBId, customerBTenantBId, tenantBId],
    );

    // REAL apply path: the production InvoicesService over the runtime
    // (NOSUPERUSER NOBYPASSRLS) pool; recipe/BOM collaborators are stubs
    // (these sales carry no recipe bindings and no insumo mappings — the
    // ordinary no-impact path, same as usage-trace-1132).
    const recipeServiceMock = {
      findActiveVersion: jest.fn().mockResolvedValue(null),
      getSnapshot: jest.fn(),
    } as unknown as RecipeService;
    const bomExplosionServiceMock = {
      explode: jest.fn(),
    } as unknown as BomExplosionService;
    invoicesService = new InvoicesService(
      runtime,
      runtime.getRepository(Invoice),
      runtime.getRepository(InvoiceItem),
      runtime.getRepository(Payment),
      runtime.getRepository(User),
      runtime.getRepository(InventoryMovement),
      runtime.getRepository(InventorySyncReceipt),
      runtime.getRepository(InventorySyncOutbox),
      recipeServiceMock,
      bomExplosionServiceMock,
    );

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
      controllers: [ReportsController, SyncBatchController],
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
        { provide: InvoicesService, useValue: invoicesService },
        SalesReportsService,
        { provide: FiscalReportsService, useValue: {} },
        { provide: SalesExportService, useValue: {} },
        { provide: VetExonerationReportService, useValue: {} },
        CurrentUserAuthorizationService,
        AuthGuard,
        AuthoritativeCurrentUserGuard,
        RolesGuard,
        SyncCreditNoteAuthGuard,
        TenantInterceptor,
        Reflector,
        createIdentityJwtTestConfigProvider(),
        createIdentityJwtConfigProvider(),
        {
          provide: DEVICE_SYNC_JWT_CONFIG,
          useValue: {
            secret: 'test-secret',
            issuer: 'omnifood-admin',
            audience: 'omnifood-pos',
            accessTtlSeconds: 3600,
            clockToleranceSeconds: 5,
          },
        },
        JwtService,
      ],
    })
      .overrideGuard(SyncTransportGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    // The sync transport guard is overridden (repo-documented pattern): the
    // sync route takes its tenant from a scoped principal, SCOPED to
    // /v1/sync so the reports routes keep resolving their tenant from the
    // real AuthGuard JWT.
    app.use((req: Request, _res: Response, next: NextFunction): void => {
      if (req.path.startsWith('/v1/sync')) {
        (req as Request & { user?: unknown }).user = {
          tenant_id: tenantAId,
          sub: 'convenio-device',
          email: 'device-convenio@test.local',
          role: 'owner',
        };
      }
      next();
    });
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

  it('auth: 401 without JWT, 403 for CASHIER, 200 for OWNER (route exists, real guards)', async () => {
    const server = app.getHttpServer();

    await request(server)
      .get('/sales/reports/convenios?startDate=2026-12-01&endDate=2026-12-31')
      .expect(401);

    await request(server)
      .get('/sales/reports/convenios?startDate=2026-12-01&endDate=2026-12-31')
      .set(
        'Authorization',
        `Bearer ${signToken(cashierAId, tenantAId, UserRole.CASHIER)}`,
      )
      .expect(403);

    await request(server)
      .get('/sales/reports/convenios?startDate=2026-12-01&endDate=2026-12-31')
      .set(
        'Authorization',
        `Bearer ${signToken(ownerAId, tenantAId, UserRole.OWNER)}`,
      )
      .expect(200);
  });

  it('(a)-(e): aggregates by promotion/customer, excludes canceled and cross-tenant rows, and persists the per-line promotionId through the REAL sync path', async () => {
    const server = app.getHttpServer();

    // (a) + (e): REAL sync payload with a per-line promotionId.
    const invA1 = randomUUID();
    const invA2 = randomUUID();
    const first = await postBatch(
      buildSaleRecord({
        deviceId: 'POS-CONV-A1',
        invoiceId: invA1,
        number: '001-001-01-00009401',
        userId: ownerAId,
        productId: productAId,
        productName: 'Combo Almuerzo',
        customerId: customerAId,
        customerName: 'Banco Atlántico',
        itemPromotionId: convenioAId,
        promotionDiscount: 20,
      }),
    );
    expect(first.status).toBe(201);
    expect(first.body.results?.[0]?.status).toBe('ACCEPTED');

    const second = await postBatch(
      buildSaleRecord({
        deviceId: 'POS-CONV-A2',
        invoiceId: invA2,
        number: '001-001-01-00009402',
        userId: ownerAId,
        productId: productAId,
        productName: 'Combo Almuerzo',
        customerId: customerAId,
        customerName: 'Banco Atlántico',
        itemPromotionId: convenioAId,
        promotionDiscount: 15,
      }),
    );
    expect(second.status).toBe(201);
    expect(second.body.results?.[0]?.status).toBe('ACCEPTED');

    // (e): the promotionId PERSISTED through the real apply path.
    expect(await readItemPromotionIds(invA1, tenantAId)).toEqual([convenioAId]);
    expect(await readItemPromotionIds(invA2, tenantAId)).toEqual([convenioAId]);

    // (d): legacy payload WITHOUT the promotionId key, positive promotion
    // portion → per-customer legacy bucket; the column stays NULL.
    const invLegacy = randomUUID();
    const legacy = await postBatch(
      buildSaleRecord({
        deviceId: 'POS-CONV-LEGACY',
        invoiceId: invLegacy,
        number: '001-001-01-00009403',
        userId: ownerAId,
        productId: productAId,
        productName: 'Combo Almuerzo',
        customerId: customerBId,
        customerName: 'Mega Textil',
        promotionDiscount: 12,
      }),
    );
    expect(legacy.status).toBe(201);
    expect(legacy.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readItemPromotionIds(invLegacy, tenantAId)).toEqual([null]);

    // (e): an OLD payload without the key replays with the SAME hash
    // behavior — the pristine bytes answer DUPLICATE, never
    // IDEMPOTENCY_MISMATCH.
    const invLegacyReplay = randomUUID();
    const legacyReplayRecord = buildSaleRecord({
      deviceId: 'POS-CONV-LEGACY-RP',
      invoiceId: invLegacyReplay,
      number: '001-001-01-00009404',
      userId: ownerAId,
      productId: productAId,
      productName: 'Combo Almuerzo',
      customerId: customerAId,
      customerName: 'Banco Atlántico',
      promotionDiscount: 5,
    });
    const legacyFirst = await postBatch(legacyReplayRecord);
    expect(legacyFirst.status).toBe(201);
    expect(legacyFirst.body.results?.[0]?.status).toBe('ACCEPTED');
    const legacyReplay = await postBatch(
      JSON.parse(JSON.stringify(legacyReplayRecord)) as SyncBatchRecordDto,
    );
    expect(legacyReplay.status).toBe(201);
    expect(legacyReplay.body.results?.[0]?.status).toBe('DUPLICATE');

    // Tenant B row, through the REAL service directly (the HTTP principal
    // is scoped to tenant A): gives tenant B its own aggregated row so (b)
    // is a real isolation assertion, not an empty-report accident.
    const invB = randomUUID();
    const tenantBRecord = buildSaleRecord({
      deviceId: 'POS-CONV-B1',
      invoiceId: invB,
      number: '001-001-02-00009401',
      userId: ownerBId,
      productId: productBId,
      productName: 'Producto Tenant B',
      customerId: customerBTenantBId,
      customerName: 'Exportadora Sur',
      itemPromotionId: convenioBId,
      promotionDiscount: 40,
    });
    const tenantBResult = await invoicesService.syncBatch(tenantBId, [
      tenantBRecord,
    ]);
    expect(tenantBResult.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readItemPromotionIds(invB, tenantBId)).toEqual([convenioBId]);

    // (c): a canceled invoice with a promotion-attributed line is excluded.
    const canceledInvoiceId = randomUUID();
    await admin.query(
      `INSERT INTO invoices (id, tenant_id, invoice_number, user_id, type, subtotal, total_tax, total, is_canceled, created_at, customer_id, customer_name)
       VALUES ($1, $2, $3, $4, 'invoice', 100, 15, 115, true, '2026-12-06T15:00:00Z', $5, 'Banco Atlántico')`,
      [
        canceledInvoiceId,
        tenantAId,
        `FAC-${canceledInvoiceId.slice(0, 8)}`,
        ownerAId,
        customerAId,
      ],
    );
    await admin.query(
      `INSERT INTO invoice_items (id, invoice_id, tenant_id, product_id, product_name, quantity, unit_price, original_tax_rate, applied_tax_rate, tax_amount, total, discount, discount_origin, promotion_id)
       VALUES ($1, $2, $3, $4, 'Combo Almuerzo', 1, 100, 15, 15, 15, 115, 99, $5::jsonb, $6)`,
      [
        randomUUID(),
        canceledInvoiceId,
        tenantAId,
        productAId,
        JSON.stringify({ promotion: 99 }),
        convenioAId,
      ],
    );

    // (a): tenant A sees exactly its three non-canceled buckets, ordered by
    // accumulated amount DESC; tenant B's row and the canceled amount are
    // both absent (b + c).
    const ownerAToken = signToken(ownerAId, tenantAId, UserRole.OWNER);
    const res = await request(server)
      .get('/sales/reports/convenios?startDate=2026-12-01&endDate=2026-12-31')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(res.body.startDate).toBe('2026-12-01');
    expect(res.body.endDate).toBe('2026-12-31');
    expect(res.body.generatedAt).toEqual(expect.any(String));

    const rows = res.body.rows as Array<{
      promotionId: string | null;
      promotionCode: string | null;
      promotionName: string | null;
      customerId: string | null;
      customerName: string | null;
      totalDiscountNio: number;
      usageCount: number;
      itemCount: number;
    }>;

    expect(
      rows.map((r) => [r.promotionId, r.customerId, r.totalDiscountNio]),
    ).toEqual([
      [convenioAId, customerAId, 35],
      [null, customerBId, 12],
      [null, customerAId, 5],
    ]);

    const top = rows[0];
    expect(top.promotionCode).toBe('CONV-ALIM');
    expect(top.promotionName).toBe('Convenio Alimentos S.A.');
    expect(top.customerName).toBe('Banco Atlántico');
    // invA1 + invA2 both used the convenio; two attributed lines.
    expect(top.usageCount).toBe(2);
    expect(top.itemCount).toBe(2);

    // Legacy buckets carry no fabricated promotion identity.
    for (const legacyRow of rows.filter((r) => r.promotionId === null)) {
      expect(legacyRow.promotionCode).toBeNull();
      expect(legacyRow.promotionName).toBeNull();
    }

    // (b): tenant B sees ONLY its own row — none of tenant A's buckets.
    const ownerBToken = signToken(ownerBId, tenantBId, UserRole.OWNER);
    const resB = await request(server)
      .get('/sales/reports/convenios?startDate=2026-12-01&endDate=2026-12-31')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .expect(200);

    const rowsB = resB.body.rows as Array<{
      promotionId: string | null;
      customerId: string | null;
      totalDiscountNio: number;
      usageCount: number;
      itemCount: number;
    }>;
    expect(rowsB).toHaveLength(1);
    expect(rowsB[0]).toMatchObject({
      promotionId: convenioBId,
      customerId: customerBTenantBId,
      totalDiscountNio: 40,
      usageCount: 1,
      itemCount: 1,
    });
    expect(rowsB[0].promotionId).not.toBe(convenioAId);
  });
});
