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
import {
  VoucherTemplate,
  VoucherValueType,
} from '../../src/modules/vouchers/entities/voucher-template.entity';
import { Voucher } from '../../src/modules/vouchers/entities/voucher.entity';
import { VoucherTransaction } from '../../src/modules/vouchers/entities/voucher-transaction.entity';
import { VouchersController } from '../../src/modules/vouchers/controllers/vouchers.controller';
import { VouchersService } from '../../src/modules/vouchers/services/vouchers.service';
import {
  VOUCHER_CODE_INVALID_MESSAGE,
  VOUCHER_REDEMPTION_HOLD_TTL_MS,
} from '../../src/modules/vouchers/services/vouchers.service';
import {
  redeemThrottlers,
  VOUCHER_REDEEM_PER_TENANT_LIMIT,
} from '../../src/modules/vouchers/security/redeem-throttle.config';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { CapabilitiesGuard } from '../../src/modules/entitlements/guards/capabilities.guard';
import { EntitlementsService } from '../../src/modules/entitlements/entitlements.service';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { JWT_TOKEN_TYPES } from '../../src/modules/identity/security/jwt-token.types';
import { createIdentityJwtConfigProvider } from '../support/identity-jwt-test.fixture';

/**
 * Issue #924 (T3, S10/S14/S15/S16/S17/S20/S21/S22/S25) — voucher redemption
 * over the REAL backend: real HTTP (VouchersController + production
 * ValidationPipe + real Auth/Roles/Capabilities guards + the REAL named
 * ThrottlerGuard), real migration-built PostgreSQL schema
 * (1812200000000-CreateVouchers + 1812300000000-EnforceVouchersRls), and a
 * real NOSUPERUSER NOBYPASSRLS runtime role whose every query is
 * RLS-evaluated.
 *
 * Proven here through real HTTP and real SQL assertions:
 * 1. redeem → the D5 two-step RESERVED hold: normalized code lookup (D4:
 *    dashes/spaces stripped, case-folded), lazy expiry at validation (S17),
 *    an atomic single-statement conditional UPDATE to RESERVED with
 *    reserved_until = now + TTL (named constant, 5 minutes default), and a
 *    RESERVED ledger row with the JWT actor + terminal (S10/S14/S25);
 * 2. the descriptor carries value_type, value, min_purchase, BOTH scope
 *    columns, expires_at and reserved_until — everything the POS needs to
 *    apply the discount through the promotions path (S10/S20);
 * 3. RACE (S21): two concurrent redeems of the same code → exactly ONE
 *    success, one uniform rejection, one RESERVED ledger row;
 * 4. expired voucher: lazily transitioned ACTIVE → EXPIRED with an EXPIRED
 *    ledger row and the SAME actionable uniform Spanish message as an
 *    unknown code (S17/S22/D8);
 * 5. elapsed hold: reserved_until < now returns the voucher to ACTIVE and it
 *    can be reserved again (a new RESERVED row; the stale one stays);
 * 6. idempotent replay: the same idempotency_key for the same voucher
 *    returns the SAME reservation result — no second transition, no second
 *    ledger row (D5);
 * 7. confirm → RESERVED → REDEEMED atomically with
 *    redeemed_at/redeemed_invoice_id/redeemed_terminal_id and a REDEEMED
 *    ledger row carrying actor/invoice/terminal (S20/S25); same invoice_id
 *    again is idempotent success; a different invoice or a non-RESERVED
 *    state (expired hold, VOID, EXPIRED) is a rejection;
 * 8. void (OWNER/MANAGER): ACTIVE or RESERVED → VOID with a VOID ledger row
 *    carrying the actor and the optional reason (S25);
 * 9. throttler (S16/D8): the named tenant-scoped throttler returns 429 when
 *    the per-tenant budget is exceeded;
 * 10. RLS isolation: tenant B cannot redeem, confirm or void tenant A's
 *     voucher — an unknown code under its own binding, with zero effects on
 *     A's rows.
 *
 * Harness shape copied from vouchers-t2.db.e2e-spec.ts.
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

const ACTOR_SUB = 'vouchers-t3-owner-user';

describe('vouchers engine T3: redeem / confirm / void (issue #924, real PostgreSQL + real HTTP)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let jwtService: JwtService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  // Dedicated tenant for #1179/#1180 follow-up tests so tenantAId stays well
  // below the 30-req/min per-tenant redeem throttler budget.
  const tenantCId = randomUUID();
  // Dedicated tenant for the throttler budget: buckets are keyed per tenant,
  // so exhausting D never interferes with A/B/C and vice versa.
  const tenantDId = randomUUID();

  let templateAId = '';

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
    };
  };

  interface RedeemBody {
    status: number;
    body: Record<string, unknown> & { message?: string };
  }

  async function redeem(
    tenant: string,
    body: Record<string, unknown>,
    role: UserRole = UserRole.OWNER,
  ): Promise<RedeemBody> {
    const res = await auth(tenant, role).post('/vouchers/redeem').send(body);
    return { status: res.status, body: res.body as RedeemBody['body'] };
  }

  async function confirmV(
    tenant: string,
    body: Record<string, unknown>,
    role: UserRole = UserRole.OWNER,
  ): Promise<RedeemBody> {
    const res = await auth(tenant, role).post('/vouchers/confirm').send(body);
    return { status: res.status, body: res.body as RedeemBody['body'] };
  }

  async function voidV(
    tenant: string,
    voucherId: string,
    body: Record<string, unknown> = {},
    role: UserRole = UserRole.OWNER,
  ): Promise<RedeemBody> {
    const res = await auth(tenant, role)
      .post(`/vouchers/void/${voucherId}`)
      .send(body);
    return { status: res.status, body: res.body as RedeemBody['body'] };
  }

  async function createTemplate(
    tenant: string,
    body: Record<string, unknown>,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await auth(tenant).post('/vouchers/templates').send(body);
    return { status: res.status, body: res.body as Record<string, unknown> };
  }

  async function issue(
    tenant: string,
    body: Record<string, unknown>,
  ): Promise<{
    status: number;
    body: {
      batch_id?: string;
      vouchers?: Array<{ id: string; code: string; expires_at: string | null }>;
      message?: string;
    };
  }> {
    const res = await auth(tenant).post('/vouchers/issue').send(body);
    return {
      status: res.status,
      body: res.body as {
        batch_id?: string;
        vouchers?: Array<{
          id: string;
          code: string;
          expires_at: string | null;
        }>;
        message?: string;
      },
    };
  }

  /** Issues one fresh voucher for the tenant and returns its id + codes. */
  async function issueOne(
    tenant: string,
    templateId: string,
    prefix?: string,
  ): Promise<{ id: string; formatted: string; stored: string }> {
    const res = await issue(tenant, {
      template_id: templateId,
      quantity: 1,
      ...(prefix ? { prefix } : {}),
    });
    expect(res.status).toBe(201);
    const formatted = res.body.vouchers[0].code;
    return {
      id: res.body.vouchers[0].id,
      formatted,
      stored: formatted.replace(/-/g, ''),
    };
  }

  /** Count of ledger rows of one type for a voucher (admin, RLS-free). */
  async function ledgerCount(voucherId: string, type: string): Promise<number> {
    const rows = await admin.query(
      `SELECT count(*)::int AS n FROM voucher_transactions
        WHERE voucher_id = $1 AND type = $2`,
      [voucherId, type],
    );
    return rows[0].n as number;
  }

  async function voucherRow(
    voucherId: string,
  ): Promise<Record<string, unknown>> {
    return (
      await admin.query(`SELECT * FROM vouchers WHERE id = $1`, [voucherId])
    )[0];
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
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6), ($7, $8, $9), ($10, $11, $12)`,
      [
        tenantAId,
        'Vouchers T3 Tenant A',
        normalizeTenantSlug(`vouchers-t3-a-${fixture.schema}`),
        tenantBId,
        'Vouchers T3 Tenant B',
        normalizeTenantSlug(`vouchers-t3-b-${fixture.schema}`),
        tenantCId,
        'Vouchers T3 Tenant C',
        normalizeTenantSlug(`vouchers-t3-c-${fixture.schema}`),
        tenantDId,
        'Vouchers T3 Tenant D',
        normalizeTenantSlug(`vouchers-t3-d-${fixture.schema}`),
      ],
    );
    // PRO plan subscriptions: the real EntitlementsService resolves
    // `promotions` for the CapabilitiesGuard against the migration-seeded
    // plan_capability rows.
    await admin.query(
      `INSERT INTO tenant_subscription
         (tenant_id, plan_code, status, starts_at, ends_at, add_ons, support_tier)
       VALUES ($1, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard'),
              ($2, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard'),
              ($3, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard'),
              ($4, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard')`,
      [tenantAId, tenantBId, tenantCId, tenantDId],
    );
    // Tenant B template (foreign-tenant probe target); its id is never read
    // — B's probes target A's ids through HTTP.
    await admin.query(
      `INSERT INTO voucher_templates
         (tenant_id, name, value_type, value, validity_days)
       VALUES ($1, 'Cupón T3 B', 'PERCENTAGE_DISCOUNT', 10, 30)`,
      [tenantBId],
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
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
        // Harnesses compiling real modules with throttled routes must
        // register the named throttlers those routes resolve.
        ThrottlerModule.forRoot(redeemThrottlers()),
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
  // POST /vouchers/redeem — RESERVED hold + descriptor (S10/S14/S17/S20)
  // ------------------------------------------------------------------

  describe('POST /vouchers/redeem', () => {
    it('reserves an ACTIVE voucher with a TTL hold and returns the full application descriptor', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 descriptor',
        value_type: VoucherValueType.PERCENTAGE_DISCOUNT,
        value: 15,
        min_purchase: 200,
        product_scope: ['prod-1', 'prod-2'],
        category_scope: ['bebidas'],
        validity_days: 30,
      });
      expect(created.status).toBe(201);
      templateAId = created.body['id'] as string;
      const { id, formatted, stored } = await issueOne(tenantAId, templateAId);

      const before = Date.now();
      const res = await redeem(tenantAId, {
        code: formatted,
        idempotency_key: 'redeem-descriptor-924',
        terminal_id: 'POS-T3-01',
      });
      expect(res.status).toBe(201);
      expect(res.body['message']).toBeUndefined();

      // Descriptor (S10/S20): everything the POS needs to apply the discount
      // through the promotions path.
      expect(res.body['voucher_id']).toBe(id);
      expect(res.body['code']).toBe(formatted); // presentation form
      expect(res.body['status']).toBe('RESERVED');
      expect(res.body['value_type']).toBe(VoucherValueType.PERCENTAGE_DISCOUNT);
      expect(res.body['value']).toBe(15);
      expect(res.body['min_purchase']).toBe(200);
      expect(res.body['product_scope']).toEqual(['prod-1', 'prod-2']);
      expect(res.body['category_scope']).toEqual(['bebidas']);

      // reserved_until ≈ now + TTL (named constant, 5 minutes default).
      const reservedUntilMs = new Date(
        res.body['reserved_until'] as string,
      ).getTime();
      expect(VOUCHER_REDEMPTION_HOLD_TTL_MS).toBe(5 * 60 * 1000);
      expect(reservedUntilMs).toBeGreaterThanOrEqual(
        before + VOUCHER_REDEMPTION_HOLD_TTL_MS - 5000,
      );
      expect(reservedUntilMs).toBeLessThanOrEqual(
        Date.now() + VOUCHER_REDEMPTION_HOLD_TTL_MS + 5000,
      );

      // The stored row: RESERVED with the hold timestamps.
      const row = await voucherRow(id);
      expect(row['status']).toBe('RESERVED');
      expect(row['code']).toBe(stored);
      expect(new Date(row['reserved_until'] as string).getTime()).toBe(
        reservedUntilMs,
      );
      expect(row['reserved_at']).not.toBeNull();

      // EXACTLY one RESERVED ledger row with the JWT actor + terminal (S25).
      expect(await ledgerCount(id, 'RESERVED')).toBe(1);
      const ledger = await admin.query(
        `SELECT actor_type, actor_id, terminal_id FROM voucher_transactions
          WHERE voucher_id = $1 AND type = 'RESERVED'`,
        [id],
      );
      expect(ledger).toHaveLength(1);
      expect(ledger[0]['actor_type']).toBe('USER');
      expect(ledger[0]['actor_id']).toBe(ACTOR_SUB);
      expect(ledger[0]['terminal_id']).toBe('POS-T3-01');
    });

    it('normalizes the incoming code (uppercase, dashes/spaces stripped) before lookup (D4)', async () => {
      const template = await createTemplate(tenantAId, {
        name: 'Cupón T3 normalización',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 50,
        validity_days: 7,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        template.body['id'] as string,
        'EVE',
      );
      // Lowercase + spaces instead of dashes: must resolve to the same code.
      const res = await redeem(tenantAId, {
        code: formatted.replace(/-/g, ' ').toLowerCase(),
        idempotency_key: 'redeem-normalized-924',
      });
      expect(res.status).toBe(201);
      expect(res.body['voucher_id']).toBe(id);
    });

    it('rejects an unknown code with the uniform Spanish message and writes nothing (D8)', async () => {
      const before = await admin.query(
        `SELECT count(*)::int AS n FROM voucher_transactions`,
      );
      const res = await redeem(tenantAId, {
        code: 'ZZZZZZZZZZ',
        idempotency_key: 'redeem-unknown-924',
      });
      expect(res.status).toBe(400);
      expect(String(res.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);

      const after = await admin.query(
        `SELECT count(*)::int AS n FROM voucher_transactions`,
      );
      expect(after[0].n).toBe(before[0].n);
    });

    it('lazily expires a voucher past expires_at at validation: EXPIRED status + EXPIRED ledger row + the same uniform message (S17/S22)', async () => {
      // valid_until in the past → the voucher is issued already past its
      // expiry; validation (not a cron) must catch it.
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 vencido',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 10,
        valid_until: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      // Still ACTIVE on disk: expiry is evaluated LAZILY (S17).
      expect((await voucherRow(id))['status']).toBe('ACTIVE');

      const res = await redeem(tenantAId, {
        code: formatted,
        idempotency_key: 'redeem-expired-924',
      });
      expect(res.status).toBe(400);
      // Same actionable uniform message as unknown/already-used (S22/D8).
      expect(String(res.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);

      const row = await voucherRow(id);
      expect(row['status']).toBe('EXPIRED');
      expect(await ledgerCount(id, 'EXPIRED')).toBe(1);
      const ledger = await admin.query(
        `SELECT actor_type, actor_id FROM voucher_transactions
          WHERE voucher_id = $1 AND type = 'EXPIRED'`,
        [id],
      );
      expect(ledger[0]['actor_type']).toBe('USER');
      expect(ledger[0]['actor_id']).toBe(ACTOR_SUB);
    });

    it('keeps single-use atomicity under a race: exactly one of two concurrent redeems wins (S21)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 carrera',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 25,
        validity_days: 3,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );

      const [first, second] = await Promise.all([
        redeem(tenantAId, {
          code: formatted,
          idempotency_key: 'race-key-a',
          terminal_id: 'POS-RACE-A',
        }),
        redeem(tenantAId, {
          code: formatted,
          idempotency_key: 'race-key-b',
          terminal_id: 'POS-RACE-B',
        }),
      ]);

      const statuses = [first.status, second.status].sort();
      expect(statuses).toEqual([201, 400]);
      // The loser gets the same uniform message (D8).
      const loser = first.status === 400 ? first : second;
      expect(String(loser.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);

      // One reservation only: one ledger row, still RESERVED.
      expect(await ledgerCount(id, 'RESERVED')).toBe(1);
      const row = await voucherRow(id);
      expect(row['status']).toBe('RESERVED');
      expect(row['redeemed_at']).toBeNull();
    });

    it('returns an elapsed hold to ACTIVE lazily and the voucher can be reserved again', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 hold expirado',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 30,
        validity_days: 10,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );

      const first = await redeem(tenantAId, {
        code: formatted,
        idempotency_key: 'hold-first-924',
      });
      expect(first.status).toBe(201);

      // Backdate the hold: reserved_until < now. The row STAYS RESERVED on
      // disk until the next validation (lazy, no cron).
      await admin.query(
        `UPDATE vouchers SET reserved_until = now() - interval '1 minute'
          WHERE id = $1`,
        [id],
      );
      const lapsed = await voucherRow(id);
      expect(lapsed['status']).toBe('RESERVED');
      expect(
        new Date(lapsed['reserved_until'] as string).getTime(),
      ).toBeLessThan(Date.now());

      const second = await redeem(tenantAId, {
        code: formatted,
        idempotency_key: 'hold-second-924',
        terminal_id: 'POS-T3-02',
      });
      expect(second.status).toBe(201);
      const newUntilMs = new Date(
        second.body['reserved_until'] as string,
      ).getTime();
      expect(newUntilMs).toBeGreaterThan(Date.now());

      // The re-reservation wrote a SECOND RESERVED ledger row (the stale
      // hold stays in the ledger — append-only) and attributed the actor.
      expect(await ledgerCount(id, 'RESERVED')).toBe(2);
      const ledger = await admin.query(
        `SELECT terminal_id, metadata FROM voucher_transactions
          WHERE voucher_id = $1 AND type = 'RESERVED'
          ORDER BY created_at`,
        [id],
      );
      expect(ledger[1]['terminal_id']).toBe('POS-T3-02');
      expect(ledger[1]['metadata'] as Record<string, unknown>).toMatchObject({
        idempotency_key: 'hold-second-924',
        previous_hold_expired: true,
      });
    });

    it('replays the same idempotency_key to the SAME reservation: no second transition, no second ledger row (D5)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 idempotencia',
        value_type: VoucherValueType.PERCENTAGE_DISCOUNT,
        value: 5,
        validity_days: 20,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );

      const first = await redeem(tenantAId, {
        code: formatted,
        idempotency_key: 'replay-key-924',
        terminal_id: 'POS-T3-R1',
      });
      expect(first.status).toBe(201);

      const replay = await redeem(tenantAId, {
        code: formatted,
        idempotency_key: 'replay-key-924',
        terminal_id: 'POS-T3-R1',
      });
      expect(replay.status).toBe(201);
      // The SAME reservation result — deep-equal, including redemption_id
      // and reserved_until (no time drift, no second hold).
      expect(replay.body).toEqual(first.body);

      // No second transition, no second ledger row.
      expect(await ledgerCount(id, 'RESERVED')).toBe(1);
      const row = await voucherRow(id);
      expect(new Date(row['reserved_at'] as string).getTime()).toBe(
        new Date((await voucherRow(id))['reserved_at'] as string).getTime(),
      );
      expect(row['status']).toBe('RESERVED');
    });

    it('rejects a live hold claimed with a DIFFERENT idempotency key (no double reservation)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 doble reserva',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 12,
        validity_days: 9,
      });
      const { formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      expect(
        (
          await redeem(tenantAId, {
            code: formatted,
            idempotency_key: 'double-key-1',
          })
        ).status,
      ).toBe(201);
      const second = await redeem(tenantAId, {
        code: formatted,
        idempotency_key: 'double-key-2',
      });
      expect(second.status).toBe(400);
      expect(String(second.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);
      // Still exactly one reservation.
      const row = (
        await admin.query(
          `SELECT id FROM vouchers WHERE code = $1 AND tenant_id = $2`,
          [formatted.replace(/-/g, ''), tenantAId],
        )
      )[0];
      expect(await ledgerCount(row['id'] as string, 'RESERVED')).toBe(1);
    });

    it('rejects an already-REDEEMED voucher with the uniform message (single use, S14)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 ya canjeado',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 20,
        validity_days: 30,
      });
      const templateId = created.body['id'] as string;
      const { id, formatted } = await issueOne(tenantAId, templateId);
      const invoiceId = randomUUID();
      expect(
        (
          await redeem(tenantAId, {
            code: formatted,
            idempotency_key: 'already-1',
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await confirmV(tenantAId, {
            voucher_id: id,
            invoice_id: invoiceId,
            terminal_id: 'POS-T3-DONE',
          })
        ).status,
      ).toBe(201);

      const again = await redeem(tenantAId, {
        code: formatted,
        idempotency_key: 'already-2',
      });
      expect(again.status).toBe(400);
      expect(String(again.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);
      expect(await ledgerCount(id, 'RESERVED')).toBe(1);
    });

    it('lazily expires a voucher with expires_at past while holding a LIVE RESERVED hold (#1179)', async () => {
      const created = await createTemplate(tenantCId, {
        name: 'Cupón T3 vencido con hold vivo',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 15,
        validity_days: 5,
      });
      const { id, formatted } = await issueOne(
        tenantCId,
        created.body['id'] as string,
      );
      expect(
        (
          await redeem(tenantCId, {
            code: formatted,
            idempotency_key: 'exp-live-1',
            terminal_id: 'POS-EXP-INIT',
          })
        ).status,
      ).toBe(201);

      // Force expires_at into the past while reserved_until is still live.
      await admin.query(
        `UPDATE vouchers SET expires_at = now() - interval '1 minute'
          WHERE id = $1`,
        [id],
      );

      const res = await redeem(tenantCId, {
        code: formatted,
        idempotency_key: 'exp-live-2',
        terminal_id: 'POS-EXP-LIVE',
      });
      expect(res.status).toBe(400);
      expect(String(res.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);

      const row = await voucherRow(id);
      expect(row['status']).toBe('EXPIRED');
      expect(row['reserved_at']).toBeNull();
      expect(row['reserved_until']).toBeNull();
      expect(await ledgerCount(id, 'EXPIRED')).toBe(1);

      const ledger = await admin.query(
        `SELECT actor_type, actor_id, terminal_id FROM voucher_transactions
          WHERE voucher_id = $1 AND type = 'EXPIRED'`,
        [id],
      );
      expect(ledger).toHaveLength(1);
      expect(ledger[0]['actor_type']).toBe('USER');
      expect(ledger[0]['actor_id']).toBe(ACTOR_SUB);
      expect(ledger[0]['terminal_id']).toBe('POS-EXP-LIVE');

      // Re-attempt after EXPIRED adds zero extra rows.
      const retry = await redeem(tenantCId, {
        code: formatted,
        idempotency_key: 'exp-live-3',
        terminal_id: 'POS-EXP-LIVE',
      });
      expect(retry.status).toBe(400);
      expect(String(retry.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);
      expect(await ledgerCount(id, 'EXPIRED')).toBe(1);
    });

    it('lazily expires a voucher when BOTH reserved_until and expires_at have elapsed (#1179)', async () => {
      const created = await createTemplate(tenantCId, {
        name: 'Cupón T3 vencido con hold expirado',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 20,
        validity_days: 5,
      });
      const { id, formatted } = await issueOne(
        tenantCId,
        created.body['id'] as string,
      );
      expect(
        (
          await redeem(tenantCId, {
            code: formatted,
            idempotency_key: 'exp-elapsed-1',
            terminal_id: 'POS-EXP-INIT',
          })
        ).status,
      ).toBe(201);

      await admin.query(
        `UPDATE vouchers
            SET reserved_until = now() - interval '1 minute',
                expires_at = now() - interval '1 minute'
          WHERE id = $1`,
        [id],
      );

      const res = await redeem(tenantCId, {
        code: formatted,
        idempotency_key: 'exp-elapsed-2',
        terminal_id: 'POS-EXP-ELAPSED',
      });
      expect(res.status).toBe(400);
      expect(String(res.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);

      const row = await voucherRow(id);
      expect(row['status']).toBe('EXPIRED');
      expect(row['reserved_at']).toBeNull();
      expect(row['reserved_until']).toBeNull();
      expect(await ledgerCount(id, 'EXPIRED')).toBe(1);

      const ledger = await admin.query(
        `SELECT actor_type, actor_id, terminal_id FROM voucher_transactions
          WHERE voucher_id = $1 AND type = 'EXPIRED'`,
        [id],
      );
      expect(ledger).toHaveLength(1);
      expect(ledger[0]['actor_type']).toBe('USER');
      expect(ledger[0]['actor_id']).toBe(ACTOR_SUB);
      expect(ledger[0]['terminal_id']).toBe('POS-EXP-ELAPSED');
    });
  });

  // ------------------------------------------------------------------
  // POST /vouchers/confirm — RESERVED → REDEEMED (S20/S25)
  // ------------------------------------------------------------------

  describe('POST /vouchers/confirm', () => {
    it('confirms a live hold atomically: REDEEMED with invoice/terminal in the row AND the ledger (S20/S25)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 confirmar',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 100,
        min_purchase: 0,
        validity_days: 14,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      const invoiceId = randomUUID();
      expect(
        (
          await redeem(tenantAId, {
            code: formatted,
            idempotency_key: 'confirm-1',
            terminal_id: 'POS-T3-C1',
          })
        ).status,
      ).toBe(201);

      const before = Date.now();
      const res = await confirmV(tenantAId, {
        voucher_id: id,
        invoice_id: invoiceId,
        terminal_id: 'POS-T3-C1',
      });
      expect(res.status).toBe(201);
      expect(res.body['voucher_id']).toBe(id);
      expect(res.body['status']).toBe('REDEEMED');
      expect(res.body['code']).toBe(formatted);
      expect(res.body['value_type']).toBe(VoucherValueType.FIXED_DISCOUNT);
      expect(res.body['value']).toBe(100);

      const row = await voucherRow(id);
      expect(row['status']).toBe('REDEEMED');
      expect(row['redeemed_invoice_id']).toBe(invoiceId);
      expect(row['redeemed_terminal_id']).toBe('POS-T3-C1');
      expect(
        new Date(row['redeemed_at'] as string).getTime(),
      ).toBeGreaterThanOrEqual(before - 5000);

      // The full lifecycle ledger: ISSUED → RESERVED → REDEEMED, each with
      // the actor (S15/S25).
      const lifecycle = await admin.query(
        `SELECT type, actor_id, invoice_id, terminal_id FROM voucher_transactions
          WHERE voucher_id = $1 ORDER BY created_at`,
        [id],
      );
      expect(lifecycle.map((r) => r['type'])).toEqual([
        'ISSUED',
        'RESERVED',
        'REDEEMED',
      ]);
      for (const entry of lifecycle) {
        expect(entry['actor_id']).toBe(ACTOR_SUB);
      }
      expect(lifecycle[2]['invoice_id']).toBe(invoiceId);
      expect(lifecycle[2]['terminal_id']).toBe('POS-T3-C1');
      expect(await ledgerCount(id, 'REDEEMED')).toBe(1);
    });

    it('is idempotent for the SAME invoice_id: success with no second REDEEMED ledger row', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 confirm idempotente',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 8,
        validity_days: 5,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      const invoiceId = randomUUID();
      expect(
        (await redeem(tenantAId, { code: formatted, idempotency_key: 'ci-1' }))
          .status,
      ).toBe(201);
      const first = await confirmV(tenantAId, {
        voucher_id: id,
        invoice_id: invoiceId,
      });
      expect(first.status).toBe(201);

      const replay = await confirmV(tenantAId, {
        voucher_id: id,
        invoice_id: invoiceId,
      });
      expect(replay.status).toBe(201);
      expect(replay.body).toEqual(first.body);
      expect(await ledgerCount(id, 'REDEEMED')).toBe(1);
    });

    it('rejects a DIFFERENT invoice_id on an already-REDEEMED voucher', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 otra factura',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 9,
        validity_days: 5,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      expect(
        (await redeem(tenantAId, { code: formatted, idempotency_key: 'dif-1' }))
          .status,
      ).toBe(201);
      expect(
        (
          await confirmV(tenantAId, {
            voucher_id: id,
            invoice_id: randomUUID(),
          })
        ).status,
      ).toBe(201);

      const other = await confirmV(tenantAId, {
        voucher_id: id,
        invoice_id: randomUUID(),
      });
      expect(other.status).toBe(400);
      expect(await ledgerCount(id, 'REDEEMED')).toBe(1);
    });

    it('rejects a confirm on an elapsed hold outside the 24h late-confirm grace window without transitioning (#1180)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 confirm tarde fuera de gracia',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 14,
        validity_days: 5,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      expect(
        (
          await redeem(tenantAId, {
            code: formatted,
            idempotency_key: 'late-outside-grace-1',
          })
        ).status,
      ).toBe(201);
      await admin.query(
        `UPDATE vouchers SET reserved_until = now() - interval '25 hours'
          WHERE id = $1`,
        [id],
      );

      const res = await confirmV(tenantAId, {
        voucher_id: id,
        invoice_id: randomUUID(),
      });
      expect(res.status).toBe(400);
      const row = await voucherRow(id);
      expect(row['status']).toBe('RESERVED');
      expect(row['redeemed_invoice_id']).toBeNull();
      expect(await ledgerCount(id, 'REDEEMED')).toBe(0);
    });

    it('accepts a late confirm on an elapsed RESERVED hold within the 24h grace window and prevents reuse (#1180)', async () => {
      const created = await createTemplate(tenantCId, {
        name: 'Cupón T3 late confirm RESERVED',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 25,
        validity_days: 5,
      });
      const { id, formatted } = await issueOne(
        tenantCId,
        created.body['id'] as string,
      );
      const redeemed = await redeem(tenantCId, {
        code: formatted,
        idempotency_key: 'late-grace-reserved-1',
        terminal_id: 'POS-LATE-01',
      });
      expect(redeemed.status).toBe(201);
      const redemptionId = redeemed.body['redemption_id'] as string;
      expect(redemptionId).toBeTruthy();

      // Hold expired 10 minutes ago (within 24h grace window).
      await admin.query(
        `UPDATE vouchers SET reserved_until = now() - interval '10 minutes'
          WHERE id = $1`,
        [id],
      );

      const invoiceId = randomUUID();
      const confirmed = await confirmV(tenantCId, {
        voucher_id: id,
        invoice_id: invoiceId,
        terminal_id: 'POS-LATE-01',
        redemption_id: redemptionId,
      });
      expect(confirmed.status).toBe(201);
      expect(confirmed.body['status']).toBe('REDEEMED');
      expect(confirmed.body['redeemed_invoice_id']).toBe(invoiceId);

      const row = await voucherRow(id);
      expect(row['status']).toBe('REDEEMED');
      expect(row['redeemed_invoice_id']).toBe(invoiceId);

      const ledger = await admin.query(
        `SELECT actor_id, invoice_id, terminal_id, metadata FROM voucher_transactions
          WHERE voucher_id = $1 AND type = 'REDEEMED'`,
        [id],
      );
      expect(ledger).toHaveLength(1);
      expect(ledger[0]['actor_id']).toBe(ACTOR_SUB);
      expect(ledger[0]['invoice_id']).toBe(invoiceId);
      expect(ledger[0]['terminal_id']).toBe('POS-LATE-01');
      expect(ledger[0]['metadata'] as Record<string, unknown>).toMatchObject({
        late_confirm: true,
        previous_hold_expired: true,
      });

      // Voucher cannot be redeemed again.
      const reRedeem = await redeem(tenantCId, {
        code: formatted,
        idempotency_key: 'late-grace-reuse',
      });
      expect(reRedeem.status).toBe(400);
      expect(String(reRedeem.body['message'])).toBe(
        VOUCHER_CODE_INVALID_MESSAGE,
      );

      // Idempotent replay for the SAME invoice_id.
      const replay = await confirmV(tenantCId, {
        voucher_id: id,
        invoice_id: invoiceId,
        redemption_id: redemptionId,
      });
      expect(replay.status).toBe(201);
      expect(await ledgerCount(id, 'REDEEMED')).toBe(1);

      // Conflict for a DIFFERENT invoice_id.
      const otherInvoice = await confirmV(tenantCId, {
        voucher_id: id,
        invoice_id: randomUUID(),
      });
      expect(otherInvoice.status).toBe(400);
    });

    it('accepts a late confirm from ACTIVE when a prior elapsed hold was reverted and not re-reserved (#1180)', async () => {
      const created = await createTemplate(tenantCId, {
        name: 'Cupón T3 late confirm ACTIVE',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 30,
        validity_days: 5,
      });
      const { id, formatted } = await issueOne(
        tenantCId,
        created.body['id'] as string,
      );
      const redeemed = await redeem(tenantCId, {
        code: formatted,
        idempotency_key: 'late-grace-active-1',
      });
      expect(redeemed.status).toBe(201);
      const redemptionId = redeemed.body['redemption_id'] as string;

      // Simulate hold reverted back to ACTIVE without re-reservation.
      await admin.query(
        `UPDATE vouchers
            SET status = 'ACTIVE', reserved_at = NULL, reserved_until = NULL
          WHERE id = $1`,
        [id],
      );

      const invoiceId = randomUUID();
      const confirmed = await confirmV(tenantCId, {
        voucher_id: id,
        invoice_id: invoiceId,
        terminal_id: 'POS-LATE-02',
        redemption_id: redemptionId,
      });
      expect(confirmed.status).toBe(201);
      expect(confirmed.body['status']).toBe('REDEEMED');

      const ledger = await admin.query(
        `SELECT actor_id, invoice_id, metadata FROM voucher_transactions
          WHERE voucher_id = $1 AND type = 'REDEEMED'`,
        [id],
      );
      expect(ledger).toHaveLength(1);
      expect(ledger[0]['actor_id']).toBe(ACTOR_SUB);
      expect(ledger[0]['invoice_id']).toBe(invoiceId);
      expect(ledger[0]['metadata'] as Record<string, unknown>).toMatchObject({
        late_confirm: true,
        previous_hold_expired: true,
      });
    });

    it('rejects confirm on a never-reserved ACTIVE voucher (#1180)', async () => {
      const created = await createTemplate(tenantCId, {
        name: 'Cupón T3 ACTIVE sin reserva',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 10,
        validity_days: 5,
      });
      const { id } = await issueOne(tenantCId, created.body['id'] as string);

      const res = await confirmV(tenantCId, {
        voucher_id: id,
        invoice_id: randomUUID(),
      });
      expect(res.status).toBe(400);
      expect((await voucherRow(id))['status']).toBe('ACTIVE');
      expect(await ledgerCount(id, 'REDEEMED')).toBe(0);
    });

    it('rejects a stale late confirm when another cashier holds a live reservation (no hold stealing, #1180)', async () => {
      const created = await createTemplate(tenantCId, {
        name: 'Cupón T3 conflicto reserva viva',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 40,
        validity_days: 5,
      });
      const { id, formatted } = await issueOne(
        tenantCId,
        created.body['id'] as string,
      );

      // Cashier A redeems, then goes offline and hold expires.
      const resA = await redeem(tenantCId, {
        code: formatted,
        idempotency_key: 'conflict-a',
        terminal_id: 'POS-A',
      });
      expect(resA.status).toBe(201);
      const redemptionA = resA.body['redemption_id'] as string;

      await admin.query(
        `UPDATE vouchers SET reserved_until = now() - interval '10 minutes'
          WHERE id = $1`,
        [id],
      );

      // Cashier B re-reserves the voucher (live hold).
      const resB = await redeem(tenantCId, {
        code: formatted,
        idempotency_key: 'conflict-b',
        terminal_id: 'POS-B',
      });
      expect(resB.status).toBe(201);
      const redemptionB = resB.body['redemption_id'] as string;
      expect(redemptionB).not.toBe(redemptionA);

      // Cashier A's stale confirm arrives late with redemptionA: MUST fail
      // without stealing Cashier B's live hold.
      const confirmA = await confirmV(tenantCId, {
        voucher_id: id,
        invoice_id: randomUUID(),
        terminal_id: 'POS-A',
        redemption_id: redemptionA,
      });
      expect(confirmA.status).toBe(400);
      expect((await voucherRow(id))['status']).toBe('RESERVED');
      expect(await ledgerCount(id, 'REDEEMED')).toBe(0);

      // Cashier B can still confirm normally with redemptionB.
      const confirmB = await confirmV(tenantCId, {
        voucher_id: id,
        invoice_id: randomUUID(),
        terminal_id: 'POS-B',
        redemption_id: redemptionB,
      });
      expect(confirmB.status).toBe(201);
      expect((await voucherRow(id))['status']).toBe('REDEEMED');
    });

    it('rejects a confirm on a voucher that is not RESERVED (VOID / EXPIRED / unknown id)', async () => {
      // VOID path: issue → void → confirm.
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 confirm void',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 6,
        validity_days: 5,
      });
      const { id } = await issueOne(tenantAId, created.body['id'] as string);
      expect((await voidV(tenantAId, id, { reason: 'prueba' })).status).toBe(
        200,
      );
      const res = await confirmV(tenantAId, {
        voucher_id: id,
        invoice_id: randomUUID(),
      });
      expect(res.status).toBe(400);

      // Unknown id → 404 (never a cross-tenant oracle).
      const unknown = await confirmV(tenantAId, {
        voucher_id: randomUUID(),
        invoice_id: randomUUID(),
      });
      expect(unknown.status).toBe(404);
    });
  });

  // ------------------------------------------------------------------
  // POST /vouchers/void/:id — ACTIVE | RESERVED → VOID (S25)
  // ------------------------------------------------------------------

  describe('POST /vouchers/void/:id', () => {
    it('voids an ACTIVE voucher with a VOID ledger row carrying the actor and the optional reason (S25)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 void activo',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 11,
        validity_days: 30,
      });
      const { id } = await issueOne(tenantAId, created.body['id'] as string);

      const res = await voidV(tenantAId, id, {
        reason: 'Campaña cancelada',
      });
      expect(res.status).toBe(200);
      expect(res.body['status']).toBe('VOID');

      const row = await voucherRow(id);
      expect(row['status']).toBe('VOID');
      const ledger = await admin.query(
        `SELECT actor_type, actor_id, metadata FROM voucher_transactions
          WHERE voucher_id = $1 AND type = 'VOID'`,
        [id],
      );
      expect(ledger).toHaveLength(1);
      expect(ledger[0]['actor_id']).toBe(ACTOR_SUB);
      expect(ledger[0]['metadata']).toMatchObject({
        reason: 'Campaña cancelada',
      });
    });

    it('voids a RESERVED voucher (cancelling a live hold) with a VOID ledger row', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 void reservado',
        value_type: VoucherValueType.PERCENTAGE_DISCOUNT,
        value: 7,
        validity_days: 30,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      expect(
        (
          await redeem(tenantAId, {
            code: formatted,
            idempotency_key: 'void-1',
          })
        ).status,
      ).toBe(201);

      const res = await voidV(tenantAId, id); // no reason → metadata without one
      expect(res.status).toBe(200);
      expect(res.body['status']).toBe('VOID');
      expect(await ledgerCount(id, 'VOID')).toBe(1);
      const lifecycle = await admin.query(
        `SELECT type FROM voucher_transactions WHERE voucher_id = $1 ORDER BY created_at`,
        [id],
      );
      expect(lifecycle.map((r) => r['type'])).toEqual([
        'ISSUED',
        'RESERVED',
        'VOID',
      ]);
    });

    it('rejects voiding a REDEEMED voucher, and a CASHIER cannot void (OWNER/MANAGER only)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 void rechazos',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 13,
        validity_days: 30,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      expect(
        (await redeem(tenantAId, { code: formatted, idempotency_key: 'vr-1' }))
          .status,
      ).toBe(201);
      expect(
        (
          await confirmV(tenantAId, {
            voucher_id: id,
            invoice_id: randomUUID(),
          })
        ).status,
      ).toBe(201);

      const redeemedVoid = await voidV(tenantAId, id);
      expect(redeemedVoid.status).toBe(400);
      expect(await ledgerCount(id, 'VOID')).toBe(0);

      const cashierVoid = await voidV(tenantAId, id, {}, UserRole.CASHIER);
      expect(cashierVoid.status).toBe(403);
    });

    it('returns 404 for an unknown voucher id', async () => {
      const res = await voidV(tenantAId, randomUUID());
      expect(res.status).toBe(404);
    });
  });

  // ------------------------------------------------------------------
  // Throttler (S16/D8)
  // ------------------------------------------------------------------

  describe('rate limit on redeem (named throttler)', () => {
    it('returns 429 once the per-tenant redeem budget is exceeded', async () => {
      expect(VOUCHER_REDEEM_PER_TENANT_LIMIT).toBeGreaterThan(0);
      const statuses: number[] = [];
      for (let i = 0; i < VOUCHER_REDEEM_PER_TENANT_LIMIT + 2; i++) {
        const res = await redeem(tenantDId, {
          code: `PROBE${String(i).padStart(6, '0')}`,
          idempotency_key: `throttle-${i}`,
        });
        statuses.push(res.status);
      }
      // Every call inside the budget passed the throttler (the handler's
      // uniform 400 for an unknown code — the guard ran first).
      expect(statuses.slice(0, VOUCHER_REDEEM_PER_TENANT_LIMIT)).not.toContain(
        429,
      );
      expect(statuses[VOUCHER_REDEEM_PER_TENANT_LIMIT]).toBe(429);
      expect(statuses[VOUCHER_REDEEM_PER_TENANT_LIMIT + 1]).toBe(429);
    });

    it('does not throttle confirm/void (the named throttler is bound to redeem only)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 sin throttle',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 4,
        validity_days: 2,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      expect(
        (await redeem(tenantAId, { code: formatted, idempotency_key: 'nt-1' }))
          .status,
      ).toBe(201);
      // confirm + void right after: not subject to the redeem budget.
      expect(
        (
          await confirmV(tenantAId, {
            voucher_id: id,
            invoice_id: randomUUID(),
          })
        ).status,
      ).toBe(201);
      expect((await voidV(tenantAId, id)).status).toBe(400); // REDEEMED
    });
  });

  // ------------------------------------------------------------------
  // RLS multi-tenant isolation
  // ------------------------------------------------------------------

  describe('RLS multi-tenant isolation', () => {
    it('tenant B cannot redeem tenant A’s code: unknown under its own binding, zero effects on A', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 RLS',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 17,
        validity_days: 30,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );

      const res = await redeem(tenantBId, {
        code: formatted,
        idempotency_key: 'rls-redeem-924',
      });
      expect(res.status).toBe(400);
      // NOT a cross-tenant existence oracle: the same uniform message.
      expect(String(res.body['message'])).toBe(VOUCHER_CODE_INVALID_MESSAGE);

      // Zero effects on tenant A's voucher.
      const row = await voucherRow(id);
      expect(row['status']).toBe('ACTIVE');
      expect(await ledgerCount(id, 'RESERVED')).toBe(0);
      expect(await ledgerCount(id, 'EXPIRED')).toBe(0);
    });

    it('tenant B cannot confirm or void tenant A’s voucher (404, no effects)', async () => {
      const created = await createTemplate(tenantAId, {
        name: 'Cupón T3 RLS confirm',
        value_type: VoucherValueType.FIXED_DISCOUNT,
        value: 18,
        validity_days: 30,
      });
      const { id, formatted } = await issueOne(
        tenantAId,
        created.body['id'] as string,
      );
      expect(
        (
          await redeem(tenantAId, {
            code: formatted,
            idempotency_key: 'rls-c1',
          })
        ).status,
      ).toBe(201);

      const confirmRes = await confirmV(tenantBId, {
        voucher_id: id,
        invoice_id: randomUUID(),
      });
      expect(confirmRes.status).toBe(404);

      const voidRes = await voidV(tenantBId, id);
      expect(voidRes.status).toBe(404);

      // A's reservation is untouched.
      const row = await voucherRow(id);
      expect(row['status']).toBe('RESERVED');
      expect(await ledgerCount(id, 'RESERVED')).toBe(1);
      expect(await ledgerCount(id, 'REDEEMED')).toBe(0);
      expect(await ledgerCount(id, 'VOID')).toBe(0);
    });
  });
});
