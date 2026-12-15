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
 * Issue #1136 (S1/S6) — per-invoice promotion redemption ledger written by
 * the REAL apply path (syncBatch → applyExpectedRecord →
 * recordPromotionRedemptions, inside the same SERIALIZABLE transaction),
 * proven against the REAL backend: real HTTP (SyncBatchController +
 * production ValidationPipe), real migration-built PostgreSQL schema
 * (including 1811800000000-CreatePromotionRedemptions), real NOSUPERUSER
 * NOBYPASSRLS runtime role.
 *
 * Proven here through real HTTP and real SQL assertions:
 * 1. a bearer redemption inserts ONE `promotion_redemptions` row carrying the
 *    invoice, device, sequence and idempotency key, and increments
 *    `used_count` by exactly 1;
 * 2. non-bearer promotions sent in `appliedPromotionIds` insert one row each
 *    and increment each counter by 1;
 * 3. a promotion at its `max_uses` cap records NO row and NO increment while
 *    the sale sync still lands (offline-first, S12);
 * 4. anti-double-count: a bearer promotion whose code AND id both travel in
 *    the same record gets ONE row and ONE increment;
 * 5. replaying the same record neither inserts a second row nor increments
 *    again (`ON CONFLICT DO NOTHING`);
 * 6. tenant isolation: a promotion id owned by another tenant inserts no row
 *    and never touches the other tenant's counter.
 *
 * Harness shapes copied from test/promotions/usage-trace-1132.db.e2e-spec.ts.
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

describe('promotion redemptions ledger (issue #1136, real PostgreSQL + real HTTP sync)', () => {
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
  const bearerPromoId = randomUUID();
  const cappedPromoId = randomUUID();
  const otherTenantPromoId = randomUUID();

  // Non-zero seeds: an implementation that SETs used_count=1 instead of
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
    idempotencyKey?: string;
    appliedPromotionCodes?: string[];
    appliedPromotionIds?: string[];
  }): SyncBatchRecordDto {
    const sourceSequence =
      (saleSequenceByDevice.get(options.deviceId) ?? 0) + 1;
    saleSequenceByDevice.set(options.deviceId, sourceSequence);
    return {
      idempotencyKey:
        options.idempotencyKey ??
        `sale:${options.deviceId}:${options.invoiceId}`,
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
    const rows = await admin.query(
      `SELECT used_count FROM promotions WHERE id = $1 AND tenant_id = $2`,
      [promotionId, tenantId],
    );
    expect(rows).toHaveLength(1);
    return Number(rows[0].used_count);
  }

  async function readRedemptions(invoiceId: string): Promise<
    Array<{
      tenant_id: string;
      promotion_id: string;
      invoice_id: string;
      source_device_id: string | null;
      source_sequence: string | null;
      idempotency_key: string;
      created_at: Date;
    }>
  > {
    return await admin.query(
      `SELECT tenant_id, promotion_id, invoice_id, source_device_id,
              source_sequence, idempotency_key, created_at
         FROM promotion_redemptions
        WHERE invoice_id = $1
        ORDER BY promotion_id`,
      [invoiceId],
    );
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
        'Redemptions Tenant A',
        normalizeTenantSlug(`redemptions-a-${fixture.schema}`),
        tenantBId,
        'Redemptions Tenant B',
        normalizeTenantSlug(`redemptions-b-${fixture.schema}`),
      ],
    );
    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, password_hash)
       VALUES ($1, $2, 'Owner A', 'owner-redemptions@test.local', 'OWNER', 'hash')`,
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
      [
        customerPromoId,
        tenantAId,
        CUSTOMER_SEED,
        globalPromoId,
        GLOBAL_SEED,
        cappedPromoId,
      ],
    );
    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Portador 1136', 'percentageDiscount', 'PORTADOR-1136', 'bearer', $3, NULL, true, 0)`,
      [bearerPromoId, tenantAId, BEARER_SEED],
    );
    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, used_count, max_uses, is_active, priority)
       VALUES ($1, $2, 'Convenio Otro Tenant', 'percentageDiscount', 'OTRO-CONVENIO-1136', 'customer', 0, NULL, true, 0)`,
      [otherTenantPromoId, tenantBId],
    );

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
      imports: [],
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
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    const innerJwt = app.get(JwtService);
    app.use((req: Request, _res: Response, next: NextFunction): void => {
      (req as Request & { user?: unknown }).user = {
        tenant_id: tenantAId,
        sub: 'redemptions-user',
        email: 'redemptions@example.test',
        role: 'owner',
      };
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
    jwtService = innerJwt;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('records ONE ledger row with the invoice/device/sequence/key metadata for a bearer redemption and increments used_count by 1', async () => {
    const invoiceId = randomUUID();
    const record = buildSaleRecord({
      deviceId: 'POS-1136-BEARER',
      invoiceId,
      number: '001-001-01-00002201',
      appliedPromotionCodes: ['PORTADOR-1136'],
    });

    const res = await postBatch(record);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    const rows = await readRedemptions(invoiceId);
    expect(rows).toHaveLength(1);
    expect(rows[0].tenant_id).toBe(tenantAId);
    expect(rows[0].promotion_id).toBe(bearerPromoId);
    expect(rows[0].invoice_id).toBe(invoiceId);
    expect(rows[0].source_device_id).toBe('POS-1136-BEARER');
    expect(Number(rows[0].source_sequence)).toBe(record.sourceSequence);
    expect(rows[0].idempotency_key).toBe(record.idempotencyKey);
    expect(rows[0].created_at).toBeTruthy();
    expect(await readUsedCount(bearerPromoId)).toBe(BEARER_SEED + 1);
  });

  it('records one ledger row per non-bearer promotion sent in appliedPromotionIds and increments each by 1', async () => {
    const invoiceId = randomUUID();
    const record = buildSaleRecord({
      deviceId: 'POS-1136-IDS',
      invoiceId,
      number: '001-001-01-00002202',
      appliedPromotionIds: [customerPromoId, globalPromoId],
    });

    const res = await postBatch(record);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    const rows = await readRedemptions(invoiceId);
    expect(rows.map((row) => row.promotion_id)).toEqual(
      [customerPromoId, globalPromoId].sort(),
    );
    expect(await readUsedCount(customerPromoId)).toBe(CUSTOMER_SEED + 1);
    expect(await readUsedCount(globalPromoId)).toBe(GLOBAL_SEED + 1);
  });

  it('records NO row and NO increment when the promotion is at its max_uses cap, and the sale still lands', async () => {
    // cappedPromoId: max_uses 1, used_count 0.
    const firstInvoiceId = randomUUID();
    const first = await postBatch(
      buildSaleRecord({
        deviceId: 'POS-1136-CAP',
        invoiceId: firstInvoiceId,
        number: '001-001-01-00002203',
        appliedPromotionIds: [cappedPromoId],
      }),
    );
    expect(first.status).toBe(201);
    expect(first.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readRedemptions(firstInvoiceId)).toHaveLength(1);
    expect(await readUsedCount(cappedPromoId)).toBe(1);

    // Second sale with the promotion already at the cap.
    const secondInvoiceId = randomUUID();
    const second = await postBatch(
      buildSaleRecord({
        deviceId: 'POS-1136-CAP',
        invoiceId: secondInvoiceId,
        number: '001-001-01-00002204',
        appliedPromotionIds: [cappedPromoId],
      }),
    );
    expect(second.status).toBe(201);
    expect(second.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readRedemptions(secondInvoiceId)).toHaveLength(0);
    expect(await readUsedCount(cappedPromoId)).toBe(1);
  });

  it('counts a bearer promotion ONCE when its code and its id both travel in the same record', async () => {
    const before = await readUsedCount(bearerPromoId);
    const invoiceId = randomUUID();
    const record = buildSaleRecord({
      deviceId: 'POS-1136-DUP',
      invoiceId,
      number: '001-001-01-00002205',
      appliedPromotionCodes: ['PORTADOR-1136'],
      appliedPromotionIds: [bearerPromoId],
    });

    const res = await postBatch(record);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    expect(await readRedemptions(invoiceId)).toHaveLength(1);
    expect(await readUsedCount(bearerPromoId)).toBe(before + 1);
  });

  it('never records a second row or a second increment when the same record is replayed', async () => {
    const invoiceId = randomUUID();
    const record = buildSaleRecord({
      deviceId: 'POS-1136-REPLAY',
      invoiceId,
      number: '001-001-01-00002206',
      appliedPromotionIds: [customerPromoId],
    });

    const first = await postBatch(record);
    expect(first.status).toBe(201);
    expect(first.body.results?.[0]?.status).toBe('ACCEPTED');
    const afterFirst = await readUsedCount(customerPromoId);
    expect(await readRedemptions(invoiceId)).toHaveLength(1);

    const replay = await postBatch(record);
    expect(replay.status).toBe(201);
    expect(replay.body.results?.[0]?.status).toBe('DUPLICATE');

    expect(await readRedemptions(invoiceId)).toHaveLength(1);
    expect(await readUsedCount(customerPromoId)).toBe(afterFirst);
  });

  it('never records a redemption for a promotion id owned by another tenant', async () => {
    const invoiceId = randomUUID();
    const record = buildSaleRecord({
      deviceId: 'POS-1136-CROSS',
      invoiceId,
      number: '001-001-01-00002207',
      appliedPromotionIds: [otherTenantPromoId],
    });

    const res = await postBatch(record);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    expect(await readRedemptions(invoiceId)).toHaveLength(0);
    expect(await readUsedCount(otherTenantPromoId, tenantBId)).toBe(0);
  });

  it('accepts a sale with an over-long idempotency key and device id (ledger columns are never narrower than the sync receipt)', async () => {
    // Verifier blocker of #1136 (item 3): the receipt stores `idempotency_key`
    // and `source_device_id` as unbounded varchar and the DTO only validates
    // `@IsString()`. A narrower ledger column aborted this INSERT — and with
    // it the whole SERIALIZABLE transaction — turning a sale that already
    // synced into a retryable rejection. Both shapes must stay ACCEPTED.
    const longKey = 'k'.repeat(300);
    const longDevice = 'd'.repeat(150);
    const invoiceId = randomUUID();
    const withPromotion = buildSaleRecord({
      deviceId: longDevice,
      invoiceId,
      number: '001-001-01-00002208',
      idempotencyKey: longKey,
      appliedPromotionIds: [customerPromoId],
    });

    const before = await readUsedCount(customerPromoId);
    const res = await postBatch(withPromotion);
    expect(res.status).toBe(201);
    expect(res.body.results?.[0]?.status).toBe('ACCEPTED');

    const rows = await readRedemptions(invoiceId);
    expect(rows).toHaveLength(1);
    expect(rows[0].idempotency_key).toBe(longKey);
    expect(rows[0].source_device_id).toBe(longDevice);
    expect(await readUsedCount(customerPromoId)).toBe(before + 1);

    // Control: the same over-long shapes without any promotion also land.
    const controlInvoiceId = randomUUID();
    const control = buildSaleRecord({
      deviceId: 'd'.repeat(151),
      invoiceId: controlInvoiceId,
      number: '001-001-01-00002209',
      idempotencyKey: 'K'.repeat(301),
    });
    const controlRes = await postBatch(control);
    expect(controlRes.status).toBe(201);
    expect(controlRes.body.results?.[0]?.status).toBe('ACCEPTED');
    expect(await readRedemptions(controlInvoiceId)).toHaveLength(0);
  });
});
