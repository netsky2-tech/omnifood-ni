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
import { Promotion } from '../../src/modules/promotions/entities/promotion.entity';
import { PromotionRedemption } from '../../src/modules/promotions/entities/promotion-redemption.entity';
import { PromotionCodeValidation } from '../../src/modules/promotions/entities/promotion-code-validation.entity';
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

/**
 * Issue #948 (T4, S7) — Real-PG E2E for `POST /promotions/validate` with
 * `NOSUPERUSER NOBYPASSRLS` runtime role, real `AuthGuard` / `RolesGuard` /
 * `CapabilitiesGuard` / `TenantInterceptor`, and real `ValidationPipe`.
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
  AuditLog,
  Promotion,
  PromotionRedemption,
  PromotionCodeValidation,
  CatalogValue,
  Customer,
  PlanCapability,
  TenantSubscription,
  TenantEntitlementOverride,
  TenantEntitlementChangeHistory,
];

describe('promotion online code validation (issue #948, real PostgreSQL + RLS)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let jwtService: JwtService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const tenantCId = randomUUID(); // no subscription -> 403 CapabilitiesGuard

  const ownerAId = randomUUID();
  const cashierAId = randomUUID();
  const waiterAId = randomUUID();
  const managerAId = randomUUID();
  const ownerBId = randomUUID();
  const ownerCId = randomUUID();

  const customerA1Id = randomUUID();
  const customerA2Id = randomUUID();

  const convenioValidId = randomUUID();
  const convenioRevokeId = randomUUID();
  const futurePromoId = randomUUID();
  const expiredPromoId = randomUUID();
  const outsideWindowPromoId = randomUUID();
  const accumFullPromoId = randomUUID();
  const dayWindowPromoId = randomUUID();
  const monthWindowPromoId = randomUUID();
  const bearerPromoId = randomUUID();
  const tenantBOnlyPromoId = randomUUID();

  function createToken(
    tenantId: string,
    sub: string,
    role: UserRole = UserRole.OWNER,
  ): string {
    return jwtService.sign(
      {
        sub,
        email: `user-${sub}@test.local`,
        tenant_id: tenantId,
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

  async function readAuditRows(tenantId: string, code?: string) {
    if (code) {
      return admin.query(
        `SELECT id, tenant_id, code, customer_id, outcome, reason_code, actor_user_id, created_at
           FROM promotion_code_validations
          WHERE tenant_id = $1 AND code = $2
          ORDER BY created_at ASC`,
        [tenantId, code],
      );
    }
    return admin.query(
      `SELECT id, tenant_id, code, customer_id, outcome, reason_code, actor_user_id, created_at
         FROM promotion_code_validations
        WHERE tenant_id = $1
        ORDER BY created_at ASC`,
      [tenantId],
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
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6), ($7, $8, $9)`,
      [
        tenantAId,
        'Validate Tenant A',
        normalizeTenantSlug(`val948-a-${fixture.schema}`),
        tenantBId,
        'Validate Tenant B',
        normalizeTenantSlug(`val948-b-${fixture.schema}`),
        tenantCId,
        'Validate Tenant C',
        normalizeTenantSlug(`val948-c-${fixture.schema}`),
      ],
    );

    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, password_hash) VALUES
       ($1, $2, 'Owner A', 'owner-a@948.local', 'OWNER', 'hash'),
       ($3, $2, 'Manager A', 'mgr-a@948.local', 'MANAGER', 'hash'),
       ($4, $2, 'Cashier A', 'cashier-a@948.local', 'CASHIER', 'hash'),
       ($5, $2, 'Waiter A', 'waiter-a@948.local', 'WAITER', 'hash'),
       ($6, $7, 'Owner B', 'owner-b@948.local', 'OWNER', 'hash'),
       ($8, $9, 'Owner C', 'owner-c@948.local', 'OWNER', 'hash')`,
      [
        ownerAId,
        tenantAId,
        managerAId,
        cashierAId,
        waiterAId,
        ownerBId,
        tenantBId,
        ownerCId,
        tenantCId,
      ],
    );

    await admin.query(
      `INSERT INTO customers (id, tenant_id, name, is_active) VALUES
       ($1, $2, 'Empresa Alfa', true),
       ($3, $2, 'Empresa Beta', true)`,
      [customerA1Id, tenantAId, customerA2Id],
    );

    await admin.query(
      `INSERT INTO tenant_subscription
         (tenant_id, plan_code, status, starts_at, ends_at, add_ons, support_tier)
       VALUES
         ($1, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard'),
         ($2, 'PRO', 'active', now() - interval '1 day', NULL, '[]'::jsonb, 'standard')`,
      [tenantAId, tenantBId],
    );

    const nowMs = Date.now();
    const oneHourMs = 3600 * 1000;
    const oneDayMs = 24 * oneHourMs;

    // Outside current Managua hour: compute a 1-minute window 2 hours ago.
    const managuaNow = new Date(nowMs - 6 * oneHourMs);
    const pastHour = (managuaNow.getUTCHours() + 22) % 24;
    const pastMinuteStr = String(managuaNow.getUTCMinutes()).padStart(2, '0');
    const pastHourStr = String(pastHour).padStart(2, '0');
    const outsideStart = `${pastHourStr}:${pastMinuteStr}`;
    const outsideEnd = `${pastHourStr}:${pastMinuteStr}`;

    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, target_customer_id,
          discount_value, min_order_amount, start_date, end_date,
          start_time, end_time, used_count, max_uses, max_uses_period, is_active, priority)
       VALUES
         ($1, $2, 'Convenio Alfa', 'convenio', 'ALFA10', 'customer', $3,
          10, 0, $4, $5, NULL, NULL, 0, 10, NULL, true, 10),
         ($6, $2, 'Convenio Revocable', 'convenio', 'REVOCAR10', 'customer', $3,
          15, 0, NULL, NULL, NULL, NULL, 0, NULL, NULL, true, 10),
         ($7, $2, 'Promo Futura', 'percentageDiscount', 'FUTURO20', 'bearer', NULL,
          20, 0, $8, NULL, NULL, NULL, 0, NULL, NULL, true, 5),
         ($9, $2, 'Promo Vencida', 'percentageDiscount', 'VENCIDO20', 'bearer', NULL,
          20, 0, NULL, $10, NULL, NULL, 0, NULL, NULL, true, 5),
         ($11, $2, 'Promo Fuera Ventana', 'percentageDiscount', 'HORARIO10', 'bearer', NULL,
          10, 0, NULL, NULL, $12, $13, 0, NULL, NULL, true, 5),
         ($14, $2, 'Cupo Acumulado Lleno', 'percentageDiscount', 'ACUMFULL', 'bearer', NULL,
          10, 0, NULL, NULL, NULL, NULL, 2, 2, NULL, true, 5)`,
      [
        convenioValidId,
        tenantAId,
        customerA1Id,
        nowMs - oneDayMs,
        nowMs + oneDayMs,
        convenioRevokeId,
        futurePromoId,
        nowMs + oneDayMs,
        expiredPromoId,
        nowMs - oneDayMs,
        outsideWindowPromoId,
        outsideStart,
        outsideEnd,
        accumFullPromoId,
      ],
    );

    await admin.query(
      `INSERT INTO promotions
         (id, tenant_id, name, type, code, restriction_type, target_customer_id,
          discount_value, min_order_amount, used_count, max_uses, max_uses_period,
          is_active, priority)
       VALUES
         ($1, $2, 'Cupo Dia', 'percentageDiscount', 'CUPODIA', 'bearer', NULL,
          10, 0, 0, 1, 'day', true, 5),
         ($3, $2, 'Cupo Mes', 'percentageDiscount', 'CUPOMES', 'bearer', NULL,
          10, 0, 0, 1, 'month', true, 5),
         ($4, $2, 'Bearer Libre', 'percentageDiscount', 'VERANO25', 'bearer', NULL,
          25, 0, 0, NULL, NULL, true, 5),
         ($5, $6, 'Convenio Tenant B', 'convenio', 'SOLOB10', 'customer', NULL,
          10, 0, 0, NULL, NULL, true, 5)`,
      [
        dayWindowPromoId,
        tenantAId,
        monthWindowPromoId,
        bearerPromoId,
        tenantBOnlyPromoId,
        tenantBId,
      ],
    );

    // Seed invoices + redemptions for day/month window quota tests:
    // - dayWindowPromoId: 1 non-canceled invoice today -> quota reached (max_uses=1)
    // - monthWindowPromoId: 1 canceled invoice this month -> quota NOT reached (voided does not count), then later 1 non-canceled -> reached
    const dayInvId = randomUUID();
    const monthCanceledInvId = randomUUID();
    await admin.query(
      `INSERT INTO invoices
         (id, tenant_id, invoice_number, user_id, subtotal, total_tax, total, is_canceled, payment_status, type, created_at)
       VALUES
         ($1, $2, 'INV-DAY-1', $3, 100, 15, 115, false, 'paid', 'regular', now()),
         ($4, $2, 'INV-MONTH-VOID', $3, 100, 15, 115, true, 'paid', 'regular', now())`,
      [dayInvId, tenantAId, ownerAId, monthCanceledInvId],
    );
    await admin.query(
      `INSERT INTO promotion_redemptions
         (tenant_id, promotion_id, invoice_id, idempotency_key)
       VALUES
         ($1, $2, $3, 'idem-day-1'),
         ($1, $4, $5, 'idem-month-void')`,
      [
        tenantAId,
        dayWindowPromoId,
        dayInvId,
        monthWindowPromoId,
        monthCanceledInvId,
      ],
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({ secret: jwtSecret }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          ...postgresConnection,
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
          PromotionRedemption,
          PromotionCodeValidation,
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
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    jwtService = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (admin?.isInitialized) {
      await admin.destroy();
    }
    if (fixture) {
      await fixture.close();
    }
  });

  it('validates an active customer convenio with matching customerId and writes a valid audit row', async () => {
    const token = createToken(tenantAId, cashierAId, UserRole.CASHIER);
    const res = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '  alfa10 ', customerId: customerA1Id })
      .expect(200);

    expect(res.body.valid).toBe(true);
    expect(res.body.reasonCode).toBeNull();
    expect(res.body.promotion).toMatchObject({
      id: convenioValidId,
      code: 'ALFA10',
      name: 'Convenio Alfa',
      type: 'convenio',
      restrictionType: 'customer',
      targetCustomerId: customerA1Id,
      discountType: 'percentage',
      discountValue: 10,
      isActive: true,
      maxUses: 10,
      usedCount: 0,
    });

    const rows = await readAuditRows(tenantAId, 'ALFA10');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenant_id: tenantAId,
      code: 'ALFA10',
      customer_id: customerA1Id,
      outcome: 'valid',
      reason_code: null,
      actor_user_id: cashierAId,
    });
  });

  it('revokes a convenio immediately on DELETE /promotions/:id (next validate rejects with PROMOTION_INACTIVE)', async () => {
    const ownerToken = createToken(tenantAId, ownerAId, UserRole.OWNER);
    const cashierToken = createToken(tenantAId, cashierAId, UserRole.CASHIER);

    const beforeRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ code: 'REVOCAR10', customerId: customerA1Id })
      .expect(200);
    expect(beforeRes.body.valid).toBe(true);

    await request(app.getHttpServer())
      .delete(`/promotions/${convenioRevokeId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const afterRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ code: 'REVOCAR10', customerId: customerA1Id })
      .expect(200);
    expect(afterRes.body.valid).toBe(false);
    expect(afterRes.body.reasonCode).toBe('PROMOTION_INACTIVE');
    expect(afterRes.body.promotion?.isActive).toBe(false);

    const rows = await readAuditRows(tenantAId, 'REVOCAR10');
    expect(rows).toHaveLength(2);
    expect(rows[0].outcome).toBe('valid');
    expect(rows[1].outcome).toBe('rejected');
    expect(rows[1].reason_code).toBe('PROMOTION_INACTIVE');
  });

  it('rejects not-yet-valid, expired, and outside-time-window promotions', async () => {
    const token = createToken(tenantAId, waiterAId, UserRole.WAITER);

    const futureRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'FUTURO20' })
      .expect(200);
    expect(futureRes.body.valid).toBe(false);
    expect(futureRes.body.reasonCode).toBe('PROMOTION_NOT_YET_VALID');

    const expiredRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'VENCIDO20' })
      .expect(200);
    expect(expiredRes.body.valid).toBe(false);
    expect(expiredRes.body.reasonCode).toBe('PROMOTION_EXPIRED');

    const windowRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'HORARIO10' })
      .expect(200);
    expect(windowRes.body.valid).toBe(false);
    expect(['PROMOTION_NOT_YET_VALID', 'PROMOTION_EXPIRED']).toContain(
      windowRes.body.reasonCode,
    );
  });

  it('enforces CUSTOMER_REQUIRED and CUSTOMER_MISMATCH for customer-restricted convenios', async () => {
    const token = createToken(tenantAId, cashierAId, UserRole.CASHIER);

    const missingRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'ALFA10', customerId: null })
      .expect(200);
    expect(missingRes.body.valid).toBe(false);
    expect(missingRes.body.reasonCode).toBe('CUSTOMER_REQUIRED');

    const mismatchRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'ALFA10', customerId: customerA2Id })
      .expect(200);
    expect(mismatchRes.body.valid).toBe(false);
    expect(mismatchRes.body.reasonCode).toBe('CUSTOMER_MISMATCH');
  });

  it('enforces USAGE_LIMIT_REACHED for accumulated max_uses and day/month windows (ignoring voided invoices)', async () => {
    const token = createToken(tenantAId, managerAId, UserRole.MANAGER);

    const accumRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'ACUMFULL' })
      .expect(200);
    expect(accumRes.body.valid).toBe(false);
    expect(accumRes.body.reasonCode).toBe('USAGE_LIMIT_REACHED');

    const dayRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'CUPODIA' })
      .expect(200);
    expect(dayRes.body.valid).toBe(false);
    expect(dayRes.body.reasonCode).toBe('USAGE_LIMIT_REACHED');

    // Only a canceled invoice exists for CUPOMES -> still valid
    const monthValidRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'CUPOMES' })
      .expect(200);
    expect(monthValidRes.body.valid).toBe(true);

    // Add a non-canceled invoice redemption for CUPOMES -> now USAGE_LIMIT_REACHED
    const monthPaidInvId = randomUUID();
    await admin.query(
      `INSERT INTO invoices
         (id, tenant_id, invoice_number, user_id, subtotal, total_tax, total, is_canceled, payment_status, type, created_at)
       VALUES ($1, $2, 'INV-MONTH-PAID', $3, 100, 15, 115, false, 'paid', 'regular', now())`,
      [monthPaidInvId, tenantAId, ownerAId],
    );
    await admin.query(
      `INSERT INTO promotion_redemptions
         (tenant_id, promotion_id, invoice_id, idempotency_key)
       VALUES ($1, $2, $3, 'idem-month-paid')`,
      [tenantAId, monthWindowPromoId, monthPaidInvId],
    );

    const monthFullRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'CUPOMES' })
      .expect(200);
    expect(monthFullRes.body.valid).toBe(false);
    expect(monthFullRes.body.reasonCode).toBe('USAGE_LIMIT_REACHED');
  });

  it('validates a bearer promotion without customerId and normalizes code case/whitespace', async () => {
    const token = createToken(tenantAId, cashierAId, UserRole.CASHIER);
    const res = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '  verano25  ' })
      .expect(200);

    expect(res.body.valid).toBe(true);
    expect(res.body.reasonCode).toBeNull();
    expect(res.body.promotion).toMatchObject({
      id: bearerPromoId,
      code: 'VERANO25',
      restrictionType: 'bearer',
      discountValue: 25,
    });
  });

  it('returns identical PROMOTION_NOT_FOUND for unknown and cross-tenant codes (no existence oracle)', async () => {
    const tokenA = createToken(tenantAId, ownerAId, UserRole.OWNER);

    const unknownRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: 'NOEXISTE999' })
      .expect(200);

    const crossTenantRes = await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: 'SOLOB10' })
      .expect(200);

    expect(unknownRes.body).toEqual({
      valid: false,
      reasonCode: 'PROMOTION_NOT_FOUND',
      promotion: null,
    });
    expect(crossTenantRes.body).toEqual(unknownRes.body);
  });

  it('enforces auth (401), capability (403), and body validation (400) with zero audit rows written', async () => {
    const beforeTenantC = await readAuditRows(tenantCId);
    expect(beforeTenantC).toHaveLength(0);

    // 401 unauthenticated
    await request(app.getHttpServer())
      .post('/promotions/validate')
      .send({ code: 'VERANO25' })
      .expect(401);

    // 403 tenant C lacks promotions capability
    const tokenC = createToken(tenantCId, ownerCId, UserRole.OWNER);
    await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ code: 'VERANO25' })
      .expect(403);
    expect(await readAuditRows(tenantCId)).toHaveLength(0);

    // 400 malformed bodies
    const tokenA = createToken(tenantAId, ownerAId, UserRole.OWNER);
    const beforeA = (await readAuditRows(tenantAId)).length;
    await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: '' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/promotions/validate')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ code: 'VERANO25', customerId: 'not-a-uuid' })
      .expect(400);
    expect((await readAuditRows(tenantAId)).length).toBe(beforeA);
  });

  it('enforces append-only FORCED RLS on promotion_code_validations (cross-tenant isolation + no UPDATE/DELETE)', async () => {
    const runtime = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      username: fixture.runtimeRoleName,
      password: fixture.runtimeRolePassword,
      synchronize: false,
      extra: {
        allowExitOnIdle: true,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await runtime.initialize();
    try {
      await runtime.transaction(async (manager) => {
        await manager.query(`SELECT set_config('app.tenant_id', $1, true)`, [
          tenantBId,
        ]);
        const tenantBRows = await manager.query(
          `SELECT id, tenant_id FROM promotion_code_validations`,
        );
        expect(tenantBRows).toHaveLength(0);
      });

      await runtime.transaction(async (manager) => {
        await manager.query(`SELECT set_config('app.tenant_id', $1, true)`, [
          tenantAId,
        ]);
        const tenantARows = await manager.query(
          `SELECT id FROM promotion_code_validations LIMIT 1`,
        );
        expect(tenantARows.length).toBeGreaterThan(0);

        const deleteRes = await manager.query(
          `DELETE FROM promotion_code_validations WHERE id = $1`,
          [tenantARows[0].id],
        );
        expect(deleteRes[1]).toBe(0);

        const updateRes = await manager.query(
          `UPDATE promotion_code_validations SET outcome = 'valid' WHERE id = $1`,
          [tenantARows[0].id],
        );
        expect(updateRes[1]).toBe(0);

        const stillExists = await manager.query(
          `SELECT id FROM promotion_code_validations WHERE id = $1`,
          [tenantARows[0].id],
        );
        expect(stillExists).toHaveLength(1);
      });
    } finally {
      await runtime.destroy();
    }
  });
});
