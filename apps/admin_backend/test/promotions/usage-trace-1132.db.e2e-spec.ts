import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { NextFunction, Request, Response } from 'express';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { User } from '../../src/modules/identity/entities/user.entity';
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
import { SyncBatchController } from '../../src/modules/sales/controllers/sync-batch.controller';
import { InvoicesService } from '../../src/modules/sales/services/invoices.service';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import { SyncCreditNoteAuthGuard } from '../../src/modules/sales/guards/sync-credit-note-auth.guard';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { BomExplosionService } from '../../src/modules/inventory/bom-explosion.service';
import type { SyncBatchRecordDto } from '../../src/modules/sales/dto/sync-batch.dto';
import {
  createIdentityJwtConfigProvider,
  createIdentityJwtTestConfigProvider,
  signIdentityJwtAccessToken,
} from '../support/identity-jwt-test.fixture';

/**
 * Issue #1132 (opción B, S1/S2/S4/S5) — usage traceability for NON-bearer
 * promotions (`customer` convenios and `global` promos) through the optional
 * `SyncInvoiceDto.appliedPromotionIds` field, proven against the REAL
 * backend: real HTTP (`SyncBatchController` + production ValidationPipe),
 * real migration-built PostgreSQL schema, real NOSUPERUSER NOBYPASSRLS
 * runtime role, and the REAL InvoicesService apply path
 * (syncBatch → applyExpectedRecord → recordAppliedPromotionUsageByIds, the
 * same SERIALIZABLE transaction as the bearer redemption).
 *
 * Proven here through real HTTP and real SQL assertions:
 * 1. a sale carrying `appliedPromotionIds` increments a `customer` and a
 *    `global` promotion by exactly 1 each (the S2 gap);
 * 2. a promotion AT its `max_uses` cap never increments further and the
 *    sale sync still lands (offline-first, S5);
 * 3. tenant isolation: an id owned by another tenant never increments;
 * 4. anti-double-count (D1): a bearer promotion whose code travels in
 *    `appliedPromotionCodes` AND whose id is repeated in
 *    `appliedPromotionIds` increments EXACTLY once;
 * 5. a payload WITHOUT `appliedPromotionIds` behaves exactly as before
 *    (non-bearer counters untouched — the omitted-key hash rule, S4);
 * 6. invalid `appliedPromotionIds` is rejected 400 by the production
 *    ValidationPipe and leaves stored data and counters unchanged;
 * 7. replaying the same invoice (same idempotency key + same payload
 *    bytes) never double-increments.
 *
 * Harness shapes copied from test/promotions/bearer-used-count.db.e2e-spec.ts
 * (seeding + real InvoicesService construction) and
 * test/sales/pos-payload-discount-origin.db.e2e-spec.ts (real HTTP sync:
 * SyncTransportGuard override is the repo's documented pattern — the device
 * credential machinery is out of scope; the REAL TenantInterceptor,
 * credit-note guard, ValidationPipe and service+DB are the system under
 * test).
 */

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const poolCleanupExtra = { extra: { allowExitOnIdle: true } };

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

describe('promotion usage trace by id (issue #1132, real PostgreSQL + real HTTP sync)', () => {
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

  const customerPromoId = randomUUID();
  const globalPromoId = randomUUID();
  const cappedPromoId = randomUUID();
  const bearerPromoId = randomUUID();
  const otherTenantPromoId = randomUUID();

  // Non-zero seeds: an implementation that writes used_count = 1 instead of
  // incrementing must fail this suite.
  const CUSTOMER_SEED = 7;
  const GLOBAL_SEED = 3;
  const BEARER_SEED = 4;

  function createToken(tenant: string): string {
    return signIdentityJwtAccessToken(jwtService, {
      tenant_id: tenant,
      role: 'owner',
    });
  }

  const saleSequenceByDevice = new Map<string, number>();

  function buildSaleRecord(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    appliedPromotionCodes?: string[];
    appliedPromotionIds?: string[];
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
        ...(options.appliedPromotionIds
          ? { appliedPromotionIds: options.appliedPromotionIds }
          : {}),
      },
    } as unknown as SyncBatchRecordDto;
  }

  async function postBatch(record: SyncBatchRecordDto): Promise<
    request.Response & {
      body: { status?: string; results?: Array<Record<string, unknown>> };
    }
  > {
    const res = await request(app.getHttpServer())
      .post('/v1/sync/batch')
      .set('Authorization', `Bearer ${createToken(tenantAId)}`)
      .send({ records: [record] });
    return res;
  }

  async function readUsedCount(
    promotionId: string,
    tenantId: string = tenantAId,
  ): Promise<number> {
    const rows = (await admin.query(
      `SELECT used_count FROM promotions WHERE id = $1 AND tenant_id = $2`,
      [promotionId, tenantId],
    )) as Array<{ used_count: number | string }>;
    expect(rows).toHaveLength(1);
    return Number(rows[0].used_count);
  }

  async function readAllUsedCounts(): Promise<Record<string, number>> {
    const rows = (await admin.query(
      `SELECT id, used_count FROM promotions
        WHERE id IN ($1, $2, $3, $4, $5)`,
      [
        customerPromoId,
        globalPromoId,
        cappedPromoId,
        bearerPromoId,
        otherTenantPromoId,
      ],
    )) as Array<{ id: string; used_count: number | string }>;
    const map: Record<string, number> = {};
    for (const row of rows) map[row.id] = Number(row.used_count);
    return map;
  }

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();

    // Superuser connection: seeding and raw assertion reads only (FORCE RLS
    // is bypassed by the owner-path superuser, which is what makes seeding
    // the tenant rows possible at all).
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
        'Usage Trace Tenant A',
        normalizeTenantSlug(`usage-trace-a-${fixture.schema}`),
        tenantBId,
        'Usage Trace Tenant B',
        normalizeTenantSlug(`usage-trace-b-${fixture.schema}`),
      ],
    );
    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, password_hash)
       VALUES ($1, $2, 'Owner A', 'owner-usage-trace@test.local', 'OWNER', 'hash')`,
      [userId, tenantAId],
    );
    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type)
       VALUES ($1, $2, 'Hamburguesa Doble', 'und', 'SIMPLE')`,
      [productAId, tenantAId],
    );

    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Convenio Cliente 10%', 'percentageDiscount', 'customer', $3, NULL, true, 0),
              ($4, $2, 'Promo Global 5%', 'percentageDiscount', 'global', $5, 10, true, 0),
              ($6, $2, 'Promo Global al tope', 'percentageDiscount', 'global', 0, 1, true, 0)`,
      [customerPromoId, tenantAId, CUSTOMER_SEED, globalPromoId, GLOBAL_SEED, cappedPromoId],
    );
    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Portador DUP', 'percentageDiscount', 'BEARER-DUP', 'bearer', $3, NULL, true, 0)`,
      [bearerPromoId, tenantAId, BEARER_SEED],
    );
    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Convenio Otro Tenant', 'percentageDiscount', 'OTRO-CONVENIO', 'customer', 0, NULL, true, 0)`,
      [otherTenantPromoId, tenantBId],
    );

    // REAL apply path: the production InvoicesService over the runtime
    // (NOSUPERUSER NOBYPASSRLS) DataSource — same construction as
    // bearer-used-count.db.e2e-spec.ts; only the recipe/BOM collaborators
    // are stubs (these sales carry no recipe bindings and no insumo
    // mappings — the ordinary no-impact path).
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
        // The runtime DataSource must be resolvable for the (optional) DS
        // dependency of SyncCreditNoteAuthGuard and the production service.
        // Registered lazily: a bare DataSource token provided here would
        // shadow TypeORM's; instead the guard's optional DS is undefined,
        // exactly the shape pos-payload-discount-origin.db.e2e-spec.ts runs
        // with, and the credit-note path is never exercised (SALE only).
      ],
      controllers: [SyncBatchController],
      providers: [
        { provide: InvoicesService, useValue: invoicesService },
        JwtService,
        AuthGuard,
        SyncCreditNoteAuthGuard,
        TenantInterceptor,
        createIdentityJwtTestConfigProvider(),
        createIdentityJwtConfigProvider(),
      ],
    })
      .overrideGuard(SyncTransportGuard)
      // Same override test/sales/pos-payload-discount-origin.db.e2e-spec.ts
      // uses: the transport guard's device-credential machinery is out of
      // scope; the REAL AuthGuard-backed credit-note guard, REAL
      // TenantInterceptor, production ValidationPipe and REAL service+DB
      // are the system under test.
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    const innerJwt = app.get(JwtService);
    app.use((req: Request, _res: Response, next: NextFunction): void => {
      (req as Request & { user?: unknown }).user = {
        tenant_id: tenantAId,
        sub: 'usage-trace-user',
        email: 'usage-trace@example.test',
        role: 'owner',
      };
      next();
    });
    // EXACT production configuration (src/main.ts): whitelist +
    // forbidNonWhitelisted + transform — so an unknown/invalid
    // appliedPromotionIds is rejected with 400 before any service call.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    jwtService = innerJwt;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('increments used_count of a customer convenio and a global promotion by exactly 1 each (S2 gap)', async () => {
    const record = buildSaleRecord({
      deviceId: 'POS-USAGE-01',
      invoiceId: randomUUID(),
      number: '001-001-01-00002101',
      appliedPromotionIds: [customerPromoId, globalPromoId],
    });

    const res = await postBatch(record);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    // The invoice itself landed (so the counters' verdict is the ids
    // UPDATE's, never a rejected record).
    const invoiceRows = (await admin.query(
      `SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2`,
      [record.invoice!.id, tenantAId],
    )) as Array<{ id: string }>;
    expect(invoiceRows).toHaveLength(1);

    expect(await readUsedCount(customerPromoId)).toBe(CUSTOMER_SEED + 1);
    expect(await readUsedCount(globalPromoId)).toBe(GLOBAL_SEED + 1);
  });

  it('a promotion at its max_uses cap does not increment further and the sale sync still succeeds (S5)', async () => {
    expect(await readUsedCount(cappedPromoId)).toBe(0);

    const first = buildSaleRecord({
      deviceId: 'POS-USAGE-02',
      invoiceId: randomUUID(),
      number: '001-001-01-00002102',
      appliedPromotionIds: [cappedPromoId],
    });
    const res1 = await postBatch(first);
    expect(res1.status).toBe(201);
    expect(res1.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readUsedCount(cappedPromoId)).toBe(1);

    // At the cap: the sale is STILL accepted (offline-first — it was
    // already receipted on the device) and the counter stays at the cap.
    const second = buildSaleRecord({
      deviceId: 'POS-USAGE-02',
      invoiceId: randomUUID(),
      number: '001-001-01-00002103',
      appliedPromotionIds: [cappedPromoId],
    });
    const res2 = await postBatch(second);
    expect(res2.status).toBe(201);
    expect(res2.body.results?.[0]?.status).toBe('ACCEPTED');

    const invoiceRows = (await admin.query(
      `SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2`,
      [second.invoice!.id, tenantAId],
    )) as Array<{ id: string }>;
    expect(invoiceRows).toHaveLength(1);
    expect(await readUsedCount(cappedPromoId)).toBe(1);
  });

  it('tenant isolation: an id belonging to another tenant never increments', async () => {
    expect(await readUsedCount(otherTenantPromoId, tenantBId)).toBe(0);

    const record = buildSaleRecord({
      deviceId: 'POS-USAGE-03',
      invoiceId: randomUUID(),
      number: '001-001-01-00002104',
      appliedPromotionIds: [otherTenantPromoId],
    });
    const res = await postBatch(record);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    const invoiceRows = (await admin.query(
      `SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2`,
      [record.invoice!.id, tenantAId],
    )) as Array<{ id: string }>;
    expect(invoiceRows).toHaveLength(1);
    expect(await readUsedCount(otherTenantPromoId, tenantBId)).toBe(0);
  });

  it('anti-double-count (D1): a bearer promotion reported by BOTH code and id increments exactly once', async () => {
    expect(await readUsedCount(bearerPromoId)).toBe(BEARER_SEED);

    const record = buildSaleRecord({
      deviceId: 'POS-USAGE-04',
      invoiceId: randomUUID(),
      number: '001-001-01-00002105',
      appliedPromotionCodes: ['BEARER-DUP'],
      appliedPromotionIds: [bearerPromoId],
    });
    const res = await postBatch(record);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    // Exactly ONE increment: the codes UPDATE (#946/#947 path, untouched)
    // counts it; the ids UPDATE excludes anything already counted by the
    // codes UPDATE of the same invoice.
    expect(await readUsedCount(bearerPromoId)).toBe(BEARER_SEED + 1);
  });

  it('a payload WITHOUT appliedPromotionIds behaves exactly as before (non-bearer counters untouched, S4 omitted-key rule)', async () => {
    const before = await readAllUsedCounts();

    const record = buildSaleRecord({
      deviceId: 'POS-USAGE-05',
      invoiceId: randomUUID(),
      number: '001-001-01-00002106',
      // no appliedPromotionIds, no appliedPromotionCodes — the legacy shape
    });
    const res = await postBatch(record);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    const invoiceRows = (await admin.query(
      `SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2`,
      [record.invoice!.id, tenantAId],
    )) as Array<{ id: string }>;
    expect(invoiceRows).toHaveLength(1);
    expect(await readAllUsedCounts()).toEqual(before);
  });

  it('invalid appliedPromotionIds is rejected 400 and leaves stored data and counters unchanged', async () => {
    const before = await readAllUsedCounts();
    const invoiceCountBefore = (await admin.query(
      `SELECT count(*)::int AS count FROM invoices WHERE tenant_id = $1`,
      [tenantAId],
    )) as Array<{ count: number }>;

    for (const invalid of [
      'not-an-array',
      ['ok', 42],
      [1337],
    ] as unknown[]) {
      const record = buildSaleRecord({
        deviceId: 'POS-USAGE-06',
        invoiceId: randomUUID(),
        number: '001-001-01-00002107',
      }) as unknown as Record<string, unknown>;
      (record.invoice as Record<string, unknown>).appliedPromotionIds =
        invalid;

      const res = await request(app.getHttpServer())
        .post('/v1/sync/batch')
        .set('Authorization', `Bearer ${createToken(tenantAId)}`)
        .send({ records: [record] });
      expect([400]).toContain(res.status);
    }

    expect(await readAllUsedCounts()).toEqual(before);
    const invoiceCountAfter = (await admin.query(
      `SELECT count(*)::int AS count FROM invoices WHERE tenant_id = $1`,
      [tenantAId],
    )) as Array<{ count: number }>;
    expect(Number(invoiceCountAfter[0].count)).toBe(
      Number(invoiceCountBefore[0].count),
    );
  });

  it('replay of the same invoice (same idempotency key, same payload bytes) never double-increments', async () => {
    const record = buildSaleRecord({
      deviceId: 'POS-USAGE-07',
      invoiceId: randomUUID(),
      number: '001-001-01-00002108',
      appliedPromotionIds: [customerPromoId, globalPromoId],
    });
    // Pristine deep copy taken BEFORE any sync: the first sync stamps
    // inventory-snapshot fields onto the record's items; a real outbox
    // retry resends the ORIGINAL payload bytes.
    const replayRecord = JSON.parse(JSON.stringify(record));

    const first = await postBatch(record);
    expect(first.status).toBe(201);
    expect(first.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readUsedCount(customerPromoId)).toBe(CUSTOMER_SEED + 2);
    expect(await readUsedCount(globalPromoId)).toBe(GLOBAL_SEED + 2);

    const replay = await postBatch(replayRecord);
    expect(replay.status).toBe(201);
    expect(replay.body.results?.[0]?.status).toBe('DUPLICATE');

    expect(await readUsedCount(customerPromoId)).toBe(CUSTOMER_SEED + 2);
    expect(await readUsedCount(globalPromoId)).toBe(GLOBAL_SEED + 2);
  });

  it('race: two concurrent syncs reporting the same promotion id from used_count = max_uses - 1 end EXACTLY at the cap', async () => {
    const racePromoId = randomUUID();
    // Seed used_count = max_uses - 1: exactly one increment is possible.
    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Convenio CARRERA', 'percentageDiscount', 'customer', 1, 2, true, 0)`,
      [racePromoId, tenantAId],
    );

    const settled = await Promise.allSettled([
      invoicesService.syncBatch(tenantAId, [
        buildSaleRecord({
          deviceId: 'POS-RACE-ID-A',
          invoiceId: randomUUID(),
          number: '001-001-01-00001101',
          appliedPromotionIds: [racePromoId],
        }),
      ]),
      invoicesService.syncBatch(tenantAId, [
        buildSaleRecord({
          deviceId: 'POS-RACE-ID-B',
          invoiceId: randomUUID(),
          number: '001-001-01-00001102',
          appliedPromotionIds: [racePromoId],
        }),
      ]),
    ]);

    // The SSI conflict loser never over-increments: its whole transaction
    // rolls back atomically and the batch reports it as REJECTED (retryable).
    // A thrown rejection, if any, must be a serialization-shaped error.
    for (const outcome of settled) {
      if (outcome.status === 'rejected') {
        expect(String(outcome.reason)).toMatch(
          /serializ|concurrent update|40001|deadlock/i,
        );
      } else {
        const item = outcome.value.results?.[0];
        expect(['ACCEPTED', 'REJECTED']).toContain(item?.status);
        if (item?.status === 'REJECTED') {
          expect(item.retryable).toBe(true);
        }
      }
    }

    // The invariant the cap exists for: EXACTLY the cap, never beyond.
    expect(await readUsedCount(racePromoId)).toBe(2);
  });

  it('verifier S1/D1: a code-NULL promo increments once alongside unrelated appliedPromotionCodes and duplicate ids', async () => {
    const nullCodeId = randomUUID();
    const bearerTwoId = randomUUID();
    await admin.query(
      `INSERT INTO promotions (id, tenant_id, name, type, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Null-code customer', 'percentageDiscount', 'customer', 5, NULL, true, 0)`,
      [nullCodeId, tenantAId],
    );
    await admin.query(
      `INSERT INTO promotions (id, tenant_id, name, type, code, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Bearer two', 'percentageDiscount', 'V-BEARER-TWO', 'bearer', 2, NULL, true, 0)`,
      [bearerTwoId, tenantAId],
    );
    const res = await postBatch(buildSaleRecord({
      deviceId: 'POS-VERIFIER-01',
      invoiceId: randomUUID(),
      number: '001-001-01-00002201',
      appliedPromotionCodes: ['V-BEARER-TWO'],
      appliedPromotionIds: [nullCodeId, nullCodeId],
    }));
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readUsedCount(nullCodeId)).toBe(6);
    expect(await readUsedCount(bearerTwoId)).toBe(3);
  });

  it('verifier S1/S5: empty/blank ids and max_uses=0 increment nothing; bearer sent only by id increments once', async () => {
    const zeroCapId = randomUUID();
    const bearerOnlyId = randomUUID();
    await admin.query(
      `INSERT INTO promotions (id, tenant_id, name, type, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Cap zero', 'percentageDiscount', 'global', 0, 0, true, 0)`,
      [zeroCapId, tenantAId],
    );
    await admin.query(
      `INSERT INTO promotions (id, tenant_id, name, type, code, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Bearer only id', 'percentageDiscount', 'V-BEARER-ID', 'bearer', 0, NULL, true, 0)`,
      [bearerOnlyId, tenantAId],
    );
    const empties: string[][] = [[], ['   ', '']];
    for (let i = 0; i < empties.length; i++) {
      const r = await postBatch(buildSaleRecord({
        deviceId: 'POS-VERIFIER-02',
        invoiceId: randomUUID(),
        number: `001-001-01-0000221${i}`,
        appliedPromotionIds: empties[i],
      }));
      expect(r.status).toBe(201);
      expect(r.body.results?.[0]?.status).toBe('ACCEPTED');
    }
    const z = await postBatch(buildSaleRecord({
      deviceId: 'POS-VERIFIER-03',
      invoiceId: randomUUID(),
      number: '001-001-01-00002221',
      appliedPromotionIds: [zeroCapId],
    }));
    expect(z.status).toBe(201);
    expect(z.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readUsedCount(zeroCapId)).toBe(0);
    const b = await postBatch(buildSaleRecord({
      deviceId: 'POS-VERIFIER-04',
      invoiceId: randomUUID(),
      number: '001-001-01-00002222',
      appliedPromotionIds: [bearerOnlyId],
    }));
    expect(b.status).toBe(201);
    expect(b.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readUsedCount(bearerOnlyId)).toBe(1);
  });

  it('verifier advisory S1/D1: a customer convenio WITH a code sent in both lists increments ONCE (ids path), never zero', async () => {
    const codedCustomerId = randomUUID();
    await admin.query(
      `INSERT INTO promotions (id, tenant_id, name, type, code, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Convenio con codigo', 'percentageDiscount', 'VCONVCODE', 'customer', 0, NULL, true, 0)`,
      [codedCustomerId, tenantAId],
    );
    const res = await postBatch(buildSaleRecord({
      deviceId: 'POS-VERIFIER-05',
      invoiceId: randomUUID(),
      number: '001-001-01-00002231',
      appliedPromotionCodes: ['VCONVCODE'],
      appliedPromotionIds: [codedCustomerId],
    }));
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readUsedCount(codedCustomerId)).toBe(1);
  });

  it('a non-UUID promotion id is dropped (never poisons the sale sync) while a valid id still increments', async () => {
    const validId = randomUUID();
    await admin.query(
      `INSERT INTO promotions (id, tenant_id, name, type, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Convenio valido', 'percentageDiscount', 'customer', 0, NULL, true, 0)`,
      [validId, tenantAId],
    );
    const res = await postBatch(buildSaleRecord({
      deviceId: 'POS-VERIFIER-06',
      invoiceId: randomUUID(),
      number: '001-001-01-00002241',
      appliedPromotionIds: ['promo-not-a-uuid', validId],
    }));
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readUsedCount(validId)).toBe(1);

    const onlyJunk = await postBatch(buildSaleRecord({
      deviceId: 'POS-VERIFIER-06',
      invoiceId: randomUUID(),
      number: '001-001-01-00002242',
      appliedPromotionIds: ['promo-not-a-uuid'],
    }));
    expect(onlyJunk.status).toBe(201);
    expect(onlyJunk.body.results?.[0]?.status).toBe('ACCEPTED');
  });
});
