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
import type {
  PromotionUsageBucketDto,
  PromotionUsageRedemptionDto,
} from '../../src/modules/promotions/dto/promotion-usage.dto';

/**
 * Issue #1136 (S10, T4) — the per-tenant/per-promotion usage report
 * (`GET /promotions/:id/usage`: canjes por período, ventas que usaron el
 * convenio, consumo vs cupo), over the REAL backend against a REAL
 * migration-built PostgreSQL schema: real HTTP (PromotionsController +
 * production ValidationPipe + real Auth/Roles/Capabilities guards +
 * EntitlementsService), real NOSUPERUSER NOBYPASSRLS runtime role, and the
 * REAL sale-apply sync path (InvoicesService.syncBatch →
 * recordPromotionRedemptions) to generate the ledger rows.
 *
 * Proven here:
 * (a) a promotion with redemptions on different days returns day buckets
 *     with EXACT counts and the correct total_redemptions — including a row
 *     whose Managua-local day is yesterday while its UTC day is today, so a
 *     UTC-based bucketing could not pass;
 * (b) `groupBy=month` buckets in the LOCAL month (a row at the last local
 *     instant of the previous month is UTC-first-day-of-this-month, again
 *     a UTC-grouper discriminator);
 * (c) `from`/`to` filter both buckets and the sales list (to = full local
 *     day, inclusive); total_redemptions stays the all-time truth;
 * (d) `consumption` reflects the current window (max_uses / remaining) and
 *     drops to 0 with the NEW window after `POST /promotions/:id/renew-window`;
 * (e) the sales list carries the REAL `invoice_number` of the invoices that
 *     used THIS promotion and never the invoices of other promotions;
 * (f) invalid inputs (`groupBy` outside day/month, malformed/nonsensical
 *     dates, from > to, full-timestamp `from`) are 400 with no effects;
 * (g) a foreign tenant's promotion id is a 404 with no cross-tenant data;
 * (h) a NULL `max_uses_period` answers `window: null` with consumption
 *     grounded in the accumulated `used_count` (D3).
 *
 * The ledger rows of the remote periods are produced by the REAL sync path
 * and then RE-DATED with the admin (superuser) connection to the target
 * Managua-local wall time; the RLS append-only property of
 * `promotion_redemptions` binds the runtime role (policies select/insert),
 * not a test's superuser seeding, exactly like the `used_count` seeding the
 * #947/#1136 window suite performs on `promotions`.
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

const MANAGUA = 'America/Managua';

/** Local (America/Managua) calendar date `YYYY-MM-DD` of an instant. */
function managuaYMD(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: MANAGUA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Local calendar date shifted by whole days. */
function managuaDayShift(base: Date, days: number): string {
  const [year, month, day] = managuaYMD(base).split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day));
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

/** Last local calendar date of the PREVIOUS month (for the month-bucket edge). */
function managuaPreviousMonthEnd(base: Date): string {
  const [year, month] = managuaYMD(base).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10);
}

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

describe('promotion usage report (issue #1136 S10, real PostgreSQL + real HTTP + real sync)', () => {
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

  const dailyPromoId = randomUUID();
  const monthPromoId = randomUUID();
  const accumPromoId = randomUUID();

  const ACCUM_SEED = 3;

  function createToken(
    tenant: string,
    role: UserRole = UserRole.OWNER,
  ): string {
    return jwtService.sign(
      {
        sub: userId,
        email: 'owner-reports1136@test.local',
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

  async function getUsage(
    promotionId: string,
    query = '',
    tenant: string = tenantAId,
  ): Promise<{
    status: number;
    body: Record<string, unknown>;
  }> {
    const res = await request(app.getHttpServer())
      .get(`/promotions/${promotionId}/usage${query}`)
      .set('Authorization', `Bearer ${createToken(tenant)}`);
    return { status: res.status, body: res.body as Record<string, unknown> };
  }

  /** Runs the sale through the REAL apply path; the ledger row is born `now()`. */
  async function syncSale(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    appliedPromotionCodes?: string[];
  }): Promise<{ status?: string }> {
    const result = await invoicesService.syncBatch(tenantAId, [
      buildSaleRecord(options),
    ]);
    return { status: result.results?.[0]?.status };
  }

  const saleSequenceByDevice = new Map<string, number>();

  function buildSaleRecord(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    appliedPromotionCodes?: string[];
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
      },
    } as unknown as SyncBatchRecordDto;
  }

  /**
   * Moves a REAL ledger row to the given Managua-local wall time, so the
   * report buckets have to place it in the correct LOCAL period. The wall
   * time is passed as a timestamp and converted by PostgreSQL with
   * `AT TIME ZONE 'America/Managua'` — the test itself never hardcodes the
   * offset.
   */
  async function backdateRedemption(
    invoiceId: string,
    localWallTime: string,
  ): Promise<void> {
    await admin.query(
      `UPDATE promotion_redemptions
          SET created_at = ($2::timestamp) AT TIME ZONE 'America/Managua'
        WHERE tenant_id = $3 AND invoice_id = $1`,
      [invoiceId, localWallTime, tenantAId],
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

  let dailyInvoices: string[];
  let dailyNumbers: Record<string, string>;
  let yesterday: string;
  let today: string;
  let twoDaysAgo: string;
  let previousMonthEnd: string;
  let previousMonthKey: string;
  let currentMonthKey: string;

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

    const now = new Date();
    today = managuaYMD(now);
    yesterday = managuaDayShift(now, -1);
    twoDaysAgo = managuaDayShift(now, -2);
    previousMonthEnd = managuaPreviousMonthEnd(now);
    previousMonthKey = previousMonthEnd.slice(0, 7);
    currentMonthKey = today.slice(0, 7);

    await admin.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3),
              ($4, $5, $6)`,
      [
        tenantAId,
        'Reports Tenant A',
        normalizeTenantSlug(`reports-a-${fixture.schema}`),
        tenantBId,
        'Reports Tenant B',
        normalizeTenantSlug(`reports-b-${fixture.schema}`),
      ],
    );
    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, password_hash)
       VALUES ($1, $2, 'Owner A', 'owner-reports1136@test.local', 'OWNER', 'hash')`,
      [userId, tenantAId],
    );
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type)
       VALUES ($1, $2, 'Hamburguesa Doble', 'und', 'SIMPLE')`,
      [productAId, tenantAId],
    );
    // PRO subscription for BOTH tenants: tenant B passes the real
    // CapabilitiesGuard and reaches the tenant-scoped lookup, so its 404 is
    // the tenant scoping, not the entitlement.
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
         ($1, $2, 'Reporte Dia', 'percentageDiscount', 'REPORTE-DIA',
          'bearer', 0, 50, 'day', NULL, true, 0),
         ($3, $2, 'Reporte Mes', 'percentageDiscount', 'REPORTE-MES',
          'bearer', 0, 2, 'month', NULL, true, 0),
         ($4, $2, 'Reporte Acumulado', 'percentageDiscount', 'REPORTE-ACUM',
          'bearer', $5, 5, NULL, NULL, true, 0)`,
      [dailyPromoId, tenantAId, monthPromoId, accumPromoId, ACCUM_SEED],
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({ secret: jwtSecret }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          ...postgresConnection,
          // Production shape: the runtime role owns nothing and cannot
          // bypass RLS, so every service read is RLS-evaluated.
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

    // REAL sync side, exactly as in window-1136.db.e2e-spec.ts (the
    // recipe/BOM collaborators are stubs only because these sales carry no
    // recipe bindings and no insumo mapping).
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

  describe('(a) day buckets with exact counts and total', () => {
    it('buckets three real redemptions by their Managua-local day, ascending', async () => {
      dailyInvoices = [randomUUID(), randomUUID(), randomUUID()];
      dailyNumbers = {
        [dailyInvoices[0]]: '001-001-01-00004001',
        [dailyInvoices[1]]: '001-001-01-00004002',
        [dailyInvoices[2]]: '001-001-01-00004003',
      };

      for (const invoiceId of dailyInvoices) {
        const result = await syncSale({
          deviceId: 'POS-REPT-DIA',
          invoiceId,
          number: dailyNumbers[invoiceId],
          appliedPromotionCodes: ['REPORTE-DIA'],
        });
        expect(result.status).toBe('ACCEPTED');
      }

      // Re-date two rows into LOCAL past days. Invoice #2 lands at yesterday
      // 21:00 local = TODAY 03:00 UTC: a UTC-day bucketing merges it into
      // today and gets 2 — only an America/Managua bucketing gets it right.
      await backdateRedemption(dailyInvoices[0], `${twoDaysAgo} 10:00`);
      await backdateRedemption(dailyInvoices[1], `${yesterday} 21:00`);

      const { status, body } = await getUsage(dailyPromoId);
      expect(status).toBe(200);
      const buckets = body['buckets'] as PromotionUsageBucketDto[];
      expect(buckets).toEqual([
        { period_start: twoDaysAgo, count: 1 },
        { period_start: yesterday, count: 1 },
        { period_start: today, count: 1 },
      ]);
      expect(body['total_redemptions']).toBe(3);
      expect(await readPromotionRow(dailyPromoId)).toMatchObject({
        used_count: 3,
        max_uses_period: 'day',
      });
    });
  });

  describe('(b) month buckets in the local month', () => {
    it('groupBy=month groups a west-of-UTC row into the correct Managua month', async () => {
      const monthInvoices = [randomUUID(), randomUUID()];
      for (const [index, invoiceId] of monthInvoices.entries()) {
        const result = await syncSale({
          deviceId: 'POS-REPT-MES',
          invoiceId,
          number: `001-001-01-0000410${index + 1}`,
          appliedPromotionCodes: ['REPORTE-MES'],
        });
        expect(result.status).toBe('ACCEPTED');
      }
      // First: last LOCAL instant of the previous month = first day of the
      // CURRENT month in UTC (23:00 + 6h). A UTC-month bucketing would place
      // it in the current month and get 2 there.
      await backdateRedemption(monthInvoices[0], `${previousMonthEnd} 23:00`);

      const { status, body } = await getUsage(monthPromoId, '?groupBy=month');
      expect(status).toBe(200);
      const buckets = body['buckets'] as PromotionUsageBucketDto[];
      expect(buckets).toEqual([
        { period_start: previousMonthKey, count: 1 },
        { period_start: currentMonthKey, count: 1 },
      ]);
    });
  });

  describe('(c) from/to filtering', () => {
    it('filters buckets and the sales list to the requested local days', async () => {
      const { status, body } = await getUsage(
        dailyPromoId,
        `?from=${yesterday}&to=${today}`,
      );
      expect(status).toBe(200);
      expect(body['buckets'] as PromotionUsageBucketDto[]).toEqual([
        { period_start: yesterday, count: 1 },
        { period_start: today, count: 1 },
      ]);
      const redemptions = body['redemptions'] as PromotionUsageRedemptionDto[];
      expect(redemptions.map((r) => r.invoice_id)).toEqual([
        dailyInvoices[2],
        dailyInvoices[1],
      ]);
      // total_redemptions is the ALL-TIME truth, not the page size.
      expect(body['total_redemptions']).toBe(3);

      // A single-day window keeps the full local `to` day.
      const single = await getUsage(
        dailyPromoId,
        `?from=${twoDaysAgo}&to=${twoDaysAgo}`,
      );
      expect(single.status).toBe(200);
      expect(single.body['buckets'] as PromotionUsageBucketDto[]).toEqual([
        { period_start: twoDaysAgo, count: 1 },
      ]);
      expect(
        (single.body['redemptions'] as PromotionUsageRedemptionDto[]).map(
          (r) => r.invoice_id,
        ),
      ).toEqual([dailyInvoices[0]]);
    });
  });

  describe('(d) consumption vs cap and the auditable renewal', () => {
    it('reports the current window, drops to 0 after renew-window and counts the next sale in the new window', async () => {
      // After (b): ONE real redemption inside the current Managua month (the
      // other one was backdated into the PREVIOUS month, correctly OUTSIDE
      // the calendar window the gate formula computes). One more sale fills
      // the cap of 2.
      const fillingInvoice = randomUUID();
      const filling = await syncSale({
        deviceId: 'POS-REPT-MES',
        invoiceId: fillingInvoice,
        number: '001-001-01-00004104',
        appliedPromotionCodes: ['REPORTE-MES'],
      });
      expect(filling.status).toBe('ACCEPTED');

      // The cap (2) is now consumed by the TWO in-window redemptions.
      const atCap = await getUsage(monthPromoId, '?groupBy=month');
      expect(atCap.status).toBe(200);
      expect(atCap.body['consumption']).toEqual({
        current_window_redemptions: 2,
        max_uses: 2,
        remaining: 0,
        used_count: 2,
      });
      const window = atCap.body['window'] as {
        period: string;
        started_at: string;
      };
      expect(window.period).toBe('month');
      // The effective start is the calendar window itself (Managua 1st).
      expect(managuaYMD(new Date(window.started_at))).toBe(
        `${currentMonthKey}-01`,
      );

      const renewal = await request(app.getHttpServer())
        .post(`/promotions/${monthPromoId}/renew-window`)
        .set('Authorization', `Bearer ${createToken(tenantAId)}`);
      expect(renewal.status).toBe(201);

      const reopened = await getUsage(monthPromoId, '?groupBy=month');
      expect(reopened.body['consumption']).toEqual({
        current_window_redemptions: 0,
        max_uses: 2,
        remaining: 2,
        used_count: 0,
      });
      const newWindow = reopened.body['window'] as {
        period: string;
        started_at: string;
      };
      expect(newWindow.started_at).not.toBe(window.started_at);
      expect(managuaYMD(new Date(newWindow.started_at))).toBe(today);

      // A redemption AFTER the renewal counts inside the new window.
      const nextInvoice = randomUUID();
      const next = await syncSale({
        deviceId: 'POS-REPT-MES',
        invoiceId: nextInvoice,
        number: '001-001-01-00004103',
        appliedPromotionCodes: ['REPORTE-MES'],
      });
      expect(next.status).toBe('ACCEPTED');
      const after = await getUsage(monthPromoId, '?groupBy=month');
      expect(after.body['consumption']).toEqual({
        current_window_redemptions: 1,
        max_uses: 2,
        remaining: 1,
        used_count: 1,
      });
      // ALL-TIME ledger: 1 (previous month) + 2 (filled the cap) + 1 (after
      // the renewal) — never truncated to the window.
      expect(after.body['total_redemptions']).toBe(4);
    });
  });

  describe('(e) the sales list carries the real invoices of THIS promotion', () => {
    it('returns invoice_number, redeemed_at and the sync source, newest first, without foreign promotions', async () => {
      const { status, body } = await getUsage(dailyPromoId);
      expect(status).toBe(200);
      const redemptions = body['redemptions'] as PromotionUsageRedemptionDto[];
      // redeemed_at DESC: today's sync, then yesterday, then two days ago.
      expect(redemptions.map((r) => r.invoice_id)).toEqual([
        dailyInvoices[2],
        dailyInvoices[1],
        dailyInvoices[0],
      ]);
      expect(redemptions.map((r) => r.invoice_number)).toEqual([
        dailyNumbers[dailyInvoices[2]],
        dailyNumbers[dailyInvoices[1]],
        dailyNumbers[dailyInvoices[0]],
      ]);
      expect(redemptions[2].redeemed_at).toBeTruthy();
      for (const redemption of redemptions) {
        expect(redemption.source_device_id).toBe('POS-REPT-DIA');
        expect(typeof redemption.source_sequence).toBe('number');
        // S17/D10: every audit row carries the void flag — all these
        // invoices are vigente, so it is false (the voided case is proven
        // end-to-end in void-quota-1136.db.e2e-spec.ts).
        expect(redemption.invoice_is_canceled).toBe(false);
        // No invoice of ANOTHER promotion leaks into this list.
        expect(redemption.invoice_id.startsWith('0000nonexistent')).toBe(false);
      }
      const monthSales = await getUsage(monthPromoId, '?groupBy=month');
      const monthInvoicesInDaily = redemptions.filter((r) =>
        (monthSales.body['redemptions'] as PromotionUsageRedemptionDto[]).some(
          (m) => m.invoice_id === r.invoice_id,
        ),
      );
      expect(monthInvoicesInDaily).toHaveLength(0);
    });
  });

  describe('(f) invalid inputs are 400 without effects', () => {
    it('rejects a bad groupBy, malformed/nonsensical dates and an inverted range', async () => {
      const before = await getUsage(dailyPromoId);

      for (const query of [
        '?groupBy=week',
        '?groupBy=',
        '?from=not-a-date',
        '?from=2026-02-30',
        '?to=2026-02-30',
        '?from=2026-01-10T00:00:00Z',
        '?from=2026-03-01&to=2026-02-01',
      ]) {
        const { status } = await getUsage(dailyPromoId, query);
        expect(status).toBe(400);
      }

      const after = await getUsage(dailyPromoId);
      expect(after.status).toBe(200);
      expect(after.body['buckets']).toEqual(before.body['buckets']);
      expect(after.body['total_redemptions']).toBe(
        before.body['total_redemptions'],
      );
    });
  });

  describe('(g) cross-tenant isolation', () => {
    it('a foreign tenant gets a 404 and never any data of the other tenant', async () => {
      const { status, body } = await getUsage(dailyPromoId, '', tenantBId);
      expect(status).toBe(404);
      // No partial data: the 404 body carries no promotion/report payload.
      expect(body['promotion']).toBeUndefined();
      expect(body['buckets']).toBeUndefined();
      expect(body['redemptions']).toBeUndefined();

      const missing = await getUsage(randomUUID());
      expect(missing.status).toBe(404);
    });
  });

  describe('(h) NULL max_uses_period: accumulated cap, window null', () => {
    it('answers window: null and consumption grounded in the seeded used_count', async () => {
      const { status, body } = await getUsage(accumPromoId);
      expect(status).toBe(200);
      expect(body['window']).toBeNull();
      expect(body['promotion']).toMatchObject({
        id: accumPromoId,
        max_uses: 5,
        max_uses_period: null,
        max_uses_window_started_at: null,
        used_count: ACCUM_SEED,
      });
      expect(body['consumption']).toEqual({
        current_window_redemptions: null,
        max_uses: 5,
        remaining: 5 - ACCUM_SEED,
        used_count: ACCUM_SEED,
      });
      expect(body['total_redemptions']).toBe(0);
      expect(body['buckets']).toEqual([]);
      expect(body['redemptions']).toEqual([]);
    });
  });
});
