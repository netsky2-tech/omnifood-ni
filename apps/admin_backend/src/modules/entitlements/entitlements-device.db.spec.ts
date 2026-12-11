import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../test/support/migration-built-schema.helper';
import {
  createIdentityJwtConfigProvider,
  signIdentityJwtAccessToken,
} from '../../../test/support/identity-jwt-test.fixture';
import { TenantInterceptor } from '../../core/database/rls.interceptor';
import {
  DEVICE_SYNC_JWT_CONFIG,
  type DeviceSyncJwtConfig,
} from '../identity/config/device-sync-jwt.config';
import { AuthGuard } from '../identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../identity/guards/authoritative-current-user.guard';
import { SyncTransportGuard } from '../identity/guards/sync-transport.guard';
import {
  DEVICE_SYNC_PRINCIPAL_TYPE_CLAIM,
  DEVICE_SYNC_TOKEN_TYPE,
  type DeviceSyncJwtClaims,
} from '../identity/security/jwt-token.types';
import { CurrentUserAuthorizationService } from '../identity/services/current-user-authorization.service';
import { EntitlementOverridesService } from './entitlement-overrides.service';
import { EntitlementsController } from './entitlements.controller';
import { EntitlementsDeviceController } from './entitlements-device.controller';
import { EntitlementsService } from './entitlements.service';
import { TenantQuotaService } from './tenant-quota.service';

/**
 * Issue #1079 — Zero-mock real-PostgreSQL + real-HTTP E2E test for
 * `GET /api/v1/sync/inbound/entitlements` (device transport) vs
 * `GET /api/tenant/entitlements` (human transport).
 *
 * Uses a migration-built scratch schema with a NOSUPERUSER NOBYPASSRLS runtime
 * role, real NestJS routing + real SyncTransportGuard + real AuthGuard + real
 * EntitlementsService + real PostgreSQL RLS.
 */

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const DEVICE_SYNC_TEST_CONFIG: DeviceSyncJwtConfig = {
  secret: 'test-only-device-sync-jwt-secret-at-least-32-bytes',
  issuer: 'omnifood-admin',
  audience: 'omnifood-device-sync',
  accessTokenTtlSeconds: 900,
  renewalTtlSeconds: 2_592_000,
  clockToleranceSeconds: 5,
  algorithm: 'HS256',
};

describe('EntitlementsDeviceController real DB + HTTP E2E (issue #1079)', () => {
  jest.setTimeout(180_000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let adminDataSource: DataSource;
  let runtimeDataSource: DataSource;
  let app: INestApplication<App>;
  let jwtService: JwtService;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const userAId = randomUUID();
  const deviceAId = 'pos-term-e2e-a';
  const deviceBId = 'pos-term-e2e-b';
  let credentialAId = '';
  let credentialBId = '';

  const signDeviceToken = (claims: DeviceSyncJwtClaims): string =>
    jwtService.sign(claims, {
      secret: DEVICE_SYNC_TEST_CONFIG.secret,
      algorithm: DEVICE_SYNC_TEST_CONFIG.algorithm,
      expiresIn: DEVICE_SYNC_TEST_CONFIG.accessTokenTtlSeconds,
      issuer: DEVICE_SYNC_TEST_CONFIG.issuer,
      audience: DEVICE_SYNC_TEST_CONFIG.audience,
    });

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();

    adminDataSource = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema: fixture.schema,
      extra: {
        max: 2,
        allowExitOnIdle: true,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await adminDataSource.initialize();

    await adminDataSource.query(
      `INSERT INTO tenants (id, name, slug)
       VALUES ($1, 'Tenant A E2E', 'tenant-a-e2e'),
              ($2, 'Tenant B E2E', 'tenant-b-e2e')`,
      [tenantAId, tenantBId],
    );

    await adminDataSource.query(
      `INSERT INTO users (id, tenant_id, name, email, role, is_active, security_version)
       VALUES ($1, $2, 'Owner A', 'owner-a@e2e.test', 'OWNER', true, 1)`,
      [userAId, tenantAId],
    );

    await adminDataSource.query(
      `INSERT INTO tenant_subscription
         (id, tenant_id, plan_code, status, starts_at, ends_at, add_ons, support_tier)
       VALUES
         ($1, $2, 'OPERACION', 'active', now() - interval '1 day', now() + interval '30 days', '[]'::jsonb, 'standard'),
         ($3, $4, 'CONTROL', 'active', now() - interval '1 day', now() + interval '30 days', '[]'::jsonb, 'priority')`,
      [randomUUID(), tenantAId, randomUUID(), tenantBId],
    );

    const attemptA: Array<{ id: string }> = await adminDataSource.query(
      `INSERT INTO onboarding_activation_attempts
         (tenant_id, onboarding_session_id, candidate_terminal_id,
          trusted_terminal_id, status, started_by_user_id,
          server_time_anchor_at, required_fiscal_revision,
          required_fiscal_fingerprint, verification_product_id,
          verification_product_fingerprint, pos_build)
       VALUES ($1, gen_random_uuid(), $2, $2, 'COMPLETED', $3,
               now(), 0, 'fp', 'prod', 'fp', '22190')
       RETURNING id`,
      [tenantAId, deviceAId, userAId],
    );

    const attemptB: Array<{ id: string }> = await adminDataSource.query(
      `INSERT INTO onboarding_activation_attempts
         (tenant_id, onboarding_session_id, candidate_terminal_id,
          trusted_terminal_id, status, started_by_user_id,
          server_time_anchor_at, required_fiscal_revision,
          required_fiscal_fingerprint, verification_product_id,
          verification_product_fingerprint, pos_build)
       VALUES ($1, gen_random_uuid(), $2, $2, 'COMPLETED', 'fixture',
               now(), 0, 'fp', 'prod', 'fp', '22190')
       RETURNING id`,
      [tenantBId, deviceBId],
    );

    const credARows: Array<{ id: string }> = await adminDataSource.query(
      `INSERT INTO device_sync_credentials
         (tenant_id, activation_attempt_id, renewal_secret_hash, scopes, version, status, expires_at)
       VALUES ($1, $2, 'hash-a', '["sync:pull", "sync:push"]'::jsonb, 1, 'ACTIVE', now() + interval '30 days')
       RETURNING id`,
      [tenantAId, attemptA[0].id],
    );
    credentialAId = credARows[0].id;

    const credBRows: Array<{ id: string }> = await adminDataSource.query(
      `INSERT INTO device_sync_credentials
         (tenant_id, activation_attempt_id, renewal_secret_hash, scopes, version, status, expires_at)
       VALUES ($1, $2, 'hash-b', '["sync:pull"]'::jsonb, 1, 'REVOKED', now() + interval '30 days')
       RETURNING id`,
      [tenantBId, attemptB[0].id],
    );
    credentialBId = credBRows[0].id;

    runtimeDataSource = new DataSource({
      type: 'postgres',
      host: postgresConnection.host,
      port: postgresConnection.port,
      username: fixture.runtimeRoleName,
      password: fixture.runtimeRolePassword,
      database: postgresConnection.database,
      schema: fixture.schema,
      entities: [
        __dirname + '/../**/*.entity{.ts,.js}',
        __dirname + '/../../**/*.entity{.ts,.js}',
      ],
      extra: {
        max: 4,
        allowExitOnIdle: true,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await runtimeDataSource.initialize();

    const moduleRef = await Test.createTestingModule({
      controllers: [EntitlementsController, EntitlementsDeviceController],
      providers: [
        JwtService,
        createIdentityJwtConfigProvider(),
        { provide: DEVICE_SYNC_JWT_CONFIG, useValue: DEVICE_SYNC_TEST_CONFIG },
        { provide: DataSource, useValue: runtimeDataSource },
        EntitlementsService,
        EntitlementOverridesService,
        TenantQuotaService,
        SyncTransportGuard,
        AuthGuard,
        AuthoritativeCurrentUserGuard,
        TenantInterceptor,
        CurrentUserAuthorizationService,
      ],
    }).compile();

    jwtService = moduleRef.get(JwtService);
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (runtimeDataSource?.isInitialized) {
      await runtimeDataSource.destroy();
    }
    if (adminDataSource?.isInitialized) {
      await adminDataSource.destroy();
    }
    if (fixture) {
      await fixture.close();
    }
  });

  it('serves tenantA snapshot over device transport (200) without human session and respects RLS', async () => {
    const deviceTokenA = signDeviceToken({
      sub: credentialAId,
      principal_type: DEVICE_SYNC_PRINCIPAL_TYPE_CLAIM,
      token_type: DEVICE_SYNC_TOKEN_TYPE,
      tenant_id: tenantAId,
      device_id: deviceAId,
      scopes: ['sync:pull'],
      credential_version: 1,
      jti: randomUUID(),
    });

    const res = await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/entitlements')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .expect(200);

    const body = res.body as {
      version: number;
      planCode: string;
      status: string;
      capabilities: string[];
    };
    expect(body.version).toBe(1);
    expect(body.planCode).toBe('OPERACION');
    expect(body.status).toBe('active');
    expect(body.capabilities).toContain('core.sales');
    expect(body.capabilities).toContain('core.inventory_simple');
  });

  it('rejects human JWT on the device entitlements route (401)', async () => {
    const humanToken = signIdentityJwtAccessToken(jwtService, {
      sub: userAId,
      email: 'owner-a@e2e.test',
      tenant_id: tenantAId,
      role: 'OWNER',
      is_active: true,
      security_version: 1,
    });

    await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/entitlements')
      .set('Authorization', `Bearer ${humanToken}`)
      .expect(401);
  });

  it('rejects REVOKED device credential on the device entitlements route (401)', async () => {
    const revokedToken = signDeviceToken({
      sub: credentialBId,
      principal_type: DEVICE_SYNC_PRINCIPAL_TYPE_CLAIM,
      token_type: DEVICE_SYNC_TOKEN_TYPE,
      tenant_id: tenantBId,
      device_id: deviceBId,
      scopes: ['sync:pull'],
      credential_version: 1,
      jti: randomUUID(),
    });

    await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/entitlements')
      .set('Authorization', `Bearer ${revokedToken}`)
      .expect(401);
  });

  it('rejects unauthenticated requests on the device entitlements route (401)', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/entitlements')
      .expect(401);
  });

  it('rejects device JWT on the human entitlements route GET /api/tenant/entitlements (401)', async () => {
    const deviceTokenA = signDeviceToken({
      sub: credentialAId,
      principal_type: DEVICE_SYNC_PRINCIPAL_TYPE_CLAIM,
      token_type: DEVICE_SYNC_TOKEN_TYPE,
      tenant_id: tenantAId,
      device_id: deviceAId,
      scopes: ['sync:pull'],
      credential_version: 1,
      jti: randomUUID(),
    });

    await request(app.getHttpServer())
      .get('/api/tenant/entitlements')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .expect(401);
  });

  it('keeps human GET /api/tenant/entitlements working with valid human JWT (200)', async () => {
    const humanToken = signIdentityJwtAccessToken(jwtService, {
      sub: userAId,
      email: 'owner-a@e2e.test',
      tenant_id: tenantAId,
      role: 'OWNER',
      is_active: true,
      security_version: 1,
    });

    const res = await request(app.getHttpServer())
      .get('/api/tenant/entitlements')
      .set('Authorization', `Bearer ${humanToken}`)
      .set('x-tenant-id', tenantAId)
      .expect(200);

    const body = res.body as { planCode: string; status: string };
    expect(body.planCode).toBe('OPERACION');
    expect(body.status).toBe('active');
  });
});
