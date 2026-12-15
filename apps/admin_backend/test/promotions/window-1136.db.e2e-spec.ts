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
import { JWT_TOKEN_TYPES } from '../../src/modules/identity/security/jwt-token.types';
import { createIdentityJwtConfigProvider } from '../support/identity-jwt-test.fixture';
import { InvoicesService } from '../../src/modules/sales/services/invoices.service';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { BomExplosionService } from '../../src/modules/inventory/bom-explosion.service';
import type { SyncBatchRecordDto } from '../../src/modules/sales/dto/sync-batch.dto';

/**
 * Issue #1136 (S8, T3) — the period usage cap (`max_uses_period` +
 * `max_uses_window_started_at`) and its auditable renewal, over the REAL
 * backend against a REAL migration-built PostgreSQL schema (including
 * 1811900000000-AddMaxUsesPeriodToPromotions): real HTTP
 * (PromotionsController + production ValidationPipe + real Auth/Roles/
 * Capabilities guards and EntitlementsService), real NOSUPERUSER NOBYPASSRLS
 * runtime role, and the REAL sale-apply sync path
 * (InvoicesService.syncBatch → recordPromotionRedemptions, same
 * SERIALIZABLE transaction).
 *
 * Proven here (tests run in order and hand state over deliberately, like
 * max-uses-947.db.e2e-spec.ts does):
 * (a) period 'day' with max_uses 1: the first redemption counts (ledger row
 *     + used_count 1), the second the SAME day inserts no row and does not
 *     increment while the sale still lands ACCEPTED (offline-first, S12/D5);
 * (b) with `max_uses_window_started_at` in the past (> 1 day / > 1 month)
 *     the redemption counts again and `used_count` RESYNCS to the
 *     table-derived count (S7) from a stale seeded value;
 * (c) period 'month' with max_uses 2: two redemptions count, the third
 *     does not (no row, no increment, sale ACCEPTED);
 * (d) an invalid `max_uses_period` over HTTP is rejected with 400 and
 *     leaves stored data unchanged; a valid period and an explicit null
 *     round-trip through create/update and the GET response;
 * (f) tenant isolation of the endpoint and of the windowed gate;
 * (g) `max_uses_period` NULL keeps the EXACT #947 accumulated behaviour:
 *     a seeded `used_count` at the cap blocks WITHOUT any ledger row (the
 *     accumulated gate never reads promotion_redemptions);
 * (e) the renewal endpoint (runs LAST, after (c) left the month promotion
 *     at its cap and (g) left the accumulated one below its cap): it leaves
 *     used_count 0 + a NEW `max_uses_window_started_at`, persists the audit
 *     row (PROMOTION_CAP_WINDOW_RENEWED), and the next redemption counts
 *     again.
 *
 * Harness shapes copied from test/promotions/max-uses-947.db.e2e-spec.ts
 * (HTTP + sync sides) and test/promotions/redemptions-1136.db.e2e-spec.ts
 * (ledger assertions).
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

describe('promotion usage window (issue #1136 S8, real PostgreSQL + real HTTP + real sync)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let jwtService: JwtService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;
  let invoicesService: InvoicesService;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const userId = randomUUID();
  const productAId = randomUUID();

  const dayPromoId = randomUUID();
  const pastDayPromoId = randomUUID();
  const pastMonthPromoId = randomUUID();
  const monthPromoId = randomUUID();
  const accumPromoId = randomUUID();
  const otherTenantPromoId = randomUUID();

  // Stale non-zero seeds: a period implementation that keeps incrementing
  // `used_count + 1` instead of deriving the count from the ledger must fail
  // the resync assertions, and an accumulated implementation that switched
  // to the table-derived count must fail the (g) assertion.
  const PAST_DAY_STALE = 99;
  const PAST_MONTH_STALE = 50;
  const ACCUM_SEED = 5;

  function createToken(
    tenant: string,
    role: UserRole = UserRole.OWNER,
  ): string {
    return jwtService.sign(
      {
        sub: userId,
        email: 'owner-window1136@test.local',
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

  async function readPromotionRow(
    promotionId: string,
    tenantId: string = tenantAId,
  ): Promise<{
    used_count: number;
    max_uses: number | null;
    max_uses_period: string | null;
    max_uses_window_started_at: Date | null;
  }> {
    const rows = await admin.query(
      `SELECT used_count, max_uses, max_uses_period,
              max_uses_window_started_at
         FROM promotions WHERE id = $1 AND tenant_id = $2`,
      [promotionId, tenantId],
    );
    expect(rows).toHaveLength(1);
    const row = rows[0];
    return {
      used_count: Number(row.used_count),
      max_uses: row.max_uses === null ? null : Number(row.max_uses),
      max_uses_period: row.max_uses_period,
      max_uses_window_started_at: row.max_uses_window_started_at,
    };
  }

  async function countRedemptions(promotionId: string): Promise<number> {
    const rows = await admin.query(
      `SELECT count(*)::int AS n FROM promotion_redemptions
        WHERE promotion_id = $1 AND tenant_id = $2`,
      [promotionId, tenantAId],
    );
    return Number(rows[0].n);
  }

  const saleSequenceByDevice = new Map<string, number>();

  function buildSaleRecord(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    appliedPromotionCodes?: string[];
    appliedPromotionIds?: string[];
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
        createdAt: '2026-11-03T15:00:00Z',
        userId,
        subtotal: 40.0,
        totalTax: 6.0,
        total: 46.0,
        isCanceled: false,
        paymentStatus: 'paid',
        type: 'regular',
        payments: [
          {
            id: randomUUID(),
            method: 'cash',
            amount: 46.0,
            currency: 'NIO',
            exchangeRate: 1.0,
          },
        ],
        items: [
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
        ],
        ...(options.appliedPromotionCodes
          ? { appliedPromotionCodes: options.appliedPromotionCodes }
          : {}),
        ...(options.appliedPromotionIds
          ? { appliedPromotionIds: options.appliedPromotionIds }
          : {}),
      },
    } as unknown as SyncBatchRecordDto;
  }

  async function syncSale(
    record: SyncBatchRecordDto,
    tenantId: string = tenantAId,
  ): Promise<{ status?: string }> {
    const result = await invoicesService.syncBatch(tenantId, [record]);
    return { status: result.results?.[0]?.status };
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
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3),
              ($4, $5, $6)`,
      [
        tenantAId,
        'Window Tenant A',
        normalizeTenantSlug(`window-a-${fixture.schema}`),
        tenantBId,
        'Window Tenant B',
        normalizeTenantSlug(`window-b-${fixture.schema}`),
      ],
    );
    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, password_hash)
       VALUES ($1, $2, 'Owner A', 'owner-window1136@test.local', 'OWNER', 'hash')`,
      [userId, tenantAId],
    );
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type)
       VALUES ($1, $2, 'Hamburguesa Doble', 'und', 'SIMPLE')`,
      [productAId, tenantAId],
    );
    // PRO plan subscription: the CapabilitiesGuard's real EntitlementsService
    // resolves `promotions` for tenant A against the migration-seeded
    // plan_capability rows (real RLS read).
    await admin.query(
      `INSERT INTO tenant_subscription
         (tenant_id, plan_code, status, starts_at, ends_at, add_ons, support_tier)
       VALUES ($1, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard'),
              ($2, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard')`,
      [tenantAId, tenantBId],
    );

    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, used_count,
          max_uses, max_uses_period, max_uses_window_started_at,
          is_active, priority)
       VALUES
         ($1, $2, 'Ventana Dia', 'percentageDiscount', 'VENTANA-DIA',
          'bearer', 0, 1, 'day', NULL, true, 0),
         ($3, $2, 'Ventana Dia pasada', 'percentageDiscount', 'VENTANA-DIA-PASADA',
          'bearer', $4, 1, 'day', now() - interval '3 days', true, 0),
         ($5, $2, 'Ventana Mes pasada', 'percentageDiscount', 'VENTANA-MES-PASADA',
          'bearer', $6, 1, 'month', now() - interval '2 months', true, 0),
         ($7, $2, 'Ventana Mes', 'percentageDiscount', 'VENTANA-MES',
          'bearer', 0, 2, 'month', NULL, true, 0),
         ($8, $2, 'Acumulada 947', 'percentageDiscount', 'ACUMULADA-947',
          'bearer', $9, 5, NULL, NULL, true, 0)`,
      [
        dayPromoId,
        tenantAId,
        pastDayPromoId,
        PAST_DAY_STALE,
        pastMonthPromoId,
        PAST_MONTH_STALE,
        monthPromoId,
        accumPromoId,
        ACCUM_SEED,
      ],
    );
    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, used_count,
          max_uses, max_uses_period, is_active, priority)
       VALUES ($1, $2, 'Convenio Otro Tenant', 'percentageDiscount',
          'OTRO-CONVENIO-1136', 'customer', 3, 3, 'day', true, 0)`,
      [otherTenantPromoId, tenantBId],
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({ secret: jwtSecret }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          ...postgresConnection,
          // Production shape: the runtime role owns nothing and cannot
          // bypass RLS, so every service write/read is RLS-evaluated.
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
      controllers: [PromotionsController],
      providers: [
        PromotionsService,
        AuthGuard,
        RolesGuard,
        CapabilitiesGuard,
        EntitlementsService,
        Reflector,
        JwtService,
        createIdentityJwtConfigProvider(),
        TenantInterceptor,
      ],
    }).compile();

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
    await app.init();
    jwtService = app.get(JwtService);

    // REAL sync side: the production InvoicesService over the SAME runtime
    // DataSource, exactly as in max-uses-947.db.e2e-spec.ts (the recipe/BOM
    // collaborators are stubs only because these sales carry no recipe
    // bindings and no insumo mapping — the ordinary no-impact path).
    const ds = app.get(DataSource);
    const recipeServiceMock = {
      findActiveVersion: jest.fn().mockResolvedValue(null),
      getSnapshot: jest.fn(),
    } as unknown as RecipeService;
    const bomExplosionServiceMock = {
      explode: jest.fn(),
    } as unknown as BomExplosionService;
    invoicesService = new InvoicesService(
      ds,
      ds.getRepository(Invoice),
      ds.getRepository(InvoiceItem),
      ds.getRepository(Payment),
      ds.getRepository(User),
      ds.getRepository(InventoryMovement),
      ds.getRepository(InventorySyncReceipt),
      ds.getRepository(InventorySyncOutbox),
      recipeServiceMock,
      bomExplosionServiceMock,
    );
  });

  afterAll(async () => {
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  describe('(a) period day with max_uses 1', () => {
    it('counts the first redemption of the day and refuses the second the same day without failing the sale', async () => {
      // First sale: the windowed gate sees 0 redemptions in today's window.
      const firstInvoiceId = randomUUID();
      const first = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-DAY',
          invoiceId: firstInvoiceId,
          number: '001-001-01-00003001',
          appliedPromotionCodes: ['VENTANA-DIA'],
        }),
      );
      expect(first.status).toBe('ACCEPTED');
      expect(await countRedemptions(dayPromoId)).toBe(1);
      expect((await readPromotionRow(dayPromoId)).used_count).toBe(1);

      // Second sale the SAME day: no row, no increment, sale ACCEPTED
      // (offline-first, S12/D5: applied in the terminal, rejected by the cap
      // in the backend = an accepted sale that is simply not counted).
      const secondInvoiceId = randomUUID();
      const second = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-DAY',
          invoiceId: secondInvoiceId,
          number: '001-001-01-00003002',
          appliedPromotionCodes: ['VENTANA-DIA'],
        }),
      );
      expect(second.status).toBe('ACCEPTED');
      expect(await countRedemptions(dayPromoId)).toBe(1);
      expect(
        await admin.query(
          `SELECT 1 FROM promotion_redemptions WHERE invoice_id = $1`,
          [secondInvoiceId],
        ),
      ).toHaveLength(0);
      expect((await readPromotionRow(dayPromoId)).used_count).toBe(1);
    });
  });

  describe('(b) max_uses_window_started_at in the past', () => {
    it('counts again for a day window older than one day and resyncs used_count from the stale counter', async () => {
      const before = await readPromotionRow(pastDayPromoId);
      expect(before.used_count).toBe(PAST_DAY_STALE);

      const invoiceId = randomUUID();
      const result = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-DAY-PAST',
          invoiceId,
          number: '001-001-01-00003003',
          appliedPromotionCodes: ['VENTANA-DIA-PASADA'],
        }),
      );
      expect(result.status).toBe('ACCEPTED');
      expect(await countRedemptions(pastDayPromoId)).toBe(1);

      // S7: the counter is RE-DERIVED from the ledger inside the current
      // window (today's calendar window: the GREATEST with the 3-day-old
      // start yields today), so the stale 99 collapses to 1.
      const after = await readPromotionRow(pastDayPromoId);
      expect(after.used_count).toBe(1);
      // The window start itself is NOT moved by a redemption — only the
      // auditable renewal moves it.
      expect(after.max_uses_window_started_at).toEqual(
        before.max_uses_window_started_at,
      );
    });

    it('counts again for a month window older than one month and resyncs used_count from the stale counter', async () => {
      const before = await readPromotionRow(pastMonthPromoId);
      expect(before.used_count).toBe(PAST_MONTH_STALE);

      const invoiceId = randomUUID();
      const result = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-MONTH-PAST',
          invoiceId,
          number: '001-001-01-00003004',
          appliedPromotionCodes: ['VENTANA-MES-PASADA'],
        }),
      );
      expect(result.status).toBe('ACCEPTED');
      expect(await countRedemptions(pastMonthPromoId)).toBe(1);
      expect((await readPromotionRow(pastMonthPromoId)).used_count).toBe(1);
    });
  });

  describe('(c) period month with max_uses 2', () => {
    it('counts two redemptions in the month and refuses the third without failing the sale', async () => {
      const firstInvoiceId = randomUUID();
      const first = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-MONTH',
          invoiceId: firstInvoiceId,
          number: '001-001-01-00003005',
          appliedPromotionCodes: ['VENTANA-MES'],
        }),
      );
      expect(first.status).toBe('ACCEPTED');
      expect(await countRedemptions(monthPromoId)).toBe(1);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(1);

      const secondInvoiceId = randomUUID();
      const second = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-MONTH',
          invoiceId: secondInvoiceId,
          number: '001-001-01-00003006',
          appliedPromotionCodes: ['VENTANA-MES'],
        }),
      );
      expect(second.status).toBe('ACCEPTED');
      expect(await countRedemptions(monthPromoId)).toBe(2);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(2);

      const thirdInvoiceId = randomUUID();
      const third = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-MONTH',
          invoiceId: thirdInvoiceId,
          number: '001-001-01-00003007',
          appliedPromotionCodes: ['VENTANA-MES'],
        }),
      );
      expect(third.status).toBe('ACCEPTED');
      expect(await countRedemptions(monthPromoId)).toBe(2);
      expect(
        await admin.query(
          `SELECT 1 FROM promotion_redemptions WHERE invoice_id = $1`,
          [thirdInvoiceId],
        ),
      ).toHaveLength(0);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(2);
    });
  });

  describe('(d) invalid max_uses_period over real HTTP', () => {
    it('rejects "week" with 400 on create and on update and leaves stored data unchanged', async () => {
      const before = await readPromotionRow(dayPromoId);

      const createRes = await request(app.getHttpServer())
        .post('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantAId)}`)
        .send({
          name: 'Ventana invalida',
          type: 'percentageDiscount',
          code: 'VENTANA-INVALIDA',
          discount_value: 10,
          max_uses: 5,
          max_uses_period: 'week',
        });
      expect([400, 422]).toContain(createRes.status);
      expect(
        await admin.query(
          `SELECT 1 FROM promotions WHERE tenant_id = $1 AND code = 'VENTANA-INVALIDA'`,
          [tenantAId],
        ),
      ).toHaveLength(0);

      const updateRes = await request(app.getHttpServer())
        .patch(`/promotions/${dayPromoId}`)
        .set('Authorization', `Bearer ${createToken(tenantAId)}`)
        .send({ max_uses_period: 'week' });
      expect([400, 422]).toContain(updateRes.status);

      const after = await readPromotionRow(dayPromoId);
      expect(after).toEqual(before);
    });

    it('accepts a valid period and an explicit null (accumulated mode) and exposes the window fields on GET', async () => {
      const created = await request(app.getHttpServer())
        .post('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantAId)}`)
        .send({
          name: 'Ventana Mes HTTP',
          type: 'percentageDiscount',
          code: 'VENTANA-MES-HTTP',
          discount_value: 10,
          max_uses: 50,
          max_uses_period: 'month',
        });
      expect(created.status).toBe(201);
      expect(created.body.max_uses_period).toBe('month');

      // S8 exposes the window fields on the read side too.
      const listed = await request(app.getHttpServer())
        .get('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantAId)}`);
      expect(listed.status).toBe(200);
      const row = (listed.body as Array<Record<string, unknown>>).find(
        (p) => p.code === 'VENTANA-MES-HTTP',
      );
      expect(row?.max_uses_period).toBe('month');

      // An explicit null clears back to the accumulated #947 mode (D3).
      const cleared = await request(app.getHttpServer())
        .patch(`/promotions/${created.body.id as string}`)
        .set('Authorization', `Bearer ${createToken(tenantAId)}`)
        .send({ max_uses_period: null });
      expect(cleared.status).toBe(200);
      expect(
        (await readPromotionRow(created.body.id as string)).max_uses_period,
      ).toBeNull();
    });
  });

  describe('(f) tenant isolation of the endpoint and of the windowed gate', () => {
    it('a foreign tenant on the renewal endpoint is a 404 and never touches the other tenant row', async () => {
      const before = await readPromotionRow(dayPromoId);

      // Tenant B IS entitled (PRO seeded above), so the request passes the
      // capability guard and reaches the tenant-scoped lookup: a promotion
      // of another tenant is exactly as invisible as a nonexistent one.
      const res = await request(app.getHttpServer())
        .post(`/promotions/${dayPromoId}/renew-window`)
        .set('Authorization', `Bearer ${createToken(tenantBId)}`);
      expect(res.status).toBe(404);

      expect(await readPromotionRow(dayPromoId)).toEqual(before);
      expect(
        await admin.query(
          `SELECT 1 FROM audit_logs WHERE tenant_id = $1
             AND action = 'PROMOTION_CAP_WINDOW_RENEWED' AND target_id = $2`,
          [tenantBId, dayPromoId],
        ),
      ).toHaveLength(0);
    });

    it('the windowed gate never counts or moves a promotion id owned by another tenant', async () => {
      const before = await readPromotionRow(otherTenantPromoId, tenantBId);

      const invoiceId = randomUUID();
      const result = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-CROSS',
          invoiceId,
          number: '001-001-01-00003009',
          appliedPromotionIds: [otherTenantPromoId],
        }),
      );
      expect(result.status).toBe('ACCEPTED');
      expect(
        await admin.query(
          `SELECT 1 FROM promotion_redemptions WHERE invoice_id = $1`,
          [invoiceId],
        ),
      ).toHaveLength(0);
      expect(await readPromotionRow(otherTenantPromoId, tenantBId)).toEqual(
        before,
      );
    });
  });

  describe('(g) max_uses_period NULL keeps the exact #947 accumulated behaviour', () => {
    it('a seeded used_count at the cap blocks WITHOUT any ledger row and the sale still lands', async () => {
      const before = await readPromotionRow(accumPromoId);
      expect(before.used_count).toBe(ACCUM_SEED);
      expect(before.max_uses).toBe(ACCUM_SEED);
      expect(before.max_uses_period).toBeNull();
      expect(await countRedemptions(accumPromoId)).toBe(0);

      const invoiceId = randomUUID();
      const result = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-ACCUM',
          invoiceId,
          number: '001-001-01-00003010',
          appliedPromotionCodes: ['ACUMULADA-947'],
        }),
      );
      expect(result.status).toBe('ACCEPTED');
      // The accumulated gate reads used_count, NEVER promotion_redemptions:
      // zero ledger rows yet the cap still blocks (a table-derived count
      // would say 0 < 5 and count this sale).
      expect(await countRedemptions(accumPromoId)).toBe(0);
      expect((await readPromotionRow(accumPromoId)).used_count).toBe(
        ACCUM_SEED,
      );
    });

    it('below the accumulated cap it still counts through the #947 used_count + 1 path', async () => {
      // The same #947-style seeding the accumulated suites use: the counter
      // moves WITHOUT any pre-existing ledger rows in the window.
      await admin.query(
        `UPDATE promotions SET used_count = $3 WHERE id = $1 AND tenant_id = $2`,
        [accumPromoId, tenantAId, ACCUM_SEED - 1],
      );

      const invoiceId = randomUUID();
      const result = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-ACCUM',
          invoiceId,
          number: '001-001-01-00003011',
          appliedPromotionCodes: ['ACUMULADA-947'],
        }),
      );
      expect(result.status).toBe('ACCEPTED');
      expect(await countRedemptions(accumPromoId)).toBe(1);
      expect((await readPromotionRow(accumPromoId)).used_count).toBe(
        ACCUM_SEED,
      );
    });
  });

  describe('(e) auditable renewal endpoint (last: consumes (c)/(g) state)', () => {
    it('at the cap resets used_count, moves the window start, persists the audit row, and reopens the cap', async () => {
      // (c) left monthPromoId at its cap of 2 (2 ledger rows this month).
      expect(await countRedemptions(monthPromoId)).toBe(2);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(2);

      const res = await request(app.getHttpServer())
        .post(`/promotions/${monthPromoId}/renew-window`)
        .set('Authorization', `Bearer ${createToken(tenantAId)}`);
      expect(res.status).toBe(201);

      const after = await readPromotionRow(monthPromoId);
      expect(after.used_count).toBe(0);
      expect(after.max_uses_window_started_at).not.toBeNull();
      expect(after.max_uses_window_started_at.getTime()).toBeGreaterThan(
        Date.now() - 60_000,
      );

      // The audit row persisted, with the actor and the previous state.
      const audits = await admin.query(
        `SELECT user_id, action, target_type, target_id, device_id, metadata
           FROM audit_logs
          WHERE tenant_id = $1 AND action = 'PROMOTION_CAP_WINDOW_RENEWED'
            AND target_id = $2`,
        [tenantAId, monthPromoId],
      );
      expect(audits).toHaveLength(1);
      expect(audits[0].user_id).toBe(userId);
      expect(audits[0].target_type).toBe('promotion');
      expect(audits[0].device_id).toBe('BACKOFFICE');
      expect(audits[0].metadata['previous_used_count']).toBe(2);
      expect(audits[0].metadata['max_uses_period']).toBe('month');
      expect(audits[0].metadata['max_uses']).toBe(2);

      // The ledger history is intact (append-only, D6) and the next
      // redemption counts again INSIDE the renewed window: the two previous
      // rows happened before the renewal, so the windowed count after this
      // sale is exactly 1.
      const invoiceId = randomUUID();
      const result = await syncSale(
        buildSaleRecord({
          deviceId: 'POS-WIN-MONTH',
          invoiceId,
          number: '001-001-01-00003012',
          appliedPromotionCodes: ['VENTANA-MES'],
        }),
      );
      expect(result.status).toBe('ACCEPTED');
      expect(await countRedemptions(monthPromoId)).toBe(3);
      expect((await readPromotionRow(monthPromoId)).used_count).toBe(1);
    });

    it('renews an accumulated promotion too (period NULL): the #1136 manual-reset case becomes auditable', async () => {
      // (g) left the accumulated promotion back at its seed cap value.
      const before = await readPromotionRow(accumPromoId);
      expect(before.max_uses_period).toBeNull();
      expect(before.used_count).toBe(ACCUM_SEED);

      const res = await request(app.getHttpServer())
        .post(`/promotions/${accumPromoId}/renew-window`)
        .set('Authorization', `Bearer ${createToken(tenantAId)}`);
      expect(res.status).toBe(201);

      const after = await readPromotionRow(accumPromoId);
      expect(after.used_count).toBe(0);
      expect(after.max_uses_window_started_at).not.toBeNull();

      const audits = await admin.query(
        `SELECT metadata FROM audit_logs
          WHERE tenant_id = $1 AND action = 'PROMOTION_CAP_WINDOW_RENEWED'
            AND target_id = $2`,
        [tenantAId, accumPromoId],
      );
      expect(audits).toHaveLength(1);
      expect(audits[0].metadata['previous_used_count']).toBe(ACCUM_SEED);
      expect(audits[0].metadata['max_uses_period']).toBeNull();
    });
  });
});
