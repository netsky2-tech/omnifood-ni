import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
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
import { AuditLog } from '../../src/modules/identity/entities/audit-log.entity';
import { User } from '../../src/modules/identity/entities/user.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { Promotion } from '../../src/modules/promotions/entities/promotion.entity';
import { CatalogValue } from '../../src/modules/catalog/entities/catalog-value.entity';
import { Customer } from '../../src/modules/customers/entities/customer.entity';
import { InvoicesService } from '../../src/modules/sales/services/invoices.service';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { BomExplosionService } from '../../src/modules/inventory/bom-explosion.service';
import type { SyncBatchRecordDto } from '../../src/modules/sales/dto/sync-batch.dto';

/**
 * Issue #946 S3 — bearer-code usage traceability (`used_count`) without a
 * linked customer, pinned against the REAL sale-apply sync path
 * (InvoicesService.syncBatch → applyExpectedRecord →
 * recordBearerPromotionRedemptions) over a REAL migration-built PostgreSQL
 * schema with the production RLS runtime role.
 *
 * The same harness construction as test/sales/admin-invoice-void.db.e2e-spec.ts:
 * the REAL InvoicesService over the fixture's NOSUPERUSER NOBYPASSRLS runtime
 * DataSource; only the recipe/BOM collaborators are stubs (these sales carry
 * no recipe version bindings, and the products have no insumo mapping, so the
 * inventory outcome is the ordinary no-impact path).
 *
 * VACUITY GUARDS (what would make these tests pass vacuously):
 * - the bearer promotion is seeded with used_count = 4 (NOT 0), so an
 *   implementation that SET used_count = 1 instead of INCREMENTING fails;
 * - each replayed record keeps the SAME idempotencyKey and payload bytes, so
 *   the duplicate path is exercised exactly as an outbox retry arrives;
 * - the customer-restricted record is ASSERTED ACCEPTED and its invoice row
 *   persisted, so "used_count stayed 0" cannot be explained by a rejected
 *   record that never reached the redemption step.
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
];

const BEARER_DEVICE = 'POS-BEARER-01';
const CUSTOMER_DEVICE = 'POS-CUSTOMER-01';

describe('bearer promotion used_count traceability on the real sale-apply sync path (issue #946 S3, real PostgreSQL)', () => {
  jest.setTimeout(180000);

  let admin: DataSource;
  let runtime: DataSource;
  let invoicesService: InvoicesService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;

  const tenantAId = randomUUID();
  const userId = randomUUID();
  const productAId = randomUUID();
  const bearerPromotionId = randomUUID();
  const customerPromotionId = randomUUID();

  // Seed with a NON-ZERO counter: an implementation that writes
  // used_count = 1 instead of used_count + 1 must fail this suite.
  const BEARER_SEED_USED_COUNT = 4;
  const bearerSaleId = randomUUID();
  const customerSaleId = randomUUID();

  // Built ONCE in beforeAll and REUSED by the acceptance test AND the replay
  // test. The replay is a PRISTINE deep copy taken before any sync: the
  // production legacy-time classifier stamps inventorySnapshot fields onto
  // the caller's invoice items while applying a sale, so the first sync
  // mutates bearerSaleRecord — but a real outbox retry resends the ORIGINAL
  // payload bytes, which is what the receipt's stored hash was computed
  // from. Replaying those original bytes is the honest duplicate scenario.
  let bearerSaleRecord: SyncBatchRecordDto;
  function buildSaleRecord(options: {
    deviceId: string;
    invoiceId: string;
    number: string;
    appliedPromotionCodes?: string[];
  }): SyncBatchRecordDto {
    return {
      idempotencyKey: `sale:${options.deviceId}:${options.invoiceId}`,
      sourceDeviceId: options.deviceId,
      sourceSequence: 1,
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

  async function readUsedCount(
    promotionId: string,
    runner: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  ): Promise<number> {
    const rows = (await runner.query(
      `SELECT used_count FROM promotions WHERE id = $1`,
      [promotionId],
    )) as Array<{ used_count: number | string }>;
    expect(rows).toHaveLength(1);
    return Number(rows[0].used_count);
  }

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();

    admin = new DataSource({
      type: 'postgres',
      ...postgresConnection,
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

    await admin.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [
        tenantAId,
        'Bearer Used Count Tenant',
        normalizeTenantSlug(`bearer-used-count-${fixture.schema}`),
      ],
    );

    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, password_hash)
       VALUES ($1, $2, 'Owner A', 'owner-bearer@test.local', 'OWNER', 'hash-a')`,
      [userId, tenantAId],
    );

    await admin.query(
      `INSERT INTO products (id, tenant_id, name, uom, product_type)
       VALUES ($1, $2, 'Hamburguesa Doble', 'und', 'SIMPLE')`,
      [productAId, tenantAId],
    );

    // Two promotions of the SAME tenant, SAME seed counter — only
    // restriction_type differs, so any used_count difference between the
    // cases is attributable to the restriction_type filter alone.
    await admin.query(
      `INSERT INTO promotions (id, tenant_id, name, type, code, restriction_type, used_count, is_active, priority)
       VALUES ($1, $2, 'Campaña VERANO25 20%', 'percentageDiscount', 'VERANO25', 'bearer', $3, true, 0),
              ($4, $2, 'Convenio Cliente 10%', 'percentageDiscount', 'CLIENTE10', 'customer', $3, true, 0)`,
      [
        bearerPromotionId,
        tenantAId,
        BEARER_SEED_USED_COUNT,
        customerPromotionId,
      ],
    );

    bearerSaleRecord = buildSaleRecord({
      deviceId: BEARER_DEVICE,
      invoiceId: bearerSaleId,
      number: '001-001-01-00001001',
      appliedPromotionCodes: ['VERANO25'],
    });
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('increments the bearer promotion used_count by exactly 1 when a synced sale reports appliedPromotionCodes (S3)', async () => {
    const before = await readUsedCount(bearerPromotionId, admin);
    expect(before).toBe(BEARER_SEED_USED_COUNT);

    const result = await invoicesService.syncBatch(tenantAId, [
      bearerSaleRecord,
    ]);
    expect(result.results?.[0]?.status).toBe('ACCEPTED');
    const invoice = await admin.query(
      `SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2`,
      [bearerSaleId, tenantAId],
    );
    expect(invoice).toHaveLength(1);
    // Issue #1124 (S3): copying the payload must NOT drop the snapshot the
    // legacy classifier resolved — it is still stamped on the persisted line.
    const items = await admin.query(
      `SELECT inventory_snapshot_version FROM invoice_items WHERE invoice_id = $1 AND tenant_id = $2`,
      [bearerSaleId, tenantAId],
    );
    expect(items).toHaveLength(1);
    expect(items[0].inventory_snapshot_version).toBe('LEGACY_SYNC_TIME_V1');

    const after = await readUsedCount(bearerPromotionId, admin);
    expect(after).toBe(before + 1);
  });

  it('does NOT increment used_count again when the SAME sale is replayed by idempotency key (S3 idempotency)', async () => {
    const before = await readUsedCount(bearerPromotionId, admin);
    expect(before).toBe(BEARER_SEED_USED_COUNT + 1);

    // Issue #1124: the replay resends the SAME record object the previous
    // sync handed to the service (what any in-process retry does). The apply
    // path may stamp the resolved inventory snapshot for persistence, but it
    // must never rewrite the caller's payload: the receipt hashed the record
    // as received, so a mutated one answers IDEMPOTENCY_MISMATCH instead of
    // DUPLICATE_REPLAY. The duplicate must be recognized BEFORE the
    // redemption step runs, so a second increment never happens either.
    const result = await invoicesService.syncBatch(tenantAId, [
      bearerSaleRecord,
    ]);

    expect(result.results?.[0]?.status).toBe('DUPLICATE');

    const after = await readUsedCount(bearerPromotionId, admin);
    expect(after).toBe(before);
  });

  it('does NOT increment used_count of a customer-restricted promotion even though its code was applied and the sale was accepted', async () => {
    const before = await readUsedCount(customerPromotionId, admin);
    expect(before).toBe(BEARER_SEED_USED_COUNT);

    const result = await invoicesService.syncBatch(tenantAId, [
      buildSaleRecord({
        deviceId: CUSTOMER_DEVICE,
        invoiceId: customerSaleId,
        number: '001-001-01-00001002',
        appliedPromotionCodes: ['CLIENTE10'],
      }),
    ]);

    // The record itself is fully applied — so used_count staying put is the
    // restriction_type filter's verdict, never a rejected record.
    expect(result.results?.[0]?.status).toBe('ACCEPTED');
    const invoice = await admin.query(
      `SELECT id FROM invoices WHERE id = $1 AND tenant_id = $2`,
      [customerSaleId, tenantAId],
    );
    expect(invoice).toHaveLength(1);

    const after = await readUsedCount(customerPromotionId, admin);
    expect(after).toBe(before);
  });

  // Regression pin (existing contract that must keep holding): the SALE
  // movement type enum still exists on the migrated schema and the invoice
  // write path stays untouched by the redemption step — the same shape of
  // sale used above lands with its items and payments exactly once.
  it('PRESERVE: a sale WITHOUT appliedPromotionCodes still lands byte-equivalent (no redemption rows, no extra writes)', async () => {
    const legacySaleId = randomUUID();
    const legacySale = buildSaleRecord({
      deviceId: 'POS-LEGACY-01',
      invoiceId: legacySaleId,
      number: '001-001-01-00001003',
      // no appliedPromotionCodes — the hash-safety contract: omitted key
    });
    delete (legacySale.invoice as unknown as Record<string, unknown>)
      .appliedPromotionCodes;

    const result = await invoicesService.syncBatch(tenantAId, [legacySale]);

    expect(result.results?.[0]?.status).toBe('ACCEPTED');
    const rows = await admin.query(
      `SELECT used_count FROM promotions WHERE tenant_id = $1`,
      [tenantAId],
    );
    const counts = rows.map((r) => Number(r.used_count)).sort((a, b) => a - b);
    // bearer = 5 (one redemption from test 1), customer = 4 (untouched).
    expect(counts).toEqual([
      BEARER_SEED_USED_COUNT,
      BEARER_SEED_USED_COUNT + 1,
    ]);
  });
});
