import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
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
import { VoucherTemplate } from '../../src/modules/vouchers/entities/voucher-template.entity';
import { Voucher } from '../../src/modules/vouchers/entities/voucher.entity';
import { VoucherTransaction } from '../../src/modules/vouchers/entities/voucher-transaction.entity';
import { VouchersController } from '../../src/modules/vouchers/controllers/vouchers.controller';
import { VouchersService } from '../../src/modules/vouchers/services/vouchers.service';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { CapabilitiesGuard } from '../../src/modules/entitlements/guards/capabilities.guard';
import { EntitlementsService } from '../../src/modules/entitlements/entitlements.service';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { JWT_TOKEN_TYPES } from '../../src/modules/identity/security/jwt-token.types';
import { createIdentityJwtConfigProvider } from '../support/identity-jwt-test.fixture';
import { redeemThrottlers } from '../../src/modules/vouchers/security/redeem-throttle.config';

/**
 * Issue #924 (T6, S25/S26) — the dashboard's READ endpoints over the REAL
 * backend: real HTTP (VouchersController + production ValidationPipe + real
 * Auth/Roles/Capabilities guards + real EntitlementsService), real
 * migration-built PostgreSQL schema (1812200000000-CreateVouchers +
 * 1812300000000-EnforceVouchersRls) and the real NOSUPERUSER NOBYPASSRLS
 * runtime role so every HTTP query is RLS-evaluated.
 *
 * Harness shape copied from test/vouchers/vouchers-t3.db.e2e-spec.ts.
 *
 * Proven here through real HTTP over vouchers driven through the REAL
 * lifecycle endpoints (issue / redeem / confirm / void):
 * 1. GET /vouchers/templates lists active AND inactive templates;
 * 2. GET /vouchers lists issued vouchers with limit/offset pagination and
 *    filters by batch_id, template_id and status in any combination
 *    (S26's "lista de canjes"), returning id, formatted code, template_id,
 *    batch_id, status, expires_at, issued_at and the redeemed_at/invoice/
 *    terminal when present;
 * 3. GET /vouchers/batches computes per-batch metrics (issued / redeemed /
 *    expired / void / reserved) from REAL lifecycle transitions, with the
 *    campaign prefix derived from the stored codes ('EVE' when every code
 *    of the batch shares it, null when the batch has no prefix);
 * 4. GET /vouchers/:id/transactions returns the voucher's ledger rows in
 *    chronological order with actor/terminal/invoice/metadata (S25);
 * 5. guards: 401 without token, 403 for a tenant without the `promotions`
 *    capability, and CASHIER reads 200 (D7: reads OWNER/MANAGER/CASHIER);
 * 6. RLS isolation: a foreign tenant gets 404 on another tenant's voucher
 *    ledger, and empty lists for the list/batches endpoints.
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
  VoucherTemplate,
  Voucher,
  VoucherTransaction,
];

const ACTOR_SUB = 'vouchers-t6-owner-user';

describe('vouchers engine T6: dashboard reads (issue #924, real PostgreSQL + real HTTP)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let jwtService: JwtService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  // No PRO subscription → the CapabilitiesGuard answers 403.
  const tenantCId = randomUUID();

  let eventTemplateId = ''; // "Cupón de evento" (prefixed batches 1 and 3)
  let noPrefixTemplateId = ''; // already-expired template (batch 2)
  let batch1Id = '';
  let batch2Id = '';
  let batch3Id = '';

  // Lifecycle outcomes inside batch1 (4 vouchers, prefix 'EVE'):
  let redeemedVoucherId = '';
  let reservedVoucherId = '';
  let voidedVoucherId = '';
  let activeVoucherId = '';
  // Batch2 (2 vouchers, no prefix): one lazily EXPIRED via redeem.
  let expiredVoucherId = '';
  let activeNoPrefixVoucherId = '';
  // Tenant B's own voucher (its ledger read must work through its binding).
  let tenantBVoucherId = '';

  const INVOICE_ID = randomUUID();

  interface VoucherItem {
    id: string;
    code: string;
    template_id: string;
    batch_id: string | null;
    status: string;
    expires_at: string | null;
    issued_at: string;
    redeemed_at: string | null;
    redeemed_invoice_id: string | null;
    redeemed_terminal_id: string | null;
  }

  function createToken(
    tenant: string,
    role: UserRole = UserRole.OWNER,
  ): string {
    return jwtService.sign(
      {
        sub: ACTOR_SUB,
        email: 'owner-vouchers924@test.local',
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

  const auth = (tenant: string, role: UserRole = UserRole.OWNER) => {
    const authorization = `Bearer ${createToken(tenant, role)}`;
    return {
      get: (url: string) =>
        request(app.getHttpServer())
          .get(url)
          .set('Authorization', authorization),
      post: (url: string) =>
        request(app.getHttpServer())
          .post(url)
          .set('Authorization', authorization),
      delete: (url: string) =>
        request(app.getHttpServer())
          .delete(url)
          .set('Authorization', authorization),
    };
  };

  async function createTemplate(
    tenant: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const res = await auth(tenant).post('/vouchers/templates').send(body);
    expect(res.status).toBe(201);
    return res.body as Record<string, unknown>;
  }

  async function issue(
    tenant: string,
    body: Record<string, unknown>,
  ): Promise<{
    batch_id?: string;
    vouchers?: Array<{ id: string; code: string; expires_at: string | null }>;
  }> {
    const res = await auth(tenant).post('/vouchers/issue').send(body);
    expect(res.status).toBe(201);
    return res.body as {
      batch_id?: string;
      vouchers?: Array<{ id: string; code: string; expires_at: string | null }>;
    };
  }

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'voucher_templates',
        'vouchers',
        'voucher_transactions',
        'tenant_subscription',
        'plan_capability',
      ],
    });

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
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6), ($7, $8, $9)`,
      [
        tenantAId,
        'Vouchers T6 Tenant A',
        normalizeTenantSlug(`vouchers-t6-a-${fixture.schema}`),
        tenantBId,
        'Vouchers T6 Tenant B',
        normalizeTenantSlug(`vouchers-t6-b-${fixture.schema}`),
        tenantCId,
        'Vouchers T6 Tenant C',
        normalizeTenantSlug(`vouchers-t6-c-${fixture.schema}`),
      ],
    );
    // PRO subscriptions for A and B (the real EntitlementsService resolves
    // `promotions`); C gets none → CapabilitiesGuard 403.
    await admin.query(
      `INSERT INTO tenant_subscription
         (tenant_id, plan_code, status, starts_at, ends_at, add_ons, support_tier)
       VALUES ($1, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard'),
              ($2, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard')`,
      [tenantAId, tenantBId],
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        // Real throttled routes resolve the named throttlers (issue #896).
        ThrottlerModule.forRoot(redeemThrottlers()),
        TypeOrmModule.forRoot({
          type: 'postgres',
          ...postgresConnection,
          // Production shape: the runtime role owns nothing and cannot
          // bypass RLS, so every vouchers HTTP access is RLS-evaluated.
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
          VoucherTemplate,
          Voucher,
          VoucherTransaction,
          PlanCapability,
          TenantSubscription,
          TenantEntitlementOverride,
          TenantEntitlementChangeHistory,
        ]),
      ],
      controllers: [VouchersController],
      providers: [
        VouchersService,
        AuthGuard,
        RolesGuard,
        CapabilitiesGuard,
        EntitlementsService,
        Reflector,
        JwtService,
        TenantInterceptor,
        createIdentityJwtConfigProvider(),
      ],
    }).compile();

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

    // ------------------------------------------------------------------
    // Seed the REAL lifecycle: templates → batches → transitions (HTTP).
    // ------------------------------------------------------------------

    const eventTemplate = await createTemplate(tenantAId, {
      name: 'Cupón de evento T6',
      value_type: 'PERCENTAGE_DISCOUNT',
      value: 10,
      validity_days: 30,
    });
    eventTemplateId = eventTemplate['id'] as string;

    // Already expired: its vouchers are issued with a past expires_at and
    // die LAZILY at the first redeem (S17).
    const noPrefixTemplate = await createTemplate(tenantAId, {
      name: 'Cupón vencido T6',
      value_type: 'FIXED_DISCOUNT',
      value: 50,
      valid_until: new Date(Date.now() - 86400000).toISOString(),
    });
    noPrefixTemplateId = noPrefixTemplate['id'] as string;

    // Batch 1 (prefix 'EVE'): 4 vouchers → REDEEMED / RESERVED / VOID / ACTIVE.
    const batch1 = await issue(tenantAId, {
      template_id: eventTemplateId,
      quantity: 4,
      prefix: 'EVE',
      terminal_id: 'POS-T6-01',
    });
    batch1Id = batch1.batch_id;
    redeemedVoucherId = batch1.vouchers[0].id;
    reservedVoucherId = batch1.vouchers[1].id;
    voidedVoucherId = batch1.vouchers[2].id;
    activeVoucherId = batch1.vouchers[3].id;

    // Batch 2 (no prefix): 2 vouchers → one lazily EXPIRED, one ACTIVE.
    const batch2 = await issue(tenantAId, {
      template_id: noPrefixTemplateId,
      quantity: 2,
    });
    batch2Id = batch2.batch_id;
    expiredVoucherId = batch2.vouchers[0].id;
    activeNoPrefixVoucherId = batch2.vouchers[1].id;

    // Batch 3 (prefix 'EVE', same template as batch 1): 2 ACTIVE vouchers.
    const batch3 = await issue(tenantAId, {
      template_id: eventTemplateId,
      quantity: 2,
      prefix: 'EVE',
    });
    batch3Id = batch3.batch_id;

    // Lifecycle transitions through the REAL endpoints.
    const redeem1 = await auth(tenantAId).post('/vouchers/redeem').send({
      code: batch1.vouchers[0].code,
      idempotency_key: 't6-confirm-1',
      terminal_id: 'POS-T6-01',
    });
    expect(redeem1.status).toBe(201);
    const confirm1 = await auth(tenantAId).post('/vouchers/confirm').send({
      voucher_id: redeemedVoucherId,
      invoice_id: INVOICE_ID,
      terminal_id: 'POS-T6-01',
    });
    expect(confirm1.status).toBe(201);

    const redeem2 = await auth(tenantAId).post('/vouchers/redeem').send({
      code: batch1.vouchers[1].code,
      idempotency_key: 't6-hold-2',
      terminal_id: 'POS-T6-02',
    });
    expect(redeem2.status).toBe(201);

    const voided = await auth(tenantAId)
      .post(`/vouchers/void/${voidedVoucherId}`)
      .send({ reason: 'Cupón dañado T6' });
    expect(voided.status).toBe(200); // @HttpCode(OK) on the existing route

    // Lazy expiry: an expired voucher's redeem is rejected with the uniform
    // message but COMMITS the EXPIRED transition + ledger row (S17/S22).
    const expiredRedeem = await auth(tenantAId).post('/vouchers/redeem').send({
      code: batch2.vouchers[0].code,
      idempotency_key: 't6-expired-1',
    });
    expect(expiredRedeem.status).toBe(400);

    // Tenant B issues its own voucher (its reads must work through RLS).
    const bTemplate = await createTemplate(tenantBId, {
      name: 'Cupón B T6',
      value_type: 'FIXED_DISCOUNT',
      value: 15,
      validity_days: 10,
    });
    const bIssued = await issue(tenantBId, {
      template_id: bTemplate['id'],
      quantity: 1,
    });
    tenantBVoucherId = bIssued.vouchers[0].id;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  // ------------------------------------------------------------------
  // GET /vouchers/templates (S26: active AND inactive)
  // ------------------------------------------------------------------

  describe('GET /vouchers/templates', () => {
    it('lists the tenant templates ordered by created_at desc, active and inactive alike', async () => {
      const res = await auth(tenantAId).get('/vouchers/templates');
      expect(res.status).toBe(200);
      const rows = res.body as Array<Record<string, unknown>>;
      // tNoPrefix was created after tEvent (beforeAll order) → newest first.
      const names = rows.map((row) => row['name']);
      expect(names.slice(0, 2)).toEqual([
        'Cupón vencido T6',
        'Cupón de evento T6',
      ]);
      expect(rows[0]['is_active']).toBe(true); // both are active so far
      expect(rows[1]['is_active']).toBe(true);
    });

    it('keeps a DEACTIVATED template in the list with is_active=false (never a row removal)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón desactivado T6',
        value_type: 'FIXED_DISCOUNT',
        value: 5,
        validity_days: 5,
      });
      const removed = await auth(tenantAId).delete(
        `/vouchers/templates/${created['id']}`,
      );
      expect(removed.status).toBe(200);

      const res = await auth(tenantAId).get('/vouchers/templates');
      expect(res.status).toBe(200);
      const rows = res.body as Array<Record<string, unknown>>;
      expect(rows[0]['id']).toBe(created['id']); // newest first
      expect(rows[0]['is_active']).toBe(false);
      expect(rows).toHaveLength(3);
    });
  });

  // ------------------------------------------------------------------
  // GET /vouchers (S26: lista de canjes with filters + pagination)
  // ------------------------------------------------------------------

  describe('GET /vouchers', () => {
    it('lists every issued voucher of the tenant most-recent-first with the full read shape', async () => {
      const res = await auth(tenantAId).get('/vouchers');
      expect(res.status).toBe(200);
      const body = res.body as {
        data: VoucherItem[];
        total: number;
      };
      expect(body.total).toBe(8); // 4 + 2 + 2, tenant A only
      expect(body.data).toHaveLength(8);

      // Ordering: batch 3 (last issued) first, batch 1 (first issued) last.
      const batchIdsInOrder = body.data
        .map((row) => row.batch_id)
        .filter((id, index, all) => id !== all[index - 1]);
      expect(batchIdsInOrder).toEqual([batch3Id, batch2Id, batch1Id]);

      // Read shape: formatted code round-trips to the stored code, the
      // template/batch/status/timestamps travel, and redeem details are
      // null for a non-REDEEMED voucher.
      const redeemedRow = body.data.find((row) => row.id === redeemedVoucherId);
      expect(redeemedRow).toBeTruthy();
      expect(redeemedRow.status).toBe('REDEEMED');
      expect(redeemedRow.code).toMatch(/^[A-Z0-9]+(-[A-Z0-9]+)+$/);
      expect(redeemedRow.template_id).toBe(eventTemplateId);
      expect(redeemedRow.batch_id).toBe(batch1Id);
      expect(redeemedRow.redeemed_at).toBeTruthy();
      expect(redeemedRow.redeemed_invoice_id).toBe(INVOICE_ID);
      expect(redeemedRow.redeemed_terminal_id).toBe('POS-T6-01');
      expect(redeemedRow.expires_at).toBeTruthy();
      expect(redeemedRow.issued_at).toBeTruthy();

      const activeRow = body.data.find((row) => row.id === activeVoucherId);
      expect(activeRow.status).toBe('ACTIVE');
      expect(activeRow.redeemed_at).toBeNull();
      expect(activeRow.redeemed_invoice_id).toBeNull();
      expect(activeRow.redeemed_terminal_id).toBeNull();
    });

    it('paginates with limit/offset over a stable most-recent-first order', async () => {
      const page1 = await auth(tenantAId).get('/vouchers?limit=3&offset=0');
      expect(page1.status).toBe(200);
      const body1 = page1.body as { data: VoucherItem[]; total: number };
      expect(body1.total).toBe(8);
      expect(body1.data).toHaveLength(3);

      const page2 = await auth(tenantAId).get('/vouchers?limit=3&offset=3');
      const body2 = page2.body as { data: VoucherItem[]; total: number };
      expect(body2.data).toHaveLength(3);
      expect(body2.total).toBe(8);

      const page3 = await auth(tenantAId).get('/vouchers?limit=3&offset=6');
      const body3 = page3.body as { data: VoucherItem[]; total: number };
      expect(body3.data).toHaveLength(2);

      // Pages tile the full list without overlap (stable ordering).
      const all = await auth(tenantAId).get('/vouchers');
      const allIds = (all.body as { data: VoucherItem[] }).data.map(
        (row) => row.id,
      );
      expect(
        [...body1.data, ...body2.data, ...body3.data].map((r) => r.id),
      ).toEqual(allIds);
    });

    it('filters by batch_id, template_id and status in any combination', async () => {
      const byBatch = await auth(tenantAId).get(
        `/vouchers?batch_id=${batch1Id}`,
      );
      expect(byBatch.status).toBe(200);
      const batchRows = (byBatch.body as { data: VoucherItem[] }).data;
      expect(batchRows).toHaveLength(4);
      for (const row of batchRows) {
        expect(row.batch_id).toBe(batch1Id);
      }

      const byTemplate = await auth(tenantAId).get(
        `/vouchers?template_id=${eventTemplateId}`,
      );
      expect(byTemplate.status).toBe(200);
      const templateRows = (byTemplate.body as { data: VoucherItem[] }).data;
      expect(templateRows).toHaveLength(6); // batch1 + batch3
      for (const row of templateRows) {
        expect(row.template_id).toBe(eventTemplateId);
      }

      const redeemed = await auth(tenantAId).get('/vouchers?status=REDEEMED');
      expect(redeemed.status).toBe(200);
      const redeemedRows = (redeemed.body as { data: VoucherItem[] }).data;
      expect(redeemedRows).toHaveLength(1);
      expect(redeemedRows[0].id).toBe(redeemedVoucherId);

      const combined = await auth(tenantAId).get(
        `/vouchers?template_id=${eventTemplateId}&status=ACTIVE`,
      );
      expect(combined.status).toBe(200);
      const combinedRows = (combined.body as { data: VoucherItem[] }).data;
      expect(combinedRows).toHaveLength(3); // batch1 active + batch3's 2
      for (const row of combinedRows) {
        expect(row.status).toBe('ACTIVE');
        expect(row.template_id).toBe(eventTemplateId);
      }

      // Every remaining lifecycle status is individually reachable.
      const reserved = await auth(tenantAId).get('/vouchers?status=RESERVED');
      expect(
        (reserved.body as { data: VoucherItem[] }).data.map((r) => r.id),
      ).toEqual([reservedVoucherId]);
      const voidRes = await auth(tenantAId).get('/vouchers?status=VOID');
      expect(
        (voidRes.body as { data: VoucherItem[] }).data.map((r) => r.id),
      ).toEqual([voidedVoucherId]);
      const expired = await auth(tenantAId).get('/vouchers?status=EXPIRED');
      expect(
        (expired.body as { data: VoucherItem[] }).data.map((r) => r.id),
      ).toEqual([expiredVoucherId]);
    });

    it('rejects malformed filters with 400 and writes nothing', async () => {
      const badStatus = await auth(tenantAId).get('/vouchers?status=BOGUS');
      expect(badStatus.status).toBe(400);

      const badBatch = await auth(tenantAId).get(
        '/vouchers?batch_id=not-a-uuid',
      );
      expect(badBatch.status).toBe(400);

      const badTemplate = await auth(tenantAId).get(
        '/vouchers?template_id=not-a-uuid',
      );
      expect(badTemplate.status).toBe(400);

      const badLimit = await auth(tenantAId).get('/vouchers?limit=0');
      expect(badLimit.status).toBe(400);

      const badOffset = await auth(tenantAId).get('/vouchers?offset=-1');
      expect(badOffset.status).toBe(400);
    });
  });

  // ------------------------------------------------------------------
  // GET /vouchers/batches (S26: métricas por lote + prefijo de campaña)
  // ------------------------------------------------------------------

  describe('GET /vouchers/batches', () => {
    it('reports per-batch metrics computed from the REAL lifecycle transitions, most recent batch first', async () => {
      const res = await auth(tenantAId).get('/vouchers/batches');
      expect(res.status).toBe(200);
      const rows = res.body as Array<Record<string, unknown>>;
      expect(rows).toHaveLength(3);

      // Most recent batch first (batch 3 was issued last).
      expect(rows.map((row) => row['batch_id'])).toEqual([
        batch3Id,
        batch2Id,
        batch1Id,
      ]);

      const batch1 = rows.find((row) => row['batch_id'] === batch1Id);
      expect(batch1).toBeTruthy();
      expect(batch1['template_id']).toBe(eventTemplateId);
      expect(batch1['template_name']).toBe('Cupón de evento T6');
      expect(batch1['issued_count']).toBe(4);
      expect(batch1['redeemed_count']).toBe(1);
      expect(batch1['expired_count']).toBe(0);
      expect(batch1['void_count']).toBe(1);
      expect(batch1['reserved_count']).toBe(1);
      // Every batch1 code carries the 'EVE' prefix → derivable.
      expect(batch1['campaign_prefix']).toBe('EVE');

      const batch2 = rows.find((row) => row['batch_id'] === batch2Id);
      expect(batch2['template_id']).toBe(noPrefixTemplateId);
      expect(batch2['template_name']).toBe('Cupón vencido T6');
      expect(batch2['issued_count']).toBe(2);
      expect(batch2['redeemed_count']).toBe(0);
      expect(batch2['expired_count']).toBe(1);
      expect(batch2['void_count']).toBe(0);
      expect(batch2['reserved_count']).toBe(0);
      // No campaign prefix in batch 2 → the field must be null, not ''.
      expect(batch2['campaign_prefix']).toBeNull();

      const batch3 = rows.find((row) => row['batch_id'] === batch3Id);
      expect(batch3['issued_count']).toBe(2);
      expect(batch3['redeemed_count']).toBe(0);
      expect(batch3['void_count']).toBe(0);
      expect(batch3['reserved_count']).toBe(0);
      expect(batch3['expired_count']).toBe(0);
      expect(batch3['campaign_prefix']).toBe('EVE');
    });

    it('filters by template_id and returns nothing for a template without batches', async () => {
      const res = await auth(tenantAId).get(
        `/vouchers/batches?template_id=${eventTemplateId}`,
      );
      expect(res.status).toBe(200);
      const rows = res.body as Array<Record<string, unknown>>;
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row['batch_id'])).toEqual([batch3Id, batch1Id]);

      const unknown = await auth(tenantAId).get(
        `/vouchers/batches?template_id=${randomUUID()}`,
      );
      expect(unknown.status).toBe(200);
      expect(unknown.body).toEqual([]);
    });

    it('rejects a malformed template_id with 400', async () => {
      const res = await auth(tenantAId).get(
        '/vouchers/batches?template_id=nope',
      );
      expect(res.status).toBe(400);
    });
  });

  // ------------------------------------------------------------------
  // GET /vouchers/:id/transactions (S25: ledger chronological)
  // ------------------------------------------------------------------

  describe('GET /vouchers/:id/transactions', () => {
    it('returns the redeemed voucher ledger in chronological order with actor, terminal, invoice and metadata', async () => {
      const res = await auth(tenantAId).get(
        `/vouchers/${redeemedVoucherId}/transactions`,
      );
      expect(res.status).toBe(200);
      const rows = res.body as Array<Record<string, unknown>>;
      expect(rows).toHaveLength(3);
      expect(rows.map((row) => row['type'])).toEqual([
        'ISSUED',
        'RESERVED',
        'REDEEMED',
      ]);

      // Chronological: created_at is non-decreasing.
      const timestamps = rows.map((row) =>
        new Date(row['created_at'] as string).getTime(),
      );
      expect([...timestamps].sort((a, b) => a - b)).toEqual(timestamps);

      expect(rows[0]['actor_type']).toBe('USER');
      expect(rows[0]['actor_id']).toBe(ACTOR_SUB);
      expect(rows[0]['terminal_id']).toBe('POS-T6-01');
      expect(rows[0]['invoice_id']).toBeNull();

      // The RESERVED row carries the idempotency key in its metadata (D5).
      expect(
        (rows[1]['metadata'] as Record<string, unknown>)['idempotency_key'],
      ).toBe('t6-confirm-1');
      expect(rows[1]['terminal_id']).toBe('POS-T6-01');

      // The REDEEMED row carries the consuming invoice (S20/S25).
      expect(rows[2]['invoice_id']).toBe(INVOICE_ID);
      expect(rows[2]['terminal_id']).toBe('POS-T6-01');
    });

    it('returns the VOID ledger row with its reason and the EXPIRED row for the lazily expired voucher', async () => {
      const voidRes = await auth(tenantAId).get(
        `/vouchers/${voidedVoucherId}/transactions`,
      );
      expect(voidRes.status).toBe(200);
      const voidRows = voidRes.body as Array<Record<string, unknown>>;
      expect(voidRows.map((row) => row['type'])).toEqual(['ISSUED', 'VOID']);
      expect(
        (voidRows[1]['metadata'] as Record<string, unknown>)['reason'],
      ).toBe('Cupón dañado T6');

      const expiredRes = await auth(tenantAId).get(
        `/vouchers/${expiredVoucherId}/transactions`,
      );
      expect(expiredRes.status).toBe(200);
      const expiredRows = expiredRes.body as Array<Record<string, unknown>>;
      expect(expiredRows.map((row) => row['type'])).toEqual([
        'ISSUED',
        'EXPIRED',
      ]);
      expect(expiredRows[1]['actor_id']).toBe(ACTOR_SUB);
    });

    it('answers 404 for an unknown voucher id and for another tenant’s voucher (RLS: indistinguishable)', async () => {
      const unknown = await auth(tenantAId).get(
        `/vouchers/${randomUUID()}/transactions`,
      );
      expect(unknown.status).toBe(404);

      // Tenant B reading tenant A's voucher id: exactly unknown under its
      // own binding — never a cross-tenant existence oracle.
      const foreign = await auth(tenantBId).get(
        `/vouchers/${redeemedVoucherId}/transactions`,
      );
      expect(foreign.status).toBe(404);

      // ...while B's OWN voucher ledger works through its binding.
      const own = await auth(tenantBId).get(
        `/vouchers/${tenantBVoucherId}/transactions`,
      );
      expect(own.status).toBe(200);
      const ownRows = own.body as Array<Record<string, unknown>>;
      expect(ownRows.map((row) => row['type'])).toEqual(['ISSUED']);
      expect(ownRows[0]['actor_id']).toBe(ACTOR_SUB);
    });
  });

  // ------------------------------------------------------------------
  // RLS multi-tenant isolation on the list endpoints
  // ------------------------------------------------------------------

  describe('RLS isolation on reads', () => {
    it('shows tenant B only its own rows: empty voucher/batch lists and no trace of tenant A', async () => {
      const vouchers = await auth(tenantBId).get('/vouchers');
      expect(vouchers.status).toBe(200);
      const vouchersBody = vouchers.body as {
        data: VoucherItem[];
        total: number;
      };
      expect(vouchersBody.total).toBe(1); // only B's own voucher
      expect(vouchersBody.data[0].id).toBe(tenantBVoucherId);

      const batches = await auth(tenantBId).get('/vouchers/batches');
      expect(batches.status).toBe(200);
      const batchRows = batches.body as Array<Record<string, unknown>>;
      expect(batchRows).toHaveLength(1);
      expect(batchRows[0]['template_name']).toBe('Cupón B T6');

      // Tenant A's ids never appear in B's lists, even probed directly.
      const probedBatch = await auth(tenantBId).get(
        `/vouchers?batch_id=${batch1Id}`,
      );
      expect(
        (probedBatch.body as { data: VoucherItem[]; total: number }).total,
      ).toBe(0);
    });

    it('never shows tenant A another tenant’s templates', async () => {
      const res = await auth(tenantAId).get('/vouchers/templates');
      const names = (res.body as Array<Record<string, unknown>>).map(
        (row) => row['name'],
      );
      expect(names).not.toContain('Cupón B T6');
    });
  });

  // ------------------------------------------------------------------
  // Guards (D7): 401 / 403 / CASHIER reads
  // ------------------------------------------------------------------

  describe('guards on the read endpoints', () => {
    it('rejects unauthenticated requests with 401', async () => {
      expect((await request(app.getHttpServer()).get('/vouchers')).status).toBe(
        401,
      );
      expect(
        (await request(app.getHttpServer()).get('/vouchers/batches')).status,
      ).toBe(401);
      expect(
        (
          await request(app.getHttpServer()).get(
            `/vouchers/${redeemedVoucherId}/transactions`,
          )
        ).status,
      ).toBe(401);
      expect(
        (await request(app.getHttpServer()).get('/vouchers/templates')).status,
      ).toBe(401);
    });

    it('blocks a tenant without the promotions capability with 403 on every read endpoint', async () => {
      expect((await auth(tenantCId).get('/vouchers')).status).toBe(403);
      expect((await auth(tenantCId).get('/vouchers/batches')).status).toBe(403);
      expect(
        (
          await auth(tenantCId).get(
            `/vouchers/${redeemedVoucherId}/transactions`,
          )
        ).status,
      ).toBe(403);
      expect((await auth(tenantCId).get('/vouchers/templates')).status).toBe(
        403,
      );
    });

    it('opens every read endpoint to CASHIER (reads OWNER/MANAGER/CASHIER, D7)', async () => {
      expect(
        (await auth(tenantAId, UserRole.CASHIER).get('/vouchers')).status,
      ).toBe(200);
      expect(
        (await auth(tenantAId, UserRole.CASHIER).get('/vouchers/batches'))
          .status,
      ).toBe(200);
      expect(
        (
          await auth(tenantAId, UserRole.CASHIER).get(
            `/vouchers/${redeemedVoucherId}/transactions`,
          )
        ).status,
      ).toBe(200);
      expect(
        (await auth(tenantAId, UserRole.CASHIER).get('/vouchers/templates'))
          .status,
      ).toBe(200);
    });
  });
});
