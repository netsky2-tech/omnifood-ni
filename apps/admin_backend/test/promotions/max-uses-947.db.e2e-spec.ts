import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { User, UserRole } from '../../src/modules/identity/entities/user.entity';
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
 * Issue #947 (S3/S4/S5/S6) — the `max_uses` cap of a bearer promotion over
 * the REAL backend, against a REAL migration-built PostgreSQL schema:
 *
 * - S3 (field): real HTTP through PromotionsController — real AuthGuard /
 *   RolesGuard / CapabilitiesGuard / EntitlementsService / ValidationPipe,
 *   real RLS runtime role (`NOSUPERUSER NOBYPASSRLS`) — persists and serves
 *   `max_uses`, rejects invalid caps with 400, and clears to unlimited with
 *   an explicit null. SQL assertions read the migrated column directly.
 * - S4/S5/S6 (gate + atomicity): the REAL sale-apply sync path
 *   (InvoicesService.syncBatch → recordBearerPromotionRedemptions, the same
 *   SERIALIZABLE transaction) — a capped code increments to its cap, stops
 *   AT the cap without failing the sync (offline-first: the sale was already
 *   receipted on the device), NULL keeps the unlimited behaviour, and two
 *   concurrent syncs from cap-1 land exactly at the cap.
 *
 * Harness shapes copied from test/promotions/bearer-used-count.db.e2e-spec.ts
 * (sync side) and test/promotions/promotions.e2e-spec.ts (HTTP side), with
 * every fake repository replaced by the migration-built schema's real ones.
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

describe('promotion max_uses cap (issue #947, real PostgreSQL + real HTTP + real sync)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let jwtService: JwtService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;
  let invoicesService: InvoicesService;

  const tenantId = randomUUID();
  const userId = randomUUID();
  const productAId = randomUUID();

  function createToken(tenant: string, role: UserRole = UserRole.OWNER): string {
    return jwtService.sign(
      {
        sub: 'user-001',
        email: 'user@omnifood.ni',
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

  async function readMaxUses(
    code: string,
  ): Promise<number | null> {
    const rows = (await admin.query(
      `SELECT max_uses FROM promotions WHERE tenant_id = $1 AND code = $2`,
      [tenantId, code],
    )) as Array<{ max_uses: number | string | null }>;
    expect(rows).toHaveLength(1);
    return rows[0].max_uses === null ? null : Number(rows[0].max_uses);
  }

  async function readUsedCount(code: string): Promise<number> {
    const rows = (await admin.query(
      `SELECT used_count FROM promotions WHERE tenant_id = $1 AND code = $2`,
      [tenantId, code],
    )) as Array<{ used_count: number | string }>;
    expect(rows).toHaveLength(1);
    return Number(rows[0].used_count);
  }

  async function countPromotions(): Promise<number> {
    const rows = (await admin.query(
      `SELECT count(*)::int AS count FROM promotions WHERE tenant_id = $1`,
      [tenantId],
    )) as Array<{ count: number }>;
    return Number(rows[0].count);
  }

  const saleSequenceByDevice = new Map<string, number>();

  function buildSaleRecord(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    appliedPromotionCodes?: string[];
  }): SyncBatchRecordDto {
    // Each sync record is a NEW sale from the device, so it must advance the
    // device's source sequence — the batch receipt is keyed per
    // (device, sequence), and a repeated sequence with a different payload
    // answers IDEMPOTENCY_MISMATCH by design.
    const sourceSequence = (saleSequenceByDevice.get(options.deviceId) ?? 0) + 1;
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

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();

    // Superuser connection: seeding and raw catalog reads only (FORCE RLS is
    // bypassed by the owner-path superuser, which is what makes seeding the
    // tenant rows possible at all).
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
        tenantId,
        'Max Uses Tenant',
        normalizeTenantSlug(`max-uses-947-${fixture.schema}`),
      ],
    );
    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, password_hash)
       VALUES ($1, $2, 'Owner', 'owner-maxuses@test.local', 'OWNER', 'hash')`,
      [userId, tenantId],
    );
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type)
       VALUES ($1, $2, 'Hamburguesa Doble', 'und', 'SIMPLE')`,
      [productAId, tenantId],
    );
    // PRO plan subscription: the CapabilitiesGuard's real
    // EntitlementsService resolves `promotions` for this tenant against the
    // migration-seeded plan_capability rows (real RLS read).
    await admin.query(
      `INSERT INTO tenant_subscription
         (tenant_id, plan_code, status, starts_at, ends_at, add_ons, support_tier)
       VALUES ($1, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard')`,
      [tenantId],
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
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    jwtService = app.get(JwtService);

    // REAL sync side: the production InvoicesService over the SAME runtime
    // DataSource, exactly as in bearer-used-count.db.e2e-spec.ts (the
    // recipe/BOM collaborators are stubs only because these sales carry no
    // recipe bindings and no insumo mapping — the ordinary no-impact path).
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

  describe('S3 — the max_uses field over real HTTP (real PostgreSQL)', () => {
    it('persists max_uses = 50 via POST /promotions and serves it via GET', async () => {
      const res = await request(app.getHttpServer())
        .post('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantId)}`)
        .send({
          name: 'Convenio 50 usos',
          type: 'percentageDiscount',
          code: 'CONV-50',
          discount_value: 15,
          max_uses: 50,
        });
      expect(res.status).toBe(201);

      const fromDb = await readMaxUses('CONV-50');
      expect(fromDb).toBe(50);

      const list = await request(app.getHttpServer())
        .get('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantId)}`);
      expect(list.status).toBe(200);
      const created = (list.body as Array<Record<string, unknown>>).find(
        (p) => p.code === 'CONV-50',
      );
      expect(created).toBeDefined();
      expect(created?.max_uses).toBe(50);
    });

    it('rejects invalid max_uses (0 / -1 / "abc") with 400 and leaves stored data unchanged', async () => {
      const before = await countPromotions();
      expect(before).toBeGreaterThanOrEqual(1);

      for (const invalid of [0, -1, 'abc']) {
        const res = await request(app.getHttpServer())
          .post('/promotions')
          .set('Authorization', `Bearer ${createToken(tenantId)}`)
          .send({
            name: `Invalido ${String(invalid)}`,
            type: 'percentageDiscount',
            discount_value: 10,
            max_uses: invalid,
          });
        expect([400, 422]).toContain(res.status);
      }

      expect(await countPromotions()).toBe(before);
    });

    it('persists NULL (unlimited) when max_uses is omitted', async () => {
      const res = await request(app.getHttpServer())
        .post('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantId)}`)
        .send({
          name: 'Convenio ilimitado',
          type: 'percentageDiscount',
          discount_value: 15,
        });
      expect(res.status).toBe(201);
      const id = res.body.id as string;
      const rows = (await admin.query(
        `SELECT max_uses FROM promotions WHERE id = $1`,
        [id],
      )) as Array<{ max_uses: number | null }>;
      expect(rows[0].max_uses).toBeNull();
    });

    it('accepts an update to the cap and clears it back to unlimited with an explicit null', async () => {
      const list = await request(app.getHttpServer())
        .get('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantId)}`);
      const created = (list.body as Array<Record<string, string>>).find(
        (p) => p.code === 'CONV-50',
      );
      expect(created).toBeDefined();

      const raised = await request(app.getHttpServer())
        .patch(`/promotions/${created!.id}`)
        .set('Authorization', `Bearer ${createToken(tenantId)}`)
        .send({ max_uses: 60 });
      expect(raised.status).toBe(200);
      expect(await readMaxUses('CONV-50')).toBe(60);

      const cleared = await request(app.getHttpServer())
        .patch(`/promotions/${created!.id}`)
        .set('Authorization', `Bearer ${createToken(tenantId)}`)
        .send({ max_uses: null });
      expect(cleared.status).toBe(200);
      expect(await readMaxUses('CONV-50')).toBeNull();
    });
  });

  describe('S4/S5/S6 — atomic gated used_count increment on the real sync path', () => {
    it('increments a bearer promotion per sync up to its cap of 2', async () => {
      await request(app.getHttpServer())
        .post('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantId)}`)
        .send({
          name: 'Campaña CAPMAX',
          type: 'percentageDiscount',
          code: 'CAPMAX',
          restriction_type: 'bearer',
          discount_value: 20,
          max_uses: 2,
        });

      expect(await readUsedCount('CAPMAX')).toBe(0);

      const r1 = await invoicesService.syncBatch(tenantId, [
        buildSaleRecord({
          deviceId: 'POS-CAP-01',
          invoiceId: randomUUID(),
          number: '001-001-01-00001001',
          appliedPromotionCodes: ['CAPMAX'],
        }),
      ]);
      expect(r1.results?.[0]?.status).toBe('ACCEPTED');
      expect(await readUsedCount('CAPMAX')).toBe(1);

      const r2 = await invoicesService.syncBatch(tenantId, [
        buildSaleRecord({
          deviceId: 'POS-CAP-01',
          invoiceId: randomUUID(),
          number: '001-001-01-00001002',
          appliedPromotionCodes: ['CAPMAX'],
        }),
      ]);
      expect(r2.results?.[0]?.status).toBe('ACCEPTED');
      expect(await readUsedCount('CAPMAX')).toBe(2);
    });

    it('refuses to count past the cap: a further sync still ACCEPTS the sale and leaves used_count at 2 (never 3)', async () => {
      expect(await readUsedCount('CAPMAX')).toBe(2);

      const invoiceId = randomUUID();
      const result = await invoicesService.syncBatch(tenantId, [
        buildSaleRecord({
          deviceId: 'POS-CAP-01',
          invoiceId,
          number: '001-001-01-00001003',
          appliedPromotionCodes: ['CAPMAX'],
        }),
      ]);

      // Offline-first: the sale was already receipted on the device, so the
      // sync must still land the invoice — the backend only refuses to
      // count past the cap.
      expect(result.results?.[0]?.status).toBe('ACCEPTED');
      const invoice = await admin.query(
        `SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2`,
        [invoiceId, tenantId],
      );
      expect(invoice).toHaveLength(1);
      expect(await readUsedCount('CAPMAX')).toBe(2);
    });

    it('keeps the unlimited behaviour when max_uses is NULL (S4 preserved contract)', async () => {
      await request(app.getHttpServer())
        .post('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantId)}`)
        .send({
          name: 'Campaña ILIMITADA',
          type: 'percentageDiscount',
          code: 'ILIMITADA',
          restriction_type: 'bearer',
          discount_value: 20,
        });

      expect(await readMaxUses('ILIMITADA')).toBeNull();

      const r1 = await invoicesService.syncBatch(tenantId, [
        buildSaleRecord({
          deviceId: 'POS-UNL-01',
          invoiceId: randomUUID(),
          number: '001-001-01-00001004',
          appliedPromotionCodes: ['ILIMITADA'],
        }),
      ]);
      const r2 = await invoicesService.syncBatch(tenantId, [
        buildSaleRecord({
          deviceId: 'POS-UNL-01',
          invoiceId: randomUUID(),
          number: '001-001-01-00001005',
          appliedPromotionCodes: ['ILIMITADA'],
        }),
      ]);
      expect(r1.results?.[0]?.status).toBe('ACCEPTED');
      expect(r2.results?.[0]?.status).toBe('ACCEPTED');
      expect(await readUsedCount('ILIMITADA')).toBe(2);
    });

    it('race: two concurrent syncs from used_count = max_uses - 1 end EXACTLY at the cap (no over-increment)', async () => {
      await request(app.getHttpServer())
        .post('/promotions')
        .set('Authorization', `Bearer ${createToken(tenantId)}`)
        .send({
          name: 'Campaña CARRERA',
          type: 'percentageDiscount',
          code: 'CARRERA',
          restriction_type: 'bearer',
          discount_value: 20,
          max_uses: 2,
        });
      // Seed used_count = max_uses - 1: exactly one increment is possible.
      await admin.query(
        `UPDATE promotions SET used_count = 1 WHERE tenant_id = $1 AND code = 'CARRERA'`,
        [tenantId],
      );

      const settled = await Promise.allSettled([
        invoicesService.syncBatch(tenantId, [
          buildSaleRecord({
            deviceId: 'POS-RACE-A',
            invoiceId: randomUUID(),
            number: '001-001-01-00001006',
            appliedPromotionCodes: ['CARRERA'],
          }),
        ]),
        invoicesService.syncBatch(tenantId, [
          buildSaleRecord({
            deviceId: 'POS-RACE-B',
            invoiceId: randomUUID(),
            number: '001-001-01-00001007',
            appliedPromotionCodes: ['CARRERA'],
          }),
        ]),
      ]);

      // The SSI conflict loser never over-increments: its whole transaction
      // rolls back atomically and the batch reports it as REJECTED
      // (retryable — the device's outbox retry then hits the cap gate and
      // lands without an increment). A thrown rejection, if any, must be a
      // serialization-shaped error, never a business failure.
      for (const outcome of settled) {
        if (outcome.status === 'rejected') {
          expect(String(outcome.reason)).toMatch(
            /serializ|concurrent update|40001|deadlock/i,
          );
        } else {
          const item = outcome.value.results?.[0];
          expect(['ACCEPTED', 'REJECTED']).toContain(item?.status);
          if (item?.status === 'REJECTED') {
            // The 40001 loser is reported through the apply path's error
            // mapping: retryable, so the terminal re-syncs it.
            expect(item.retryable).toBe(true);
          }
        }
      }

      // The invariant the cap exists for: EXACTLY the cap, never beyond.
      expect(await readUsedCount('CARRERA')).toBe(2);
    });
  });
});
