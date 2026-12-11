import { createPublicKey, randomUUID, verify } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { runInTenantTransaction } from '../../src/core/database/tenant-transaction';
import {
  DEVICE_SYNC_JWT_CONFIG,
  type DeviceSyncJwtConfig,
} from '../../src/modules/identity/config/device-sync-jwt.config';
import { DeviceSyncCredential } from '../../src/modules/identity/entities/device-sync-credential.entity';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import {
  DEVICE_SYNC_PRINCIPAL_TYPE_CLAIM,
  DEVICE_SYNC_TOKEN_TYPE,
  type DeviceSyncJwtClaims,
} from '../../src/modules/identity/security/jwt-token.types';
import { LicensingConfigModule } from '../../src/modules/licensing/config/licensing.config';
import { TenantLicenseEvent } from '../../src/modules/licensing/entities/tenant-license-event.entity';
import { TenantLicenseState } from '../../src/modules/licensing/entities/tenant-license-state.entity';
import { TerminalHardwareCustody } from '../../src/modules/licensing/entities/terminal-hardware-custody.entity';
import {
  LicenseSigningService,
  serializeLicenseLeasePayload,
} from '../../src/modules/licensing/license-signing.service';
import { LicensingDeviceController } from '../../src/modules/licensing/licensing-device.controller';
import { LicensingService } from '../../src/modules/licensing/licensing.service';
import type { SignedLicenseLeaseDto } from '../../src/modules/licensing/licensing.types';
import {
  createIdentityJwtConfigProvider,
  signIdentityJwtAccessToken,
} from '../support/identity-jwt-test.fixture';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';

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

describe('Offline License Lease & Custody real DB + HTTP E2E (issue #1008)', () => {
  jest.setTimeout(180_000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let adminDataSource: DataSource;
  let runtimeDataSource: DataSource;
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let licensingService: LicensingService;
  let signingService: LicenseSigningService;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const userAId = randomUUID();
  const deviceAId = 'pos-term-1008-a';
  const deviceBId = 'pos-term-1008-b';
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
       VALUES ($1, 'Tenant A 1008', 'tenant-a-1008'),
              ($2, 'Tenant B 1008', 'tenant-b-1008')`,
      [tenantAId, tenantBId],
    );

    await adminDataSource.query(
      `INSERT INTO users (id, tenant_id, name, email, role, is_active, security_version)
       VALUES ($1, $2, 'Owner A', 'owner-a-1008@e2e.test', 'OWNER', true, 1)`,
      [userAId, tenantAId],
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
       VALUES ($1, $2, 'hash-b', '["sync:pull"]'::jsonb, 1, 'ACTIVE', now() + interval '30 days')
       RETURNING id`,
      [tenantBId, attemptB[0].id],
    );
    credentialBId = credBRows[0].id;

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        JwtModule.register({}),
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: postgresConnection.host,
          port: postgresConnection.port,
          username: fixture.runtimeRoleName,
          password: fixture.runtimeRolePassword,
          database: postgresConnection.database,
          schema: fixture.schema,
          entities: [__dirname + '/../../src/**/*.entity{.ts,.js}'],
          extra: {
            max: 4,
            allowExitOnIdle: true,
            options: `-c search_path=${fixture.schema},public`,
          },
        }),
        TypeOrmModule.forFeature([
          TenantLicenseState,
          TenantLicenseEvent,
          TerminalHardwareCustody,
          DeviceSyncCredential,
        ]),
        LicensingConfigModule,
      ],
      controllers: [LicensingDeviceController],
      providers: [
        LicenseSigningService,
        LicensingService,
        SyncTransportGuard,
        {
          provide: DEVICE_SYNC_JWT_CONFIG,
          useValue: DEVICE_SYNC_TEST_CONFIG,
        },
        createIdentityJwtConfigProvider(),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    runtimeDataSource = moduleRef.get(DataSource);
    jwtService = moduleRef.get(JwtService);
    licensingService = moduleRef.get(LicensingService);
    signingService = moduleRef.get(LicenseSigningService);
  });

  afterAll(async () => {
    await app?.close();
    await adminDataSource?.destroy();
    await fixture?.close();
  });

  it('rejects unauthenticated and human-JWT requests on the device lease endpoint', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/license-lease')
      .expect(401);

    const humanJwt = signIdentityJwtAccessToken(jwtService, {
      sub: userAId,
      email: 'owner-a-1008@e2e.test',
      tenant_id: tenantAId,
      role: 'OWNER',
      is_active: true,
      security_version: 1,
    });

    await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/license-lease')
      .set('Authorization', `Bearer ${humanJwt}`)
      .expect(401);
  });

  it('issues a valid Ed25519-signed ACTIVE BYOD lease with 15d grace for an unconfigured tenant', async () => {
    const tokenA = signDeviceToken({
      sub: credentialAId,
      tenant_id: tenantAId,
      device_id: deviceAId,
      scopes: ['sync:pull'],
      credential_version: 1,
      token_type: DEVICE_SYNC_TOKEN_TYPE,
      principal_type: DEVICE_SYNC_PRINCIPAL_TYPE_CLAIM,
      jti: randomUUID(),
    });

    const res = await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/license-lease')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const signed = res.body as SignedLicenseLeaseDto;
    expect(signed.algorithm).toBe('Ed25519');
    expect(signed.payload.tenantId).toBe(tenantAId);
    expect(signed.payload.terminalId).toBe(deviceAId);
    expect(signed.payload.licenseStatus).toBe('ACTIVE');
    expect(signed.payload.ownershipMode).toBe('BYOD');
    expect(signed.payload.leaseVersion).toBe(1);
    expect(signed.payload.warningDays).toBe(5);

    const issuedMs = Date.parse(signed.payload.issuedAt);
    const graceMs = Date.parse(signed.payload.graceUntil);
    expect(graceMs - issuedMs).toBe(15 * 86_400_000);

    // Independently verify signature using raw 32-byte Ed25519 SPKI header
    const rawPub = Buffer.from(signingService.getPublicKeyBase64(), 'base64');
    const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
    const pubKey = createPublicKey({
      key: Buffer.concat([spkiPrefix, rawPub]),
      format: 'der',
      type: 'spki',
    });
    const canonical = serializeLicenseLeasePayload(signed.payload);
    expect(
      verify(
        null,
        Buffer.from(canonical, 'utf8'),
        pubKey,
        Buffer.from(signed.signature, 'base64'),
      ),
    ).toBe(true);
  });

  it('reflects terminal custody (LOANED/FINANCED) and tenant suspension in signed leases and append-only audit', async () => {
    await licensingService.upsertTerminalCustody({
      tenantId: tenantAId,
      terminalId: deviceAId,
      ownershipMode: 'LOANED',
      actor: 'ops@nhilos.com',
      reason: 'Equipo Q80 en comodato',
      serialNumber: 'SN-Q80-1008',
      hardwareModel: 'MIRAY Q80',
    });

    await licensingService.setTenantLicenseStatus({
      tenantId: tenantAId,
      licenseStatus: 'SUSPENDED',
      actor: 'cobranza@nhilos.com',
      reason: 'Mora > 30 días',
    });

    const tokenA = signDeviceToken({
      sub: credentialAId,
      tenant_id: tenantAId,
      device_id: deviceAId,
      scopes: ['sync:pull'],
      credential_version: 1,
      token_type: DEVICE_SYNC_TOKEN_TYPE,
      principal_type: DEVICE_SYNC_PRINCIPAL_TYPE_CLAIM,
      jti: randomUUID(),
    });

    const res = await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/license-lease')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const signed = res.body as SignedLicenseLeaseDto;
    expect(signed.payload.licenseStatus).toBe('SUSPENDED');
    expect(signed.payload.ownershipMode).toBe('LOANED');
    expect(signed.payload.leaseVersion).toBe(2);
    expect(signed.payload.graceUntil).toBe(signed.payload.issuedAt);
    expect(signingService.verifyLease(signed)).toBe(true);

    const events = await licensingService.listLicenseEvents(tenantAId);
    expect(events.map((e) => e.eventType)).toEqual([
      'STATUS_CHANGED',
      'CUSTODY_UPDATED',
    ]);
  });

  it('enforces append-only DB trigger on tenant_license_events and RLS isolation between tenants', async () => {
    // Tenant B still sees ACTIVE / BYOD even though Tenant A is SUSPENDED / LOANED
    const tokenB = signDeviceToken({
      sub: credentialBId,
      tenant_id: tenantBId,
      device_id: deviceBId,
      scopes: ['sync:pull'],
      credential_version: 1,
      token_type: DEVICE_SYNC_TOKEN_TYPE,
      principal_type: DEVICE_SYNC_PRINCIPAL_TYPE_CLAIM,
      jti: randomUUID(),
    });

    const resB = await request(app.getHttpServer())
      .get('/api/v1/sync/inbound/license-lease')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
    const leaseB = resB.body as SignedLicenseLeaseDto;
    expect(leaseB.payload.tenantId).toBe(tenantBId);
    expect(leaseB.payload.licenseStatus).toBe('ACTIVE');
    expect(leaseB.payload.ownershipMode).toBe('BYOD');

    // Runtime role under Tenant B context cannot read Tenant A's license state or custody
    await runInTenantTransaction(runtimeDataSource, tenantBId, async (mgr) => {
      const states = await mgr.find(TenantLicenseState);
      const custodies = await mgr.find(TerminalHardwareCustody);
      const events = await mgr.find(TenantLicenseEvent);
      expect(states).toHaveLength(0);
      expect(custodies).toHaveLength(0);
      expect(events).toHaveLength(0);
    });

    // Append-only trigger blocks UPDATE and DELETE on tenant_license_events
    // even for the schema-owner connection (and runtime role cannot touch rows either).
    await expect(
      adminDataSource.query(
        `UPDATE tenant_license_events SET reason = 'tampered' WHERE tenant_id = $1`,
        [tenantAId],
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      adminDataSource.query(
        `DELETE FROM tenant_license_events WHERE tenant_id = $1`,
        [tenantAId],
      ),
    ).rejects.toThrow(/append-only/);

    await runInTenantTransaction(runtimeDataSource, tenantAId, async (mgr) => {
      const remaining = await mgr.find(TenantLicenseEvent);
      expect(remaining).toHaveLength(2);
    });
  });
});
