import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { createMigrationBuiltSchemaFixture } from '../../../../test/support/migration-built-schema.helper';
import { ChangeLog } from '../../audit/entities/change-log.entity';
import { ChangeLogService } from '../../audit/change-log.service';
import { type DeviceSyncJwtConfig } from '../../identity/config/device-sync-jwt.config';
import { DeviceSyncCredential } from '../../identity/entities/device-sync-credential.entity';
import { DeviceSyncCredentialEvent } from '../../identity/entities/device-sync-credential-event.entity';
import { DeviceSyncCredentialService } from '../../identity/services/device-sync-credential.service';
import { Tenant } from '../../tenant/entities/tenant.entity';
import {
  ActivationAttempt,
  ActivationAttemptStatus,
} from '../entities/activation-attempt.entity';
import {
  ActivationCheckCode,
  ActivationCheckResult,
  ActivationCheckStatus,
} from '../entities/activation-check-result.entity';
import {
  ActivationFollowUp,
  ActivationFollowUpStatus,
} from '../entities/activation-follow-up.entity';
import { FiscalConfigRevision } from '../entities/fiscal-config-revision.entity';
import { OnboardingSession } from '../entities/onboarding-session.entity';
import { ActivationService } from './activation.service';
import { FiscalConfigVersionService } from './fiscal-config-version.service';
import { OnboardingCatalogService } from './onboarding-catalog.service';
import { type OnboardingReadinessEvaluator } from './onboarding-readiness.evaluator';
import { type OnboardingSessionService } from './onboarding-session.service';
import { type OnboardingStateReconciler } from './onboarding-state.reconciler';

/**
 * Issue #1080 — Zero-mock real-PostgreSQL DB test for BYOD no-printer
 * activation (`PASS_WITH_WARNING` + `BYOD_NO_PRINTER_CONFIGURED` follow-up +
 * `device_sync_credentials` provisioning).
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

describe('ActivationService BYOD no-printer (Real PostgreSQL DB, #1080)', () => {
  jest.setTimeout(180_000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let adminDataSource: DataSource;
  let runtimeDataSource: DataSource;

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

    runtimeDataSource = new DataSource({
      type: 'postgres',
      host: postgresConnection.host,
      port: postgresConnection.port,
      username: fixture.runtimeRoleName,
      password: fixture.runtimeRolePassword,
      database: postgresConnection.database,
      schema: fixture.schema,
      entities: [
        __dirname + '/../../**/*.entity{.ts,.js}',
        __dirname + '/../../../**/*.entity{.ts,.js}',
      ],
      extra: {
        max: 4,
        allowExitOnIdle: true,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await runtimeDataSource.initialize();
  });

  afterAll(async () => {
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

  it('finalizes V2 BYOD no-printer attempt as PASS_WITH_WARNING, creates BYOD_NO_PRINTER_CONFIGURED follow-up, and provisions device_sync_credentials', async () => {
    const tenantId = randomUUID();
    const userId = randomUUID();
    const sessionId = randomUUID();
    const attemptId = randomUUID();
    const terminalId = 'byod-s23-e2e-1080';

    await adminDataSource.query(
      `INSERT INTO tenants (id, name, slug, ruc, is_active)
       VALUES ($1, 'Cafe BYOD E2E', 'cafe-byod-e2e', 'J0310000001080', true)`,
      [tenantId],
    );
    await adminDataSource.query(
      `INSERT INTO users (id, tenant_id, name, email, role, is_active, security_version)
       VALUES ($1, $2, 'Owner BYOD', 'owner@byod.test', 'OWNER', true, 1)`,
      [userId, tenantId],
    );
    await adminDataSource.query(
      `INSERT INTO onboarding_sessions
         (id, tenant_id, lifecycle_state, sale_ready_first_at, measurement_eligible, legacy_baseline, optimistic_version)
       VALUES ($1, $2, 'ACTIVATION_IN_PROGRESS', now(), true, false, 1)`,
      [sessionId, tenantId],
    );
    await adminDataSource.query(
      `INSERT INTO onboarding_activation_attempts
         (id, tenant_id, onboarding_session_id, candidate_terminal_id,
          trusted_terminal_id, status, started_by_user_id,
          server_time_anchor_at, required_fiscal_revision,
          required_fiscal_fingerprint, verification_product_id,
          verification_product_fingerprint, pos_build, contract_version,
          warnings_count)
       VALUES ($1, $2, $3, $4, $4, 'IN_PROGRESS', $5,
               now(), 0, 'fp', 'prod', 'fp', '22190', 2, 0)`,
      [attemptId, tenantId, sessionId, terminalId, userId],
    );

    const fiscalService = new FiscalConfigVersionService(
      runtimeDataSource.getRepository(FiscalConfigRevision),
      runtimeDataSource.getRepository(Tenant),
      runtimeDataSource,
    );
    const catalogService = new OnboardingCatalogService(
      runtimeDataSource,
      {
        ensureOnboardingStarted: jest.fn(),
      } as unknown as OnboardingSessionService,
      {
        evaluate: jest.fn().mockResolvedValue({ saleReady: true }),
      } as unknown as OnboardingReadinessEvaluator,
      { reconcile: jest.fn() } as unknown as OnboardingStateReconciler,
    );
    const deviceSyncCredentialService = new DeviceSyncCredentialService(
      runtimeDataSource,
      runtimeDataSource.getRepository(DeviceSyncCredential),
      runtimeDataSource.getRepository(DeviceSyncCredentialEvent),
      runtimeDataSource.getRepository(ActivationAttempt),
      new JwtService({}),
      DEVICE_SYNC_TEST_CONFIG,
    );
    const activationService = new ActivationService(
      runtimeDataSource.getRepository(ActivationAttempt),
      runtimeDataSource.getRepository(ActivationCheckResult),
      runtimeDataSource.getRepository(ActivationFollowUp),
      runtimeDataSource.getRepository(OnboardingSession),
      fiscalService,
      catalogService,
      {
        evaluate: jest.fn().mockResolvedValue({ saleReady: true }),
      } as unknown as OnboardingReadinessEvaluator,
      runtimeDataSource,
      new ChangeLogService(
        runtimeDataSource.getRepository(ChangeLog),
        runtimeDataSource,
      ),
      undefined,
      deviceSyncCredentialService,
    );

    const devicePrincipal = {
      tenantId,
      deviceId: terminalId,
      terminalId,
      userId,
    };

    const passCodes: readonly ActivationCheckCode[] = [
      ActivationCheckCode.TERMINAL_LINKED,
      ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
      ActivationCheckCode.AUTHORIZED_USER_LOCAL,
      ActivationCheckCode.SQLITE_DURABILITY,
      ActivationCheckCode.OUTBOX_DURABLE,
      ActivationCheckCode.POST_RECONNECT_SYNC,
    ];
    for (const code of passCodes) {
      await activationService.ingestCheck(
        attemptId,
        { checkCode: code, status: ActivationCheckStatus.PASS },
        devicePrincipal,
      );
    }

    await activationService.ingestCheck(
      attemptId,
      {
        checkCode: ActivationCheckCode.VERIFICATION_SEQUENCE_DRY_RUN,
        status: ActivationCheckStatus.PASS,
        detailsSanitizedJson: { proposedSequence: 1 },
      },
      devicePrincipal,
    );

    const noPrinterDetails = {
      driverType: 'NONE',
      noPrinterMode: true,
      simulated: false,
      isReady: false,
    };
    await activationService.ingestCheck(
      attemptId,
      {
        checkCode: ActivationCheckCode.PRINTER_AVAILABLE,
        status: ActivationCheckStatus.WARNING,
        evidenceType: 'BYOD_NO_PRINTER_EXPLICIT',
        evidenceRef: 'NO_PRINTER_CONFIGURED',
        detailsSanitizedJson: noPrinterDetails,
      },
      devicePrincipal,
    );
    await activationService.ingestCheck(
      attemptId,
      {
        checkCode: ActivationCheckCode.NON_FISCAL_TEST_PRINT,
        status: ActivationCheckStatus.WARNING,
        evidenceType: 'BYOD_NO_PRINTER_EXPLICIT',
        evidenceRef: 'NO_PRINTER_CONFIGURED',
        detailsSanitizedJson: {
          ...noPrinterDetails,
          testPrintExecuted: false,
          success: false,
        },
      },
      devicePrincipal,
    );

    const finalized = await activationService.finalizeActivation(
      tenantId,
      attemptId,
      userId,
    );
    expect(finalized.status).toBe(ActivationAttemptStatus.PASS_WITH_WARNING);
    expect(finalized.warningsCount).toBe(2);

    const followUps: Array<{
      warning_code: string;
      status: string;
      closure_evidence_ref: string | null;
    }> = await adminDataSource.query(
      `SELECT warning_code, status, closure_evidence_ref
         FROM onboarding_activation_follow_ups
        WHERE tenant_id = $1 AND activation_attempt_id = $2`,
      [tenantId, attemptId],
    );
    expect(followUps).toHaveLength(1);
    expect(followUps[0].warning_code).toBe('BYOD_NO_PRINTER_CONFIGURED');
    expect(followUps[0].status).toBe(ActivationFollowUpStatus.OPEN);
    expect(followUps[0].closure_evidence_ref).toBe('NO_PRINTER_CONFIGURED');

    const provisioned = await activationService.provisionDeviceCredential(
      tenantId,
      attemptId,
    );
    expect(provisioned.status).toBe('PENDING');
    expect(provisioned.renewalSecret).toBeTruthy();
  });
});
