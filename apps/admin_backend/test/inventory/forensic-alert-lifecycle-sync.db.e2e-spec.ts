import { createHash, randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import {
  provisionDeviceSyncCredential,
  signDeviceSyncAccessToken,
  type ProvisionedDeviceSyncCredential,
} from '../support/device-sync-e2e.helper';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import { User } from '../../src/modules/identity/entities/user.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { DeviceSyncCredential } from '../../src/modules/identity/entities/device-sync-credential.entity';
import { ActivationAttempt } from '../../src/modules/onboarding/entities/activation-attempt.entity';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import { DEVICE_SYNC_JWT_CONFIG } from '../../src/modules/identity/config/device-sync-jwt.config';
import { HumanAuthorizationModule } from '../../src/modules/identity/human-authorization/human-authorization.module';
import {
  canonicalizeOhac,
  ohacDigest,
} from '../../src/modules/identity/human-authorization/contracts/canonical';
import type { OhacAssertionV1 } from '../../src/modules/identity/human-authorization/contracts/assertion.v1';
import { ForensicAlert } from '../../src/modules/inventory/entities/forensic-alert.entity';
import { ForensicAlertLifecycleEvent } from '../../src/modules/inventory/entities/forensic-alert-lifecycle-event.entity';
import { ForensicAlertLifecycleSyncController } from '../../src/modules/inventory/controllers/forensic-alert-lifecycle-sync.controller';
import { ForensicAlertLifecycleSyncService } from '../../src/modules/inventory/services/forensic-alert-lifecycle-sync.service';
import {
  buildForensicAlertLifecycleCanonicalPayload,
  FORENSIC_ALERT_LIFECYCLE_OPERATION_TYPE,
  FORENSIC_ALERT_LIFECYCLE_PERMISSION,
  FORENSIC_ALERT_LIFECYCLE_SCHEMA,
  type ForensicAlertLifecycleTransition,
} from '../../src/modules/inventory/contracts/forensic-alert-lifecycle.v1';

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const jwtConfig = {
  secret: 'test-only-device-sync-secret-at-least-32-bytes',
  issuer: 'omnifood-admin-device-sync',
  audience: 'omnifood-pos-device-sync',
  accessTokenTtlSeconds: 900,
  renewalTtlSeconds: 2592000,
  clockToleranceSeconds: 5,
  algorithm: 'HS256' as const,
};

const POS_BUILD = 'pos-build-492';
const BACKEND_BUILD = 'backend-build-492';
const DEVICE_ID = 'TERM-492-E2E';

describe('forensic alert lifecycle sync (#492, real PostgreSQL + forced RLS + OHAC)', () => {
  jest.setTimeout(240000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;
  let app: INestApplication<App>;
  // Issue #492 (T7 verifier finding): production mounts the HTTP API under
  // the `api` global prefix; this app proves the device route is reachable
  // at `/api/v1/sync/forensic-alerts/lifecycle` in that configuration.
  let apiApp: INestApplication<App>;
  let provisionedA: ProvisionedDeviceSyncCredential;
  let deviceTokenA: string;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const managerUserId = randomUUID();
  const cashierUserId = randomUUID();
  const epochDigest =
    'sha256:' + createHash('sha256').update('epoch-492').digest('hex');

  let localSeqCounter = 1;

  function buildSignedAssertion(params: {
    operationDigest: string;
    authorizerUserId?: string;
    operatorUserId?: string;
    authorizerRole?: 'OWNER' | 'MANAGER' | 'CASHIER' | 'WAITER';
    permissionsUsed?: string[];
    terminalId?: string;
    assertionId?: string;
  }): OhacAssertionV1 {
    const bodyWithoutDigest = {
      schema: 'ohac.assertion.v1' as const,
      assertionId: params.assertionId ?? randomUUID(),
      tenantId: tenantAId,
      terminalId: params.terminalId ?? DEVICE_ID,
      deviceCredentialId: provisionedA.credentialId,
      deviceCredentialVersion: '1',
      epochSequence: '1',
      epochDigest,
      authorizerUserId: params.authorizerUserId ?? managerUserId,
      operatorUserId: params.operatorUserId ?? managerUserId,
      authorizerRole: params.authorizerRole ?? 'MANAGER',
      permissionsUsed: params.permissionsUsed ?? [
        FORENSIC_ALERT_LIFECYCLE_PERMISSION,
      ],
      operationType: FORENSIC_ALERT_LIFECYCLE_OPERATION_TYPE,
      operationSchema: FORENSIC_ALERT_LIFECYCLE_SCHEMA,
      operationDigest: params.operationDigest,
      localAuthorizationSequence: String(localSeqCounter++),
      localAuditId: randomUUID(),
      localAuditEntryHash:
        'sha256:' + createHash('sha256').update(randomUUID()).digest('hex'),
      posBuild: POS_BUILD,
      policySchema: 'ohac.staff-policy-epoch.v1',
      trustLevel: 'APPLICATION_SANDBOX_SOFTWARE' as const,
      authorizedAt: '2026-12-18T03:00:00Z',
    };
    const canonical = canonicalizeOhac(
      Buffer.from(JSON.stringify(bodyWithoutDigest), 'utf8'),
    );
    if (!canonical.ok) {
      throw new Error('Failed to canonicalize test assertion');
    }
    return {
      ...bodyWithoutDigest,
      digest: ohacDigest(canonical.value),
    };
  }

  function buildEventRecord(params: {
    alertId: string;
    transition?: ForensicAlertLifecycleTransition;
    note?: string;
    lifecycleEventId?: string;
    assertionId?: string;
    authorizerUserId?: string;
    operatorUserId?: string;
    authorizerRole?: 'OWNER' | 'MANAGER' | 'CASHIER' | 'WAITER';
    permissionsUsed?: string[];
    terminalId?: string;
    overrideOperationDigest?: string;
  }) {
    const lifecycleEventId = params.lifecycleEventId ?? randomUUID();
    const seq = String(localSeqCounter++);
    const op = {
      lifecycleEventId,
      idempotencyKey: lifecycleEventId,
      alertId: params.alertId,
      requestedTransition: params.transition ?? 'acknowledged',
      note: params.note ?? '  Revisado en turno nocturno\r\n ',
      posActedAt: '2026-12-18T03:00:00Z',
      localMonotonicSeq: seq,
      operatorUserId: params.operatorUserId ?? managerUserId,
      authorizerUserId: params.authorizerUserId ?? managerUserId,
      sourceAlertVersion: '1',
    };
    const built = buildForensicAlertLifecycleCanonicalPayload(op);
    if (!built.ok) {
      throw new Error('Invalid test operation');
    }
    const assertion = buildSignedAssertion({
      operationDigest: params.overrideOperationDigest ?? built.digest,
      assertionId: params.assertionId,
      authorizerUserId: params.authorizerUserId ?? managerUserId,
      operatorUserId: params.operatorUserId ?? managerUserId,
      authorizerRole: params.authorizerRole ?? 'MANAGER',
      permissionsUsed: params.permissionsUsed,
      terminalId: params.terminalId,
    });
    return { operation: op, assertion };
  }

  async function seedAlert(tenantId: string, resolvedAt: Date | null = null) {
    const id = randomUUID();
    await admin.query(
      `INSERT INTO forensic_alerts
         (id, tenant_id, alert_type, severity, message, resolved_at, lifecycle_status, created_at)
       VALUES ($1, $2, 'LARGE_SHRINKAGE', 'HIGH', 'Merma detectada', $3, $4, now())`,
      [id, tenantId, resolvedAt, resolvedAt ? 'resolved' : 'active'],
    );
    return id;
  }

  beforeAll(async () => {
    process.env.OMNIFOOD_BACKEND_BUILD = BACKEND_BUILD;

    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'forensic_alerts',
        'forensic_alert_lifecycle_events',
        'human_auth_policy_epochs',
        'human_auth_verification_events',
        'device_sync_credentials',
      ],
    });

    admin = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema: fixture.schema,
      synchronize: false,
      extra: {
        allowExitOnIdle: true,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await admin.initialize();

    for (const [id, label] of [
      [tenantAId, 'Alerts 492 Tenant A'],
      [tenantBId, 'Alerts 492 Tenant B'],
    ] as const) {
      await admin.query(
        `INSERT INTO tenants (id, name, slug, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, true, now(), now())`,
        [id, label, normalizeTenantSlug(`${label}-${id.slice(0, 8)}`)],
      );
    }

    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, role, is_active)
       VALUES ($1, $2, 'Manager 492', 'manager-492@test.local', 'MANAGER', true),
              ($3, $2, 'Cashier 492', 'cashier-492@test.local', 'CASHIER', true)`,
      [managerUserId, tenantAId, cashierUserId],
    );

    provisionedA = await provisionDeviceSyncCredential(admin, {
      tenantId: tenantAId,
      deviceId: DEVICE_ID,
      schema: fixture.schema,
    });

    // Seed OHAC cohort + policy epoch + ack floor for tenantAId / DEVICE_ID.
    await admin.query(
      `INSERT INTO human_auth_rollout_cohorts
         (tenant_id, pos_build, backend_build, policy_schema, assertion_schema,
          enabled, owner_acceptance_actor_id, owner_acceptance_ref, owner_acceptance_at)
       VALUES ($1, $2, $3, 'ohac.staff-policy-snapshot.v1',
               'ohac.assertion.v1', TRUE, $4, 'e2e-492', CURRENT_TIMESTAMP)`,
      [tenantAId, POS_BUILD, BACKEND_BUILD, managerUserId],
    );

    const epochPayload = {
      schema: 'ohac.staff-policy-epoch.v1',
      tenantId: tenantAId,
      sequence: '1',
      policyEntries: [
        {
          userId: managerUserId,
          role: 'MANAGER',
          status: 'ACTIVE',
          permissions: [FORENSIC_ALERT_LIFECYCLE_PERMISSION],
        },
        {
          userId: cashierUserId,
          role: 'CASHIER',
          status: 'ACTIVE',
          permissions: [],
        },
      ],
    };

    await admin.query(
      `INSERT INTO human_auth_policy_epochs
         (tenant_id, terminal_id, schema, sequence, previous_sequence,
          previous_digest, publisher_backend_build, target_pos_build,
          minimum_assertion_schema, cohort_decision, digest, payload)
       VALUES ($1, $2, 'ohac.staff-policy-epoch.v1', '1', '0', 'GENESIS',
               $3, $4, 'ohac.assertion.v1', 'ELIGIBLE', $5, $6)`,
      [
        tenantAId,
        DEVICE_ID,
        BACKEND_BUILD,
        POS_BUILD,
        epochDigest,
        epochPayload,
      ],
    );

    await admin.query(
      `INSERT INTO human_auth_terminal_ack_floor
         (tenant_id, terminal_id, sequence, digest, revision, updated_at)
       VALUES ($1, $2, '1', $3, 1, CURRENT_TIMESTAMP)`,
      [tenantAId, DEVICE_ID, epochDigest],
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({
          secret: jwtConfig.secret,
          signOptions: {
            expiresIn: '15m',
            issuer: jwtConfig.issuer,
            audience: jwtConfig.audience,
          },
        }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          ...postgresConnection,
          username: fixture.runtimeRoleName,
          password: fixture.runtimeRolePassword,
          autoLoadEntities: true,
          entities: [
            Tenant,
            User,
            SecurityProfile,
            DeviceSyncCredential,
            ActivationAttempt,
            ForensicAlert,
            ForensicAlertLifecycleEvent,
          ],
          synchronize: false,
          extra: {
            allowExitOnIdle: true,
            options: `-c search_path=${fixture.schema},public`,
          },
        }),
        TypeOrmModule.forFeature([
          DeviceSyncCredential,
          ForensicAlert,
          ForensicAlertLifecycleEvent,
        ]),
        HumanAuthorizationModule,
      ],
      controllers: [ForensicAlertLifecycleSyncController],
      providers: [
        ForensicAlertLifecycleSyncService,
        SyncTransportGuard,
        Reflector,
        { provide: DEVICE_SYNC_JWT_CONFIG, useValue: jwtConfig },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    apiApp = moduleRef.createNestApplication();
    apiApp.setGlobalPrefix('api');
    apiApp.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await apiApp.init();

    deviceTokenA = signDeviceSyncAccessToken(app, provisionedA);
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
      if (apiApp) await apiApp.close();
      if (admin?.isInitialized) {
        await admin.transaction(async (manager) => {
          await manager.query("SELECT set_config('app.tenant_id', $1, true)", [
            tenantAId,
          ]);
          await manager.query(
            `DELETE FROM device_sync_credentials WHERE tenant_id = $1`,
            [tenantAId],
          );
        });
        await admin.destroy();
      }
      if (fixture) await fixture.close();
    } finally {
      delete process.env.OMNIFOOD_BACKEND_BUILD;
    }
  });

  it('applies active -> acknowledged -> resolved monotonically and appends immutable events', async () => {
    const alertId = await seedAlert(tenantAId);
    const ackRecord = buildEventRecord({
      alertId,
      transition: 'acknowledged',
      note: '  Revisado por turno \r\n',
    });

    const ackRes = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [ackRecord] });

    expect(ackRes.status).toBe(201);
    expect(ackRes.body.receipts).toHaveLength(1);
    expect(ackRes.body.receipts[0]).toMatchObject({
      lifecycleEventId: ackRecord.operation.lifecycleEventId,
      outcome: 'applied',
      reasonCode: null,
      projectedStatus: 'acknowledged',
    });
    expect(Number(ackRes.body.receipts[0].acceptanceSeq)).toBeGreaterThan(0);

    const resolveRecord = buildEventRecord({
      alertId,
      transition: 'resolved',
      note: 'Merma justificada y cerrada',
    });

    const resRes = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [resolveRecord] });

    expect(resRes.status).toBe(201);
    expect(resRes.body.receipts[0]).toMatchObject({
      outcome: 'applied',
      projectedStatus: 'resolved',
    });

    const alertRow = (
      await admin.query(`SELECT * FROM forensic_alerts WHERE id = $1`, [
        alertId,
      ])
    )[0];
    expect(alertRow['lifecycle_status']).toBe('resolved');
    expect(alertRow['acknowledged_note']).toBe('Revisado por turno');
    expect(alertRow['resolved_note']).toBe('Merma justificada y cerrada');
    expect(alertRow['resolved_by_actor_id']).toBe(managerUserId);
    expect(alertRow['resolved_at']).not.toBeNull();

    const events = await admin.query(
      `SELECT requested_transition, receipt_outcome, projected_status_after, terminal_id
         FROM forensic_alert_lifecycle_events
        WHERE alert_id = $1
        ORDER BY acceptance_seq ASC`,
      [alertId],
    );
    expect(events).toHaveLength(2);
    expect(events[0]['terminal_id']).toBe(DEVICE_ID);
    expect(events[1]['requested_transition']).toBe('resolved');
  });

  it('returns the original receipt on exact duplicate retry and rejects conflicting replay', async () => {
    const alertId = await seedAlert(tenantAId);
    const eventId = randomUUID();
    const assertionId = randomUUID();
    const first = buildEventRecord({
      alertId,
      transition: 'acknowledged',
      note: 'Primera entrega',
      lifecycleEventId: eventId,
      assertionId,
    });

    const r1 = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [first] });
    expect(r1.status).toBe(201);
    expect(r1.body.receipts[0].outcome).toBe('applied');

    // Exact duplicate retry → idempotent return of original receipt.
    const r2 = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [first] });
    expect(r2.status).toBe(201);
    expect(r2.body.receipts[0]).toEqual(r1.body.receipts[0]);

    // Same idempotencyKey with different note/digest → REPLAY_OR_CONFLICT.
    const conflictIdem = buildEventRecord({
      alertId,
      transition: 'acknowledged',
      note: 'Nota alterada',
      lifecycleEventId: eventId,
    });
    const r3 = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [conflictIdem] });
    expect(r3.status).toBe(201);
    expect(r3.body.receipts[0]).toMatchObject({
      outcome: 'rejected_permanent',
      reasonCode: 'REPLAY_OR_CONFLICT',
    });

    // Same assertionId with different idempotencyKey → OHAC_ASSERTION_REPLAY.
    const conflictAssertion = buildEventRecord({
      alertId,
      transition: 'resolved',
      note: 'Reuso de assertion',
      assertionId,
    });
    const r4 = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [conflictAssertion] });
    expect(r4.status).toBe(201);
    expect(r4.body.receipts[0]).toMatchObject({
      outcome: 'rejected_permanent',
      reasonCode: 'OHAC_ASSERTION_REPLAY',
    });
  });

  it('retains stale offline acknowledgement as accepted_no_effect when alert is already resolved', async () => {
    const alertId = await seedAlert(tenantAId, new Date());
    const staleAck = buildEventRecord({
      alertId,
      transition: 'acknowledged',
      note: 'Acuse tardío offline',
    });

    const res = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [staleAck] });

    expect(res.status).toBe(201);
    expect(res.body.receipts[0]).toMatchObject({
      outcome: 'accepted_no_effect',
      projectedStatus: 'resolved',
    });

    const alertRow = (
      await admin.query(
        `SELECT lifecycle_status FROM forensic_alerts WHERE id = $1`,
        [alertId],
      )
    )[0];
    expect(alertRow['lifecycle_status']).toBe('resolved');
  });

  it('returns identical non-disclosing receipt for missing and cross-tenant alerts and enforces RLS', async () => {
    const missingId = randomUUID();
    const tenantBAlertId = await seedAlert(tenantBId);

    const missingRec = buildEventRecord({
      alertId: missingId,
      transition: 'acknowledged',
      note: 'Alerta inexistente',
    });
    const crossRec = buildEventRecord({
      alertId: tenantBAlertId,
      transition: 'acknowledged',
      note: 'Intento cross-tenant',
    });

    const res = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [missingRec, crossRec] });

    expect(res.status).toBe(201);
    expect(res.body.receipts[0]).toMatchObject({
      outcome: 'rejected_permanent',
      reasonCode: 'ALERT_NOT_AVAILABLE',
      projectedStatus: null,
      acceptanceSeq: null,
    });
    expect(res.body.receipts[1]).toMatchObject({
      outcome: 'rejected_permanent',
      reasonCode: 'ALERT_NOT_AVAILABLE',
      projectedStatus: null,
      acceptanceSeq: null,
    });

    // Tenant B's alert stays untouched.
    const rowB = (
      await admin.query(
        `SELECT lifecycle_status FROM forensic_alerts WHERE id = $1`,
        [tenantBAlertId],
      )
    )[0];
    expect(rowB['lifecycle_status']).toBe('active');
  });

  it('rejects invalid OHAC assertions (forged digest, CASHIER role, wrong terminal) and processes partial batches independently', async () => {
    const validAlertId = await seedAlert(tenantAId);
    const untouchedAlertId = await seedAlert(tenantAId);

    const badDigest = buildEventRecord({
      alertId: untouchedAlertId,
      transition: 'acknowledged',
      note: 'Digest alterado',
      overrideOperationDigest: 'sha256:' + '0'.repeat(64),
    });
    const cashierDenied = buildEventRecord({
      alertId: untouchedAlertId,
      transition: 'acknowledged',
      note: 'Cajero sin permiso',
      authorizerUserId: cashierUserId,
      authorizerRole: 'CASHIER',
      permissionsUsed: [FORENSIC_ALERT_LIFECYCLE_PERMISSION],
    });
    const wrongTerminal = buildEventRecord({
      alertId: untouchedAlertId,
      transition: 'acknowledged',
      note: 'Terminal falsa',
      terminalId: 'SPOOFED-TERM',
    });
    const validResolve = buildEventRecord({
      alertId: validAlertId,
      transition: 'resolved',
      note: 'Resolución válida en lote mixto',
    });

    const res = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({
        events: [badDigest, cashierDenied, wrongTerminal, validResolve],
      });

    expect(res.status).toBe(201);
    expect(res.body.receipts).toHaveLength(4);
    expect(res.body.receipts[0].outcome).toBe('rejected_permanent');
    expect(res.body.receipts[1].outcome).toBe('rejected_permanent');
    expect(res.body.receipts[2].outcome).toBe('rejected_permanent');
    expect(res.body.receipts[3]).toMatchObject({
      outcome: 'applied',
      projectedStatus: 'resolved',
    });

    const untouchedRow = (
      await admin.query(
        `SELECT lifecycle_status FROM forensic_alerts WHERE id = $1`,
        [untouchedAlertId],
      )
    )[0];
    expect(untouchedRow['lifecycle_status']).toBe('active');
  });

  it('rejects system-only superseded transitions', async () => {
    const alertId = await seedAlert(tenantAId);
    const id = randomUUID();
    const record = buildEventRecord({
      alertId,
      transition: 'resolved',
      note: 'Intentar superseded',
      lifecycleEventId: id,
    });
    (record.operation as { requestedTransition: string }).requestedTransition =
      'superseded';

    const res = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [record] });

    expect(res.status).toBe(201);
    expect(res.body.receipts[0]).toMatchObject({
      outcome: 'rejected_permanent',
      reasonCode: 'INVALID_CANONICAL_OPERATION',
    });
  });

  it('serves the lifecycle route under the production /api global prefix', async () => {
    const alertId = await seedAlert(tenantAId);
    const record = buildEventRecord({
      alertId,
      transition: 'acknowledged',
      note: 'Ruta con prefijo de produccion',
    });

    const mounted = await request(apiApp.getHttpServer())
      .post('/api/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [record] });
    expect(mounted.status).toBe(201);
    expect(mounted.body.receipts[0]).toMatchObject({
      outcome: 'applied',
      projectedStatus: 'acknowledged',
    });

    // The unprefixed path is not mounted in the production configuration.
    const unprefixed = await request(apiApp.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [record] });
    expect(unprefixed.status).toBe(404);
  });

  it('ignores forged body-supplied actor labels; identity comes from the DeviceSync principal + OHAC', async () => {
    const alertId = await seedAlert(tenantAId);
    const lifecycleEventId = randomUUID();
    // The operation body labels operator/authorizer as the CASHIER (who has
    // no lifecycle permission); the signed OHAC assertion is the MANAGER.
    // Body labels are never authority (S3): the backend must admit the
    // operation through the verified assertion facts and store the
    // assertion-derived actor identity.
    const op = {
      lifecycleEventId,
      idempotencyKey: lifecycleEventId,
      alertId,
      requestedTransition: 'acknowledged' as const,
      note: 'Etiquetas falsificadas en el cuerpo',
      posActedAt: '2026-12-18T03:00:00Z',
      localMonotonicSeq: String(localSeqCounter++),
      operatorUserId: cashierUserId,
      authorizerUserId: cashierUserId,
      sourceAlertVersion: '1',
    };
    const built = buildForensicAlertLifecycleCanonicalPayload(op);
    if (!built.ok) {
      throw new Error('Invalid forged-label operation');
    }
    const record = {
      operation: op,
      assertion: buildSignedAssertion({
        operationDigest: built.digest,
        authorizerUserId: managerUserId,
        operatorUserId: managerUserId,
        authorizerRole: 'MANAGER' as const,
      }),
    };

    const res = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [record] });

    expect(res.status).toBe(201);
    expect(res.body.receipts[0]).toMatchObject({
      outcome: 'applied',
      projectedStatus: 'acknowledged',
    });

    const eventRow = (
      await admin.query(
        `SELECT operator_user_id, authorizer_user_id, authorizer_role, terminal_id
           FROM forensic_alert_lifecycle_events
          WHERE id = $1`,
        [lifecycleEventId],
      )
    )[0];
    // Persisted identity comes from the verified OHAC facts, not the body.
    expect(eventRow['operator_user_id']).toBe(managerUserId);
    expect(eventRow['authorizer_user_id']).toBe(managerUserId);
    expect(eventRow['authorizer_role']).toBe('MANAGER');
    expect(eventRow['terminal_id']).toBe(DEVICE_ID);

    const alertRow = (
      await admin.query(
        `SELECT acknowledged_by_actor_id, lifecycle_status
           FROM forensic_alerts WHERE id = $1`,
        [alertId],
      )
    )[0];
    expect(alertRow['acknowledged_by_actor_id']).toBe(managerUserId);
    expect(alertRow['lifecycle_status']).toBe('acknowledged');
  });

  it('applies a direct active -> resolved transition without an intermediate acknowledgement', async () => {
    const alertId = await seedAlert(tenantAId);
    const record = buildEventRecord({
      alertId,
      transition: 'resolved',
      note: 'Resolucion directa desde activa',
    });

    const res = await request(app.getHttpServer())
      .post('/v1/sync/forensic-alerts/lifecycle')
      .set('Authorization', `Bearer ${deviceTokenA}`)
      .send({ events: [record] });

    expect(res.status).toBe(201);
    expect(res.body.receipts[0]).toMatchObject({
      outcome: 'applied',
      projectedStatus: 'resolved',
    });

    const alertRow = (
      await admin.query(
        `SELECT lifecycle_status, resolved_at, resolved_note, acknowledged_at, acknowledged_note
           FROM forensic_alerts WHERE id = $1`,
        [alertId],
      )
    )[0];
    expect(alertRow['lifecycle_status']).toBe('resolved');
    expect(alertRow['resolved_at']).not.toBeNull();
    expect(alertRow['resolved_note']).toBe('Resolucion directa desde activa');
    // No acknowledgement step ever happened.
    expect(alertRow['acknowledged_at']).toBeNull();
    expect(alertRow['acknowledged_note']).toBeNull();
  });
});
