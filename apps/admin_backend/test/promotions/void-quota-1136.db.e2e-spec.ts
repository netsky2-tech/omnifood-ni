import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { NextFunction, Request, Response } from 'express';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import {
  User,
  UserRole,
} from '../../src/modules/identity/entities/user.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { AuditLog } from '../../src/modules/identity/entities/audit-log.entity';
import { Invoice } from '../../src/modules/sales/entities/invoice.entity';
import { InvoiceItem } from '../../src/modules/sales/entities/invoice-item.entity';
import { InvoiceItemModifier } from '../../src/modules/sales/entities/invoice-item-modifier.entity';
import { Payment } from '../../src/modules/sales/entities/payment.entity';
import { InventoryMovement } from '../../src/modules/inventory/entities/inventory-movement.entity';
import { InventorySyncReceipt } from '../../src/modules/inventory/entities/inventory-sync-receipt.entity';
import { InventorySyncOutbox } from '../../src/modules/inventory/entities/inventory-sync-outbox.entity';
import { Insumo } from '../../src/modules/inventory/entities/insumo.entity';
import { UomConversion } from '../../src/modules/inventory/entities/uom-conversion.entity';
import { Product } from '../../src/modules/inventory/entities/product.entity';
import { ProductInventoryMappingVersion } from '../../src/modules/inventory/entities/product-inventory-mapping-version.entity';
import { Batch } from '../../src/modules/inventory/entities/batch.entity';
import { BatchOutflowTrace } from '../../src/modules/inventory/entities/batch-outflow-trace.entity';
import { Promotion } from '../../src/modules/promotions/entities/promotion.entity';
import { CatalogValue } from '../../src/modules/catalog/entities/catalog-value.entity';
import { Customer } from '../../src/modules/customers/entities/customer.entity';
import { PlanCapability } from '../../src/modules/entitlements/entities/plan-capability.entity';
import { TenantSubscription } from '../../src/modules/entitlements/entities/tenant-subscription.entity';
import { TenantEntitlementOverride } from '../../src/modules/entitlements/entities/tenant-entitlement-override.entity';
import { TenantEntitlementChangeHistory } from '../../src/modules/entitlements/entities/tenant-entitlement-change-history.entity';
import { PromotionsController } from '../../src/modules/promotions/controllers/promotions.controller';
import { PromotionsService } from '../../src/modules/promotions/services/promotions.service';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { CapabilitiesGuard } from '../../src/modules/entitlements/guards/capabilities.guard';
import { EntitlementsService } from '../../src/modules/entitlements/entitlements.service';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import { JWT_TOKEN_TYPES } from '../../src/modules/identity/security/jwt-token.types';
import { createIdentityJwtConfigProvider } from '../support/identity-jwt-test.fixture';
import { SyncBatchController } from '../../src/modules/sales/controllers/sync-batch.controller';
import { InvoicesService } from '../../src/modules/sales/services/invoices.service';
import { SyncCreditNoteAuthGuard } from '../../src/modules/sales/guards/sync-credit-note-auth.guard';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { BomExplosionService } from '../../src/modules/inventory/bom-explosion.service';
import type { SyncBatchRecordDto } from '../../src/modules/sales/dto/sync-batch.dto';
import type {
  PromotionUsageBucketDto,
  PromotionUsageRedemptionDto,
} from '../../src/modules/promotions/dto/promotion-usage.dto';

/**
 * Issue #1136 follow-ups (S17/D10, T10) — "el cupo se consume por canjes de
 * facturas vigentes" — over the REAL backend: real HTTP (SyncBatchController
 * + PromotionsController + production ValidationPipe + real Auth/Roles/
 * Capabilities guards + EntitlementsService), real migration-built PostgreSQL
 * schema (1811800000000 + 1811900000000), real NOSUPERUSER NOBYPASSRLS runtime
 * role, and the REAL apply path (InvoicesService.syncBatch →
 * applyExpectedRecord → recordPromotionRedemptions / the void rewind, same
 * SERIALIZABLE transaction).
 *
 * The ledger `promotion_redemptions` stays append-only: NOTHING here deletes
 * or updates a ledger row. What changes is who the quota listens to:
 *
 * (a) period 'month', max_uses 1: sale 1 consumes (row + used_count 1), sale
 *     2 is blocked by the cap (ACCEPTED, no row, no increment — S12/D5);
 *     voiding sale 1 with a REAL `SALE_CANCEL` sync record keeps the ledger
 *     row, re-derives `used_count` to 0 (the canceled invoice no longer
 *     counts), and the SAME blocked sale now enters: a re-sync of sale 2
 *     records its redemption and `used_count` goes back to 1 — derived from
 *     the ledger with the canceled invoice EXCLUDED (and a third sale is
 *     still blocked: only ONE active invoice has consumed the window);
 * (b) accumulated (period NULL, #947 intact as the gate), max_uses 2, seeded
 *     used_count 1 ("usada 1 vez"): one sale takes it to 2; voiding that
 *     invoice decrements `used_count` by exactly the invoice's ledger count
 *     (GREATEST(...,0)) WITHOUT touching the ledger row;
 * (d) repeated cancellation is idempotent: a REPLAYED SALE_CANCEL is a
 *     DUPLICATE (no second decrement), and a re-applied cancel (new
 *     idempotency key) on an ALREADY-canceled invoice adjusts nothing;
 * (c) `GET /promotions/:id/usage` after the void: `consumption.
 *     current_window_redemptions`/`remaining` and `buckets` exclude the
 *     canceled invoice, while `redemptions` keeps listing it (audit) with
 *     the new `invoice_is_canceled: true` and `total_redemptions` does not
 *     drop;
 * (e) `sourceSequence` is validated as an INTEGER (`@IsInt`, S18 — the
 *     receipt and the ledger store it in `bigint`): a fractional value is a
 *     400 that persists NOTHING.
 *
 * Harness shapes copied from test/promotions/window-1136.db.e2e-spec.ts
 * (promotions HTTP + real guards) and
 * test/promotions/redemptions-1136.db.e2e-spec.ts (sync HTTP + ledger
 * assertions); the SALE_CANCEL record shape follows
 * test/sales/admin-invoice-void.db.e2e-spec.ts. Sales and voids are dated
 * NOW (same Managua day) so the DGI same-day void assert passes.
 */

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const poolCleanupExtra = { extra: { allowExitOnIdle: true } };

const jwtSecret = 'test-only-jwt-secret-with-at-least-thirty-two-bytes';

const ENTITIES = [
  Tenant,
  User,
  SecurityProfile,
  Invoice,
  InvoiceItem,
  InvoiceItemModifier,
  Payment,
  Insumo,
  UomConversion,
  Product,
  ProductInventoryMappingVersion,
  Batch,
  BatchOutflowTrace,
  InventoryMovement,
  InventorySyncReceipt,
  InventorySyncOutbox,
  AuditLog,
  Promotion,
  CatalogValue,
  Customer,
  PlanCapability,
  TenantSubscription,
  TenantEntitlementOverride,
  TenantEntitlementChangeHistory,
];

// Handles captured across tests (the suites hand state over deliberately,
// like max-uses-947.db.e2e-spec.ts does).
let accumVoidedInvoiceId = '';
let accumCancelRecord: SyncBatchRecordDto | null = null;

describe('promotion void quota (issue #1136 S17/S18, real PostgreSQL + real HTTP + real sync)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let jwtService: JwtService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;
  let invoicesService: InvoicesService;

  const tenantAId = randomUUID();
  const userId = randomUUID();
  const productAId = randomUUID();

  const monthPromoId = randomUUID();
  const accumPromoId = randomUUID();

  // "usada 1 vez": the #947-style seeding — the counter carries a consumed
  // use WITHOUT a ledger row (the accumulated gate reads the counter, never
  // the table), so the void decrement below is provably the invoice's own
  // ledger row count and not a reset to 0.
  const ACCUM_SEED = 1;

  function createToken(
    tenant: string,
    role: UserRole = UserRole.OWNER,
  ): string {
    return jwtService.sign(
      {
        sub: userId,
        email: 'owner-voidquota1136@test.local',
        tenant_id: tenant,
        role,
        is_active: true,
        token_type: JWT_TOKEN_TYPES.ACCESS,
        security_version: 1,
      },
      {
        secret: jwtSecret,
        issuer: 'omnifood-admin',
        audience: 'omnifood-pos',
        expiresIn: '1h',
      },
    );
  }

  async function readPromotionRow(promotionId: string): Promise<{
    used_count: number;
    max_uses: number | null;
    max_uses_period: string | null;
  }> {
    const rows = await admin.query(
      `SELECT used_count, max_uses, max_uses_period
         FROM promotions WHERE id = $1 AND tenant_id = $2`,
      [promotionId, tenantAId],
    );
    expect(rows).toHaveLength(1);
    const row = rows[0];
    return {
      used_count: Number(row.used_count),
      max_uses: row.max_uses === null ? null : Number(row.max_uses),
      max_uses_period: row.max_uses_period,
    };
  }

  async function countLedgerRows(promotionId: string): Promise<number> {
    const rows = await admin.query(
      `SELECT count(*)::int AS n FROM promotion_redemptions
        WHERE promotion_id = $1 AND tenant_id = $2`,
      [promotionId, tenantAId],
    );
    return Number(rows[0].n);
  }

  async function countInvoiceLedgerRows(invoiceId: string): Promise<number> {
    const rows = await admin.query(
      `SELECT count(*)::int AS n FROM promotion_redemptions WHERE invoice_id = $1`,
      [invoiceId],
    );
    return Number(rows[0].n);
  }

  async function readInvoiceIsCanceled(invoiceId: string): Promise<boolean> {
    const rows = await admin.query(
      `SELECT is_canceled FROM invoices WHERE id = $1 AND tenant_id = $2`,
      [invoiceId, tenantAId],
    );
    expect(rows).toHaveLength(1);
    return rows[0].is_canceled === true;
  }

  const saleSequenceByDevice = new Map<string, number>();

  function nextSequence(deviceId: string): number {
    const sourceSequence = (saleSequenceByDevice.get(deviceId) ?? 0) + 1;
    saleSequenceByDevice.set(deviceId, sourceSequence);
    return sourceSequence;
  }

  const SALE_ITEMS = () => [
    {
      id: randomUUID(),
      productId: productAId,
      productName: 'Hamburguesa Doble',
      quantity: 1,
      unitPrice: 40.0,
      originalTaxRate: 15.0,
      appliedTaxRate: 15.0,
      taxAmount: 6.0,
      discount: 0.0,
      total: 46.0,
    },
  ];

  const SALE_PAYMENTS = () => [
    {
      id: randomUUID(),
      method: 'cash',
      amount: 46.0,
      currency: 'NIO',
      exchangeRate: 1.0,
    },
  ];

  function buildSaleRecord(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    idempotencyKey?: string;
    createdAt?: string;
    appliedPromotionCodes?: string[];
  }): SyncBatchRecordDto {
    return {
      idempotencyKey:
        options.idempotencyKey ??
        `sale:${options.deviceId}:${options.invoiceId}`,
      sourceDeviceId: options.deviceId,
      sourceSequence: nextSequence(options.deviceId),
      flowType: 'inventory',
      documentType: 'SALE',
      aggregateId: options.invoiceId,
      aggregateType: 'invoice',
      eventId: randomUUID(),
      invoice: {
        id: options.invoiceId,
        number: options.number,
        // NOW: the DGI same-day void assert (DT 09-2007 3.4.b) must pass when
        // this sale is voided below, and the sale must fall inside the
        // current 'month' window.
        createdAt: options.createdAt ?? new Date().toISOString(),
        userId,
        subtotal: 40.0,
        totalTax: 6.0,
        total: 46.0,
        isCanceled: false,
        paymentStatus: 'paid',
        type: 'regular',
        payments: SALE_PAYMENTS(),
        items: SALE_ITEMS(),
        ...(options.appliedPromotionCodes
          ? { appliedPromotionCodes: options.appliedPromotionCodes }
          : {}),
      },
    } as unknown as SyncBatchRecordDto;
  }

  function buildSaleCancelRecord(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    idempotencyKey?: string;
    sourceSequence?: number;
    createdAt: string;
  }): SyncBatchRecordDto {
    return {
      idempotencyKey:
        options.idempotencyKey ??
        `cancel:${options.deviceId}:${options.invoiceId}`,
      sourceDeviceId: options.deviceId,
      sourceSequence: options.sourceSequence ?? nextSequence(options.deviceId),
      flowType: 'inventory',
      documentType: 'SALE_CANCEL',
      aggregateId: options.invoiceId,
      aggregateType: 'invoice',
      eventId: randomUUID(),
      invoice: {
        id: options.invoiceId,
        number: options.number,
        createdAt: options.createdAt,
        userId,
        subtotal: 40.0,
        totalTax: 6.0,
        total: 46.0,
        isCanceled: true,
        voidReason: 'CLIENTE_DESISTE',
        paymentStatus: 'paid',
        type: 'regular',
        payments: SALE_PAYMENTS(),
        items: SALE_ITEMS(),
      },
    } as unknown as SyncBatchRecordDto;
  }

  async function postBatch(record: SyncBatchRecordDto): Promise<
    request.Response & {
      body: { status?: string; results?: Array<Record<string, unknown>> };
    }
  > {
    return await request(app.getHttpServer())
      .post('/v1/sync/batch')
      .set('Authorization', `Bearer ${createToken(tenantAId)}`)
      .send({ records: [record] });
  }

  async function getUsage(
    promotionId: string,
    query = '',
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await request(app.getHttpServer())
      .get(`/promotions/${promotionId}/usage${query}`)
      .set('Authorization', `Bearer ${createToken(tenantAId)}`);
    return { status: res.status, body: res.body as Record<string, unknown> };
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

    await admin.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [
        tenantAId,
        'Void Quota Tenant A',
        normalizeTenantSlug(`voidquota-a-${fixture.schema}`),
      ],
    );
    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, password_hash)
       VALUES ($1, $2, 'Owner A', 'owner-voidquota1136@test.local', 'OWNER', 'hash')`,
      [userId, tenantAId],
    );
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type)
       VALUES ($1, $2, 'Hamburguesa Doble', 'und', 'SIMPLE')`,
      [productAId, tenantAId],
    );
    // PRO plan subscription: the real EntitlementsService resolves
    // `promotions` for the CapabilitiesGuard against the migration-seeded
    // plan_capability rows.
    await admin.query(
      `INSERT INTO tenant_subscription
         (tenant_id, plan_code, status, starts_at, ends_at, add_ons, support_tier)
       VALUES ($1, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard')`,
      [tenantAId],
    );

    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, used_count,
          max_uses, max_uses_period, is_active, priority)
       VALUES
         ($1, $2, 'Cupo Mes 1136', 'percentageDiscount', 'CUPO-MES-1136',
          'bearer', 0, 1, 'month', true, 0),
         ($3, $2, 'Cupo Acumulado 1136', 'percentageDiscount', 'CUPO-ACUM-1136',
          'bearer', $4, 2, NULL, true, 0)`,
      [monthPromoId, tenantAId, accumPromoId, ACCUM_SEED],
    );

    // REAL sync side: the production InvoicesService over a runtime-role
    // pool (same shape as redemptions-1136.db.e2e-spec.ts; the recipe/BOM
    // collaborators are stubs only because these sales carry no recipe
    // bindings and no insumo mapping — the ordinary no-impact path).
    const runtime = new DataSource({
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
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({ secret: jwtSecret }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          ...postgresConnection,
          // Production shape: the runtime role owns nothing and cannot
          // bypass RLS, so every promotions HTTP read is RLS-evaluated.
          username: fixture.runtimeRoleName,
          password: fixture.runtimeRolePassword,
          entities: ENTITIES,
          synchronize: false,
          extra: {
            allowExitOnIdle: true,
            options: `-c search_path=${fixture.schema},public`,
          },
        }),
        TypeOrmModule.forFeature([
          Promotion,
          PlanCapability,
          TenantSubscription,
          TenantEntitlementOverride,
          TenantEntitlementChangeHistory,
        ]),
      ],
      controllers: [PromotionsController, SyncBatchController],
      providers: [
        PromotionsService,
        AuthGuard,
        RolesGuard,
        CapabilitiesGuard,
        EntitlementsService,
        Reflector,
        JwtService,
        SyncCreditNoteAuthGuard,
        TenantInterceptor,
        createIdentityJwtConfigProvider(),
        { provide: InvoicesService, useValue: invoicesService },
      ],
    })
      .overrideGuard(SyncTransportGuard)
      .useValue({ canActivate: () => true })
      .compile();

    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = jwtSecret;
    process.env.JWT_ISSUER = 'omnifood-admin';
    process.env.JWT_AUDIENCE = 'omnifood-pos';
    process.env.JWT_ACCESS_TTL_SECONDS = '3600';
    process.env.JWT_REFRESH_TTL_SECONDS = '604800';
    process.env.JWT_CLOCK_TOLERANCE_SECONDS = '5';
    process.env.JWT_ALGORITHM = 'HS256';

    app = moduleRef.createNestApplication();
    // Production ValidationPipe shape (src/main.ts): whitelist +
    // forbidNonWhitelisted + transform.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    // The sync transport guard is overridden (device JWTs are not under
    // test here — redemptions-1136.db.e2e-spec.ts covers that transport),
    // so the sync route takes its tenant from a scoped principal, exactly
    // like that suite's middleware — but SCOPED to /v1/sync so the
    // promotions routes keep resolving their tenant from the real
    // AuthGuard JWT.
    app.use((req: Request, _res: Response, next: NextFunction): void => {
      if (req.path.startsWith('/v1/sync')) {
        (req as Request & { user?: unknown }).user = {
          tenant_id: tenantAId,
          sub: 'void-quota-device',
          email: 'device-voidquota@test.local',
          role: 'owner',
        };
      }
      next();
    });
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  describe('(a) period month, max_uses 1: the void frees the cap and keeps the ledger row', () => {
    it('consumes with sale 1, blocks sale 2, then the void re-derives used_count to 0 and the blocked sale enters', async () => {
      const sale1InvoiceId = randomUUID();
      const sale1 = await postBatch(
        buildSaleRecord({
          deviceId: 'POS-VOID-MES',
          invoiceId: sale1InvoiceId,
          number: '001-001-01-00005001',
          appliedPromotionCodes: ['CUPO-MES-1136'],
        }),
      );
      expect(sale1.status).toBe(201);
      expect(sale1.body.results?.[0]?.status).toBe('ACCEPTED');
      expect(await countLedgerRows(monthPromoId)).toBe(1);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(1);

      const sale2InvoiceId = randomUUID();
      const sale2 = await postBatch(
        buildSaleRecord({
          deviceId: 'POS-VOID-MES',
          invoiceId: sale2InvoiceId,
          number: '001-001-01-00005002',
          appliedPromotionCodes: ['CUPO-MES-1136'],
        }),
      );
      expect(sale2.status).toBe(201);
      expect(sale2.body.results?.[0]?.status).toBe('ACCEPTED');
      // At the cap: no row, no increment, sale still accepted (S12/D5).
      expect(await countLedgerRows(monthPromoId)).toBe(1);
      expect(await countInvoiceLedgerRows(sale2InvoiceId)).toBe(0);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(1);

      // Void sale 1 with a REAL SALE_CANCEL sync record. The ledger row of
      // sale 1 SURVIVES (append-only, D6) and used_count is re-derived to 0
      // (S17: the canceled invoice no longer consumes).
      const cancel = await postBatch(
        buildSaleCancelRecord({
          deviceId: 'POS-VOID-MES',
          invoiceId: sale1InvoiceId,
          number: '001-001-01-00005001',
          createdAt: new Date().toISOString(),
        }),
      );
      expect(cancel.status).toBe(201);
      expect(cancel.body.results?.[0]?.status).toBe('ACCEPTED');
      expect(await readInvoiceIsCanceled(sale1InvoiceId)).toBe(true);
      expect(await countInvoiceLedgerRows(sale1InvoiceId)).toBe(1);
      expect(await countLedgerRows(monthPromoId)).toBe(1);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(0);

      // The blocked sale now enters: re-sync sale 2 (same invoice, new
      // idempotency key/sequence) records its redemption with the canceled
      // invoice EXCLUDED from the window count — used_count 1 again.
      const sale2Resync = await postBatch(
        buildSaleRecord({
          deviceId: 'POS-VOID-MES',
          invoiceId: sale2InvoiceId,
          number: '001-001-01-00005002',
          idempotencyKey: `sale-resync:POS-VOID-MES:${sale2InvoiceId}`,
          appliedPromotionCodes: ['CUPO-MES-1136'],
        }),
      );
      expect(sale2Resync.status).toBe(201);
      expect(sale2Resync.body.results?.[0]?.status).toBe('ACCEPTED');
      expect(await countInvoiceLedgerRows(sale2InvoiceId)).toBe(1);
      expect(await countLedgerRows(monthPromoId)).toBe(2);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(1);

      // And the window count keeps excluding the canceled sale 1: a third
      // sale is blocked again (2 ledger rows, only 1 active in the window,
      // cap 1).
      const sale3InvoiceId = randomUUID();
      const sale3 = await postBatch(
        buildSaleRecord({
          deviceId: 'POS-VOID-MES',
          invoiceId: sale3InvoiceId,
          number: '001-001-01-00005003',
          appliedPromotionCodes: ['CUPO-MES-1136'],
        }),
      );
      expect(sale3.status).toBe(201);
      expect(sale3.body.results?.[0]?.status).toBe('ACCEPTED');
      expect(await countInvoiceLedgerRows(sale3InvoiceId)).toBe(0);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(1);
    });
  });

  describe('(b) accumulated cap (period NULL): the void decrements by the invoice ledger count', () => {
    it('takes the seeded counter from 1 to 2 with a sale, and the void decrements to 1 without touching the ledger', async () => {
      const saleInvoiceId = randomUUID();
      const sale = await postBatch(
        buildSaleRecord({
          deviceId: 'POS-VOID-ACUM',
          invoiceId: saleInvoiceId,
          number: '001-001-01-00005004',
          appliedPromotionCodes: ['CUPO-ACUM-1136'],
        }),
      );
      expect(sale.status).toBe(201);
      expect(sale.body.results?.[0]?.status).toBe('ACCEPTED');
      expect(await countLedgerRows(accumPromoId)).toBe(1);
      expect((await readPromotionRow(accumPromoId)).used_count).toBe(2);

      const cancelRecord = buildSaleCancelRecord({
        deviceId: 'POS-VOID-ACUM',
        invoiceId: saleInvoiceId,
        number: '001-001-01-00005004',
        createdAt: new Date().toISOString(),
      });
      // Captured for the (d) tests: the EXACT record (byte-identical, for
      // the receipt-level replay) and the invoice it voided.
      accumCancelRecord = cancelRecord;
      accumVoidedInvoiceId = saleInvoiceId;

      const cancel = await postBatch(cancelRecord);
      expect(cancel.status).toBe(201);
      expect(cancel.body.results?.[0]?.status).toBe('ACCEPTED');
      expect(await readInvoiceIsCanceled(saleInvoiceId)).toBe(true);

      // GREATEST(2 - 1, 0) = 1: exactly the invoice's own ledger count is
      // rewound — the seeded consumption of "the other use" is untouched.
      expect((await readPromotionRow(accumPromoId)).used_count).toBe(1);
      // The ledger row survives (append-only, D6): the book never shrinks.
      expect(await countLedgerRows(accumPromoId)).toBe(1);
      expect(await countInvoiceLedgerRows(saleInvoiceId)).toBe(1);
    });

    it('(d) a REPLAYED SALE_CANCEL is a DUPLICATE and does not decrement twice', async () => {
      // State handed over from the previous test: used_count 1 after one
      // void. Replaying the SAME void record (same idempotency key and
      // sequence) is a receipt-level DUPLICATE: no second apply, no second
      // decrement.
      const before = (await readPromotionRow(accumPromoId)).used_count;
      expect(before).toBe(1);

      const replay = await postBatch(accumCancelRecord);
      expect(replay.status).toBe(201);
      expect(replay.body.results?.[0]?.status).toBe('DUPLICATE');
      expect((await readPromotionRow(accumPromoId)).used_count).toBe(1);
      expect(await countLedgerRows(accumPromoId)).toBe(1);
    });

    it('(d) a re-applied cancel (new idempotency key) on an ALREADY-canceled invoice adjusts nothing', async () => {
      const before = (await readPromotionRow(accumPromoId)).used_count;
      const rowsBefore = await countLedgerRows(accumPromoId);
      expect(before).toBe(1);

      const reapply = await postBatch(
        buildSaleCancelRecord({
          deviceId: 'POS-VOID-ACUM',
          invoiceId: accumVoidedInvoiceId,
          number: '001-001-01-00005004',
          idempotencyKey: `cancel-reapply:POS-VOID-ACUM:${accumVoidedInvoiceId}`,
          createdAt: new Date().toISOString(),
        }),
      );
      expect(reapply.status).toBe(201);
      expect(reapply.body.results?.[0]?.status).toBe('ACCEPTED');

      // The transition vigente→anulada happened in the FIRST apply; a
      // second apply on an already-canceled invoice is a no-op (idempotent,
      // D10): no double decrement, no ledger change.
      expect((await readPromotionRow(accumPromoId)).used_count).toBe(before);
      expect(await countLedgerRows(accumPromoId)).toBe(rowsBefore);
    });
  });

  describe('(c) the usage report after the void: consumption excludes the canceled, the list keeps it', () => {
    it('month promotion: current_window_redemptions/remaining/buckets exclude the canceled row; redemptions keeps it with invoice_is_canceled; total_redemptions does not drop', async () => {
      // State from (a): 2 ledger rows — sale 1 (canceled) and sale 2
      // (re-synced, active) — used_count 1, max_uses 1.
      expect(await countLedgerRows(monthPromoId)).toBe(2);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(1);

      const { status, body } = await getUsage(monthPromoId);
      expect(status).toBe(200);

      const consumption = body['consumption'] as Record<string, unknown>;
      // The canceled sale 1 is NOT consumption: the current window counts
      // only the re-synced sale 2.
      expect(consumption['current_window_redemptions']).toBe(1);
      expect(consumption['max_uses']).toBe(1);
      expect(consumption['remaining']).toBe(0);
      expect(consumption['used_count']).toBe(1);

      const buckets = body['buckets'] as PromotionUsageBucketDto[];
      // Consumption by period, active invoices only: ONE redemption this
      // month (the canceled one is excluded from every bucket).
      const currentMonthKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Managua',
        year: 'numeric',
        month: '2-digit',
      }).format(new Date());
      expect(buckets).toEqual([{ period_start: currentMonthKey, count: 1 }]);

      const redemptions = body['redemptions'] as PromotionUsageRedemptionDto[];
      expect(redemptions).toHaveLength(2);
      // The audit list keeps ALL the book rows, newest first: the re-synced
      // sale 2 redeemed after sale 1, so it comes first.
      expect(redemptions.map((r) => r.invoice_id)).toHaveLength(2);
      const canceledRow = redemptions.find(
        (r) => r.invoice_is_canceled === true,
      );
      const activeRow = redemptions.find(
        (r) => r.invoice_is_canceled === false,
      );
      expect(canceledRow?.invoice_number).toBe('001-001-01-00005001');
      expect(canceledRow?.invoice_id).toBe(redemptions[1].invoice_id);
      expect(activeRow?.invoice_number).toBe('001-001-01-00005002');
      expect(activeRow?.invoice_id).toBe(redemptions[0].invoice_id);

      // The all-time truth of the book never shrinks with a void.
      expect(body['total_redemptions']).toBe(2);
    });

    it('accumulated promotion: window null, the canceled row stays listed with invoice_is_canceled true and the buckets empty', async () => {
      // State from (b): 1 ledger row — the voided sale — used_count 1.
      expect(await countLedgerRows(accumPromoId)).toBe(1);
      expect((await readPromotionRow(accumPromoId)).used_count).toBe(1);

      const { status, body } = await getUsage(accumPromoId);
      expect(status).toBe(200);
      expect(body['window']).toBeNull();

      const consumption = body['consumption'] as Record<string, unknown>;
      expect(consumption['current_window_redemptions']).toBeNull();
      expect(consumption['max_uses']).toBe(2);
      expect(consumption['remaining']).toBe(1);
      expect(consumption['used_count']).toBe(1);

      // Only active invoices are consumption: the only ledger row belongs
      // to the voided invoice, so the consumption series is empty while the
      // audit book keeps the row.
      expect(body['buckets'] as PromotionUsageBucketDto[]).toEqual([]);

      const redemptions = body['redemptions'] as PromotionUsageRedemptionDto[];
      expect(redemptions).toHaveLength(1);
      expect(redemptions[0].invoice_is_canceled).toBe(true);
      expect(redemptions[0].invoice_number).toBe('001-001-01-00005004');
      expect(body['total_redemptions']).toBe(1);
    });
  });

  describe('(e) sourceSequence is an integer (S18)', () => {
    it('a fractional sourceSequence is a 400 that persists nothing', async () => {
      const invoiceId = randomUUID();
      const fractional = {
        idempotencyKey: `frac:${invoiceId}`,
        sourceDeviceId: 'POS-VOID-FRAC',
        sourceSequence: 5.5,
        flowType: 'inventory',
        documentType: 'SALE',
        aggregateId: invoiceId,
        aggregateType: 'invoice',
        eventId: randomUUID(),
        invoice: {
          id: invoiceId,
          number: '001-001-01-00005005',
          createdAt: new Date().toISOString(),
          userId,
          subtotal: 40.0,
          totalTax: 6.0,
          total: 46.0,
          isCanceled: false,
          paymentStatus: 'paid',
          type: 'regular',
          payments: SALE_PAYMENTS(),
          items: SALE_ITEMS(),
          appliedPromotionCodes: ['CUPO-MES-1136'],
        },
      } as unknown as SyncBatchRecordDto;

      const res = await postBatch(fractional);
      expect(res.status).toBe(400);

      // Nothing persisted: no receipt, no invoice, no ledger row, no
      // counter move.
      expect(
        await admin.query(
          `SELECT 1 FROM inventory_sync_receipts WHERE idempotency_key = $1`,
          [`frac:${invoiceId}`],
        ),
      ).toHaveLength(0);
      expect(
        await admin.query(
          `SELECT 1 FROM invoices WHERE id = $1 AND tenant_id = $2`,
          [invoiceId, tenantAId],
        ),
      ).toHaveLength(0);
      expect(await countInvoiceLedgerRows(invoiceId)).toBe(0);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(1);
    });
  });
});
