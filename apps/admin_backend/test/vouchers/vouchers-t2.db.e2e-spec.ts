import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { redeemThrottlers } from '../../src/modules/vouchers/security/redeem-throttle.config';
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
import {
  VoucherTemplate,
  VoucherValueType,
} from '../../src/modules/vouchers/entities/voucher-template.entity';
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
import { VOUCHER_CODE_ALPHABET } from '../../src/modules/vouchers/services/voucher-codes';

/**
 * Issue #924 (T2, S6/S8/S19/S25) — template CRUD + batch issuance over the
 * REAL backend: real HTTP (VouchersController + production ValidationPipe +
 * real Auth/Roles/Capabilities guards + real EntitlementsService), real
 * migration-built PostgreSQL schema (1812200000000-CreateVouchers +
 * 1812300000000-EnforceVouchersRls), real NOSUPERUSER NOBYPASSRLS runtime
 * role whose every query is RLS-evaluated.
 *
 * Proven here through real HTTP and real SQL assertions:
 * 1. template CRUD: create → list → patch → deactivate (DELETE is
 *    is_active=false, never a row removal), and the validation rejects:
 *    percentage value > 100, value <= 0, min_purchase < 0, and a template
 *    without ANY validity policy (S6);
 * 2. batch issuance with prefix → N unique opaque codes: the formatted
 *    response round-trips to the STORED normalized code (no separators), the
 *    random body is over the ambiguity-free alphabet (D4), every voucher of
 *    the batch shares ONE batch_id, and `expires_at` is resolved AT ISSUANCE
 *    for BOTH policies — absolute (valid_until) and relative (validity_days),
 *    plus the earlier-of-both case (S8/S19);
 * 3. ONE ISSUED ledger row per emitted voucher with the authenticated
 *    principal as actor and the terminal when provided (S25/S9);
 * 4. issue rejects: quantity outside 1..500, malformed prefixes, unknown
 *    template (404) and inactive template (400);
 * 5. guards: 401 without token, RolesGuard 403 for CASHIER writes (but 200
 *    reads), CapabilitiesGuard 403 for a tenant without the `promotions`
 *    capability (D7);
 * 6. RLS isolation: tenant B never sees tenant A's templates (a same-name
 *    probe rules out name leaks), gets 404 on A's template id, cannot issue
 *    against it, and no rows appear for either tenant.
 *
 * Harness shape copied from
 * test/promotions/void-admin-quota-1136.db.e2e-spec.ts.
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

const ACTOR_SUB = 'vouchers-t2-owner-user';

describe('vouchers engine T2: template CRUD + batch issue (issue #924, real PostgreSQL + real HTTP)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let jwtService: JwtService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const tenantCId = randomUUID(); // No PRO subscription → capability 403.

  // Same-name probe across tenants (no unique on name across tenants).
  const SHARED_TEMPLATE_NAME = 'Cupón de evento 924';

  let templateAId = '';
  let templateBId = '';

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
      patch: (url: string) =>
        request(app.getHttpServer())
          .patch(url)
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
    role: UserRole = UserRole.OWNER,
  ): Promise<{
    status: number;
    body: Record<string, unknown>;
  }> {
    const res = await auth(tenant, role).post('/vouchers/templates').send(body);
    return { status: res.status, body: res.body as Record<string, unknown> };
  }

  async function issue(
    tenant: string,
    body: Record<string, unknown>,
    role: UserRole = UserRole.OWNER,
  ): Promise<{
    status: number;
    body: {
      batch_id?: string;
      template_id?: string;
      count?: number;
      vouchers?: Array<{ id: string; code: string; expires_at: string | null }>;
      message?: string;
    };
  }> {
    const res = await auth(tenant, role).post('/vouchers/issue').send(body);
    return {
      status: res.status,
      body: res.body as {
        batch_id?: string;
        template_id?: string;
        count?: number;
        vouchers?: Array<{
          id: string;
          code: string;
          expires_at: string | null;
        }>;
        message?: string;
      },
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
        'Vouchers T2 Tenant A',
        normalizeTenantSlug(`vouchers-t2-a-${fixture.schema}`),
        tenantBId,
        'Vouchers T2 Tenant B',
        normalizeTenantSlug(`vouchers-t2-b-${fixture.schema}`),
        tenantCId,
        'Vouchers T2 Tenant C',
        normalizeTenantSlug(`vouchers-t2-c-${fixture.schema}`),
      ],
    );
    // PRO plan subscriptions for A and B: the real EntitlementsService
    // resolves `promotions` for the CapabilitiesGuard against the
    // migration-seeded plan_capability rows. C gets none → 403.
    await admin.query(
      `INSERT INTO tenant_subscription
         (tenant_id, plan_code, status, starts_at, ends_at, add_ons, support_tier)
       VALUES ($1, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard'),
              ($2, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard')`,
      [tenantAId, tenantBId],
    );
    // Same-name template for tenant B (RLS name-leak probe).
    templateBId = (
      await admin.query(
        `INSERT INTO voucher_templates
           (tenant_id, name, value_type, value, validity_days)
         VALUES ($1, $2, 'PERCENTAGE_DISCOUNT', 10, 30) RETURNING id`,
        [tenantBId, SHARED_TEMPLATE_NAME],
      )
    )[0].id;

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        // T3 added a throttled route to VouchersController; harnesses
        // compiling real modules with throttled routes must register the
        // named throttlers those routes resolve (issue #896 pattern).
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
  });

  afterAll(async () => {
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  // ------------------------------------------------------------------
  // Template CRUD (S6)
  // ------------------------------------------------------------------

  describe('template CRUD', () => {
    it('creates a template (201) with the configured policy and lists only its own tenant rows', async () => {
      const validUntil = new Date(Date.now() + 7 * 86400000).toISOString();
      const created = await createTemplate(tenantAId, {
        name: SHARED_TEMPLATE_NAME,
        value_type: VoucherValueType.PERCENTAGE_DISCOUNT,
        value: 10,
        min_purchase: 100,
        valid_until: validUntil,
      });
      expect(created.status).toBe(201);
      expect(created.body['name']).toBe(SHARED_TEMPLATE_NAME);
      expect(created.body['value']).toBe(10);
      expect(created.body['min_purchase']).toBe(100);
      expect(created.body['is_active']).toBe(true);
      expect(created.body['usage_policy']).toBe('single_use');
      templateAId = created.body['id'] as string;

      const listedA = await auth(tenantAId).get('/vouchers/templates');
      expect(listedA.status).toBe(200);
      const namesA = (listedA.body as Array<Record<string, unknown>>).map(
        (row) => row['name'],
      );
      expect(namesA).toEqual([SHARED_TEMPLATE_NAME]);
      expect(
        (listedA.body as Array<Record<string, unknown>>).map(
          (row) => row['id'],
        ),
      ).toEqual([templateAId]);
    });

    it('rejects invalid templates with 400: percentage > 100, value <= 0, negative min_purchase, and no validity policy at all', async () => {
      const over100 = await createTemplate(tenantAId, {
        name: '150% no puede ser',
        value_type: VoucherValueType.PERCENTAGE_DISCOUNT,
        value: 150,
        validity_days: 30,
      });
      expect(over100.status).toBe(400);

      const zeroValue = await createTemplate(tenantAId, {
        name: 'Vale de 0',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 0,
        validity_days: 30,
      });
      expect(zeroValue.status).toBe(400);

      const negativeMin = await createTemplate(tenantAId, {
        name: 'Mínimo negativo',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 50,
        min_purchase: -1,
        validity_days: 30,
      });
      expect(negativeMin.status).toBe(400);

      const noPolicy = await createTemplate(tenantAId, {
        name: 'Sin vigencia',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 50,
      });
      expect(noPolicy.status).toBe(400);
      expect(JSON.stringify(noPolicy.body)).toContain('validity policy');

      // Nothing was persisted by the rejected creations.
      const count = (
        await admin.query(
          `SELECT count(*)::int AS n FROM voucher_templates WHERE tenant_id = $1`,
          [tenantAId],
        )
      )[0].n;
      expect(count).toBe(1); // only the successful create above

      // A FIXED_DISCOUNT value above 100 is legitimate money, not a
      // percentage: it must be accepted.
      const fixedOver100 = await createTemplate(tenantAId, {
        name: 'C50 fijos',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 101,
        validity_days: 30,
      });
      expect(fixedOver100.status).toBe(201);
    });

    it('patches a template and enforces the effective rules on merge (400 when the PATCH leaves a percentage over 100)', async () => {
      const patched = await auth(tenantAId)
        .patch(`/vouchers/templates/${templateAId}`)
        .send({ value: 15 });
      expect(patched.status).toBe(200);
      expect((patched.body as Record<string, unknown>)['value']).toBe(15);

      const invalid = await auth(tenantAId)
        .patch(`/vouchers/templates/${templateAId}`)
        .send({ value: 120 });
      expect(invalid.status).toBe(400);

      // The rejected PATCH left the stored value untouched.
      const stored = (
        await admin.query(
          `SELECT value::float AS value FROM voucher_templates WHERE id = $1`,
          [templateAId],
        )
      )[0];
      expect(stored.value).toBe(15);
    });

    it('deletes by DEACTIVATION: is_active=false, the row stays, and issuing against it is a 400', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón a desactivar',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 25,
        validity_days: 30,
      });
      expect(created.status).toBe(201);
      const id = created.body['id'] as string;

      const removed = await auth(tenantAId).delete(`/vouchers/templates/${id}`);
      expect(removed.status).toBe(200);
      expect((removed.body as Record<string, unknown>)['success']).toBe(true);

      const stored = (
        await admin.query(
          `SELECT is_active FROM voucher_templates WHERE id = $1`,
          [id],
        )
      )[0];
      expect(stored.is_active).toBe(false); // never a row removal

      const issueRes = await issue(tenantAId, { template_id: id, quantity: 1 });
      expect(issueRes.status).toBe(400);
      expect(String(issueRes.body['message'])).toContain('not active');
    });
  });

  // ------------------------------------------------------------------
  // Batch issuance (S8/S19, D4)
  // ------------------------------------------------------------------

  describe('POST /vouchers/issue', () => {
    it('issues N codes with a prefix: unique, alphabet body, normalized store vs formatted response, shared batch_id, relative expiry', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón relativo 30 días',
        value_type: VoucherValueType.PERCENTAGE_DISCOUNT,
        value: 5,
        validity_days: 30,
      });
      expect(created.status).toBe(201);
      const templateId = created.body['id'] as string;

      const before = Date.now();
      const res = await issue(tenantAId, {
        template_id: templateId,
        quantity: 3,
        prefix: 'EVE',
        terminal_id: 'POS-T2-01',
      });
      expect(res.status).toBe(201);

      const issuedBefore = before + 30 * 86400000;
      const issuedAfter = Date.now() + 30 * 86400000;
      expect(res.body.batch_id).toBeTruthy();
      expect(res.body.template_id).toBe(templateId);
      expect(res.body.count).toBe(3);
      expect(res.body.vouchers).toHaveLength(3);

      const codes = res.body.vouchers.map((v) => v.code);
      expect(new Set(codes).size).toBe(3); // unique
      for (const formatted of codes) {
        // Presentation form: uppercase groups joined by dashes, no other
        // separators (D4).
        expect(formatted).toMatch(/^[A-Z0-9]+(-[A-Z0-9]+)+$/);
        const stored = formatted.replace(/-/g, '');
        // 3-char prefix + 10-char body, stored without separators.
        expect(stored).toHaveLength(13);
        expect(stored.slice(0, 3)).toBe('EVE');
        for (const char of stored.slice(3)) {
          expect(VOUCHER_CODE_ALPHABET).toContain(char);
        }
        // The response row's id/expires pair up with the stored voucher.
        const row: { code: string; expires_at: string } = (
          await admin.query(
            `SELECT code, expires_at FROM vouchers WHERE id = $1`,
            [res.body.vouchers.find((v) => v.code === formatted).id],
          )
        )[0];
        expect(row.code).toBe(stored); // normalized store, no separators
        const expiresMs = new Date(row.expires_at).getTime();
        expect(expiresMs).toBeGreaterThanOrEqual(issuedBefore - 60000);
        expect(expiresMs).toBeLessThanOrEqual(issuedAfter + 60000);
        expect(
          new Date(
            res.body.vouchers.find((v) => v.code === formatted).expires_at,
          ).getTime(),
        ).toBe(expiresMs);
      }
    });

    it('resolves expires_at from the ABSOLUTE policy (valid_until) exactly', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón absoluto',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 50,
        valid_until: new Date(Date.now() + 7 * 86400000).toISOString(),
      });
      expect(created.status).toBe(201);
      const templateId = created.body['id'] as string;

      const res = await issue(tenantAId, {
        template_id: templateId,
        quantity: 2,
      });
      expect(res.status).toBe(201);
      expect(res.body.count).toBe(2);
      const expectedMs = new Date(
        created.body['valid_until'] as string,
      ).getTime();
      for (const voucher of res.body.vouchers) {
        expect(
          Math.abs(new Date(voucher.expires_at).getTime() - expectedMs),
        ).toBeLessThan(1000);
      }
    });

    it('resolves expires_at to the EARLIER of both policies when the template defines valid_until AND validity_days', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón doble política',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 20,
        valid_until: new Date(Date.now() + 2 * 86400000).toISOString(),
        validity_days: 365,
      });
      expect(created.status).toBe(201);
      const templateId = created.body['id'] as string;

      const res = await issue(tenantAId, {
        template_id: templateId,
        quantity: 1,
      });
      expect(res.status).toBe(201);
      const expectedMs = new Date(
        created.body['valid_until'] as string,
      ).getTime();
      const actualMs = new Date(res.body.vouchers[0].expires_at).getTime();
      expect(Math.abs(actualMs - expectedMs)).toBeLessThan(1000);
      expect(actualMs).toBeLessThan(Date.now() + 365 * 86400000);
    });

    it('writes ONE ISSUED ledger row per emitted voucher with the authenticated actor and terminal (S25)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón con ledger',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 10,
        validity_days: 15,
      });
      const templateId = created.body['id'] as string;

      const res = await issue(tenantAId, {
        template_id: templateId,
        quantity: 2,
        terminal_id: 'POS-T2-LEDGER',
      });
      expect(res.status).toBe(201);
      const batchId = res.body.batch_id;

      const rows = await admin.query(
        `SELECT t.type, t.actor_type, t.actor_id, t.terminal_id, v.batch_id, v.status, v.source
           FROM voucher_transactions t
           JOIN vouchers v ON v.id = t.voucher_id AND v.tenant_id = t.tenant_id
          WHERE v.batch_id = $1`,
        [batchId],
      );

      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.type).toBe('ISSUED');
        expect(row.actor_type).toBe('USER');
        expect(row.actor_id).toBe(ACTOR_SUB);
        expect(row.terminal_id).toBe('POS-T2-LEDGER');
        expect(row.batch_id).toBe(batchId);
        expect(row.status).toBe('ACTIVE');
        expect(row.source).toBe('BATCH');
      }
      // Every ISSUED row of this batch is attributable to this actor, and
      // the batch's ledger carries EXACTLY one row per emitted voucher.
      const ledgerCount = (
        await admin.query(
          `SELECT count(*)::int AS n FROM voucher_transactions t
             JOIN vouchers v ON v.id = t.voucher_id AND v.tenant_id = t.tenant_id
            WHERE v.batch_id = $1 AND t.type = 'ISSUED' AND t.actor_id = $2`,
          [batchId, ACTOR_SUB],
        )
      )[0].n;
      expect(ledgerCount).toBe(2);
    });

    it('rejects quantity outside 1..500 and malformed prefixes with 400, persisting nothing', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón de rechazos',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 10,
        validity_days: 5,
      });
      const templateId = created.body['id'] as string;
      const before = (
        await admin.query(
          `SELECT count(*)::int AS n FROM vouchers WHERE tenant_id = $1`,
          [tenantAId],
        )
      )[0].n;

      expect(
        (await issue(tenantAId, { template_id: templateId, quantity: 0 }))
          .status,
      ).toBe(400);
      expect(
        (await issue(tenantAId, { template_id: templateId, quantity: 501 }))
          .status,
      ).toBe(400);
      expect(
        (
          await issue(tenantAId, {
            template_id: templateId,
            quantity: 1,
            prefix: 'eve',
          })
        ).status,
      ).toBe(400);

      // 8 chars of [A-Z0-9] is exactly the allowed maximum: accepted.
      const maxPrefix = await issue(tenantAId, {
        template_id: templateId,
        quantity: 1,
        prefix: 'EVE924AB',
      });
      expect(maxPrefix.status).toBe(201);
      expect(maxPrefix.body.vouchers[0].code.startsWith('EVE924AB-')).toBe(
        true,
      );

      const tooLong = await issue(tenantAId, {
        template_id: templateId,
        quantity: 1,
        prefix: 'EVE924ABC',
      });
      expect(tooLong.status).toBe(400); // ...9 is not

      expect(
        (
          await issue(tenantAId, {
            template_id: templateId,
            quantity: 1,
            prefix: 'EV-E',
          })
        ).status,
      ).toBe(400);

      const after = (
        await admin.query(
          `SELECT count(*)::int AS n FROM vouchers WHERE tenant_id = $1`,
          [tenantAId],
        )
      )[0].n;
      // ONLY the max-prefix batch was persisted; every rejected request
      // (bad quantity, lowercase, too long, embedded dash) left no rows.
      expect(after).toBe(before + 1);
    });

    it('rejects an unknown template with 404 and no effects', async () => {
      const res = await issue(tenantAId, {
        template_id: randomUUID(),
        quantity: 1,
      });
      expect(res.status).toBe(404);
    });
  });

  // ------------------------------------------------------------------
  // Guards (D7)
  // ------------------------------------------------------------------

  describe('guards: auth, roles and capability', () => {
    it('rejects an unauthenticated request with 401', async () => {
      const res = await request(app.getHttpServer()).get('/vouchers/templates');
      expect(res.status).toBe(401);
    });

    it('opens reads to CASHIER but blocks CASHIER writes with 403', async () => {
      const read = await auth(tenantAId, UserRole.CASHIER).get(
        '/vouchers/templates',
      );
      expect(read.status).toBe(200);

      const write = await createTemplate(
        tenantAId,
        {
          name: 'Cajero no puede',
          value_type: VoucherValueType.FIXED_DISCOUNT,
          value: 10,
          validity_days: 30,
        },
        UserRole.CASHIER,
      );
      expect(write.status).toBe(403);

      const issueRes = await issue(
        tenantAId,
        { template_id: templateAId, quantity: 1 },
        UserRole.CASHIER,
      );
      expect(issueRes.status).toBe(403);
    });

    it('blocks a tenant without the promotions capability with 403 (CapabilitiesGuard)', async () => {
      const write = await createTemplate(tenantCId, {
        name: 'Tenant sin plan',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 10,
        validity_days: 30,
      });
      expect(write.status).toBe(403);

      const read = await auth(tenantCId).get('/vouchers/templates');
      expect(read.status).toBe(403);
    });
  });

  // ------------------------------------------------------------------
  // RLS multi-tenant isolation
  // ------------------------------------------------------------------

  describe('RLS multi-tenant isolation', () => {
    it('never shows tenant B the same-named template of tenant A, and a foreign id is a 404', async () => {
      const listedB = await auth(tenantBId).get('/vouchers/templates');
      expect(listedB.status).toBe(200);
      const rows = listedB.body as Array<Record<string, unknown>>;
      expect(rows).toHaveLength(1);
      expect(rows[0]['id']).toBe(templateBId);
      expect(rows[0]['tenant_id']).toBe(tenantBId);

      const foreign = await auth(tenantBId).get(
        `/vouchers/templates/${templateAId}`,
      );
      expect(foreign.status).toBe(404);
    });

    it('prevents tenant B from issuing against tenant A’s template and writes nothing anywhere', async () => {
      const vouchersBefore = (
        await admin.query(`SELECT count(*)::int AS n FROM vouchers`)
      )[0].n;
      const ledgerBefore = (
        await admin.query(`SELECT count(*)::int AS n FROM voucher_transactions`)
      )[0].n;

      const res = await issue(tenantBId, {
        template_id: templateAId,
        quantity: 5,
      });
      expect(res.status).toBe(404);

      const vouchersAfter = (
        await admin.query(`SELECT count(*)::int AS n FROM vouchers`)
      )[0].n;
      const ledgerAfter = (
        await admin.query(`SELECT count(*)::int AS n FROM voucher_transactions`)
      )[0].n;
      expect(vouchersAfter).toBe(vouchersBefore);
      expect(ledgerAfter).toBe(ledgerBefore);
    });

    it('keeps per-tenant code uniqueness: the same code may exist in two tenants without colliding', async () => {
      // Two tenants seeded (through the superuser) with the IDENTICAL stored
      // code: the unique index is (tenant_id, code), never code alone.
      await admin.query(
        `INSERT INTO vouchers (tenant_id, template_id, code, source, expires_at)
         VALUES ($1, $2, 'EVEPROBEAAAA', 'BATCH', now() + interval '30 days'),
                ($3, $4, 'EVEPROBEAAAA', 'BATCH', now() + interval '30 days')`,
        [tenantAId, templateAId, tenantBId, templateBId],
      );
      const shared = await admin.query(
        `SELECT tenant_id, count(*)::int AS n FROM vouchers
          WHERE code = 'EVEPROBEAAAA' GROUP BY tenant_id`,
      );
      expect(shared).toHaveLength(2);
      const sharedByTenant = new Map<string, number>();
      for (const row of shared as Array<{ tenant_id: string; n: number }>) {
        sharedByTenant.set(row.tenant_id, row.n);
      }
      expect(sharedByTenant.get(tenantAId)).toBe(1);
      expect(sharedByTenant.get(tenantBId)).toBe(1);
    });
  });
});
