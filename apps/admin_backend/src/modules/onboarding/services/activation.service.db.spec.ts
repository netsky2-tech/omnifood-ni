import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { TenantBrandAsset } from '../../tenant/entities/tenant-brand-asset.entity';
import {
  SystemParametersConfig,
  SystemParametersConfigActiveView,
} from '../../inventory/entities/system-parameters-config.entity';
import { Product, ProductType } from '../../inventory/entities/product.entity';
import { FiscalConfigRevision } from '../entities/fiscal-config-revision.entity';
import { VatExonerationCampaign } from '../entities/vat-exoneration-campaign.entity';
import {
  OnboardingSession,
  OnboardingLifecycleState,
} from '../entities/onboarding-session.entity';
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
import { ChangeLog } from '../../audit/entities/change-log.entity';
import { DeviceSyncCredential } from '../../identity/entities/device-sync-credential.entity';
import { TerminalRecoveryCode } from '../entities/terminal-recovery-code.entity';
import { TerminalReactivationChallenge } from '../entities/terminal-reactivation-challenge.entity';
import { ChangeLogService } from '../../audit/change-log.service';
import { Invoice } from '../../sales/entities/invoice.entity';
import { InvoiceItem } from '../../sales/entities/invoice-item.entity';
import { InvoiceItemModifier } from '../../sales/entities/invoice-item-modifier.entity';
import { Payment } from '../../sales/entities/payment.entity';
import { SupportOverrideAction } from '../dto/activation.dto';
import { ActivationService } from './activation.service';
import { FiscalConfigVersionService } from './fiscal-config-version.service';
import { OnboardingCatalogService } from './onboarding-catalog.service';
import { OnboardingSessionService } from './onboarding-session.service';
import { OnboardingReadinessEvaluator } from './onboarding-readiness.evaluator';
import { OnboardingStateReconciler } from './onboarding-state.reconciler';
import { ConflictException } from '@nestjs/common';
import { normalizeTenantSlug } from '../../tenant/tenant-slug';

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required for DB-backed service tests`);
  }
  return value;
}

function readPostgresPort(): number {
  const value = process.env.DB_PORT?.trim() ?? '5432';
  const port = Number(value);
  if (!Number.isInteger(port)) {
    throw new Error('DB_PORT must be a valid integer');
  }
  return port;
}

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: readPostgresPort(),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: getRequiredEnv('DB_PASSWORD'),
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

async function withIsolatedSchema(
  schemaPrefix: string,
  assertion: (ctx: { dataSource: DataSource; schema: string }) => Promise<void>,
): Promise<void> {
  const bootstrap = new DataSource({ type: 'postgres', ...postgresConnection });
  const schema = `${schemaPrefix}_${randomUUID().replace(/-/g, '')}`;
  let dataSource: DataSource | null = null;

  try {
    await bootstrap.initialize();
    await bootstrap.query(`CREATE SCHEMA "${schema}"`);

    dataSource = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema,
      entities: [
        Tenant,
        // P3 slice 1: the snapshot reads the logo sha256 REFERENCE.
        TenantBrandAsset,
        SystemParametersConfig,
        SystemParametersConfigActiveView,
        FiscalConfigRevision,
        VatExonerationCampaign,
        Product,
        OnboardingSession,
        ActivationAttempt,
        ActivationCheckResult,
        ActivationFollowUp,
        ChangeLog,
        Invoice,
        InvoiceItem,
        InvoiceItemModifier,
        Payment,
        // Issue #566 lifecycle protection: the service resolves its
        // terminal-identity guards through the transaction manager
        // (manager.getRepository), so these entities must be registered or
        // TypeORM throws EntityMetadataNotFoundError before the guard runs.
        DeviceSyncCredential,
        TerminalRecoveryCode,
        TerminalReactivationChallenge,
      ],
      synchronize: true,
    });
    await dataSource.initialize();
    await dataSource.query(`SET search_path TO "${schema}"`);

    // The active-config view is owned by migration 1784000000000
    // (synchronize: false on the view entity), so it must be created here
    // with the exact same DDL for fiscal config reads to resolve the
    // governing version.
    await dataSource.query(`
      CREATE OR REPLACE VIEW v_sys_parametros_config_active
      WITH (security_invoker = true)
      AS
      SELECT DISTINCT ON (tenant_id, param_key)
        id,
        tenant_id,
        param_key,
        param_value,
        version,
        effective_from,
        effective_to,
        is_active,
        created_by,
        created_at
      FROM sys_parametros_config
      WHERE is_active = true
        AND (effective_to IS NULL OR effective_to > now())
      ORDER BY tenant_id, param_key, version DESC, effective_from DESC;
    `);

    // Create partial unique index on real Postgres schema
    await dataSource.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_onboarding_activation_attempts_single_active
      ON onboarding_activation_attempts (tenant_id, onboarding_session_id)
      WHERE status IN ('CREATED', 'IN_PROGRESS');
    `);

    await assertion({ dataSource, schema });
  } finally {
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (bootstrap.isInitialized) {
      await bootstrap.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await bootstrap.destroy();
    }
  }
}

async function persistVerificationSaleEvidence(
  dataSource: DataSource,
  attemptId: string,
  tenantId: string,
  userId: string,
): Promise<string> {
  const invoiceId = randomUUID();
  await dataSource.getRepository(Invoice).save({
    id: invoiceId,
    tenant_id: tenantId,
    number: `VERIFY-${invoiceId}`,
    created_at: new Date(),
    userId,
    subtotal: 1,
    totalTax: 0,
    total: 1,
    paymentStatus: 'paid',
  });
  await dataSource
    .getRepository(ActivationAttempt)
    .update({ id: attemptId, tenantId }, { verificationTicketId: invoiceId });
  return invoiceId;
}

describe('ActivationService — Real PostgreSQL Persistence', () => {
  it('ONB1.7A: executes StartActivation and pins revisions with single active attempt constraint in real PostgreSQL', async () => {
    await withIsolatedSchema('onb_act_start', async ({ dataSource }) => {
      const tenantRepo = dataSource.getRepository(Tenant);
      const paramRepo = dataSource.getRepository(SystemParametersConfig);
      const revRepo = dataSource.getRepository(FiscalConfigRevision);
      const prodRepo = dataSource.getRepository(Product);
      const sessionRepo = dataSource.getRepository(OnboardingSession);
      const attemptRepo = dataSource.getRepository(ActivationAttempt);
      const checkRepo = dataSource.getRepository(ActivationCheckResult);
      const followUpRepo = dataSource.getRepository(ActivationFollowUp);

      const tenantId = randomUUID();
      await tenantRepo.save({
        id: tenantId,
        name: 'Restaurante El Fundador',
        slug: normalizeTenantSlug('Restaurante El Fundador'),
        ruc: 'J0310000001234',
        is_active: true,
      });

      // Seed fiscal config
      await paramRepo.save([
        {
          tenant_id: tenantId,
          paramKey: 'FISCAL_REGIME',
          paramValue: 'REGIMEN_GENERAL',
          isActive: true,
        },
        {
          tenant_id: tenantId,
          paramKey: 'TAX_RATE_IVA',
          paramValue: 0.15,
          isActive: true,
        },
      ]);

      // Seed sellable product
      const product = await prodRepo.save({
        tenant_id: tenantId,
        name: 'Gallo Pinto Especial',
        sellPrice: 85,
        uom: 'PLATO',
        product_type: ProductType.SIMPLE,
        is_active: true,
        stock: 0,
        averageCost: 0,
      });

      // Seed onboarding session in SALE_READY state
      const session = await sessionRepo.save({
        tenantId,
        lifecycleState: OnboardingLifecycleState.SALE_READY,
        saleReadyFirstAt: new Date(),
        measurementEligible: true,
        legacyBaseline: false,
        optimisticVersion: 1,
      });

      const fiscalService = new FiscalConfigVersionService(
        revRepo,
        tenantRepo,
        dataSource,
      );

      // Dummy readiness & reconciler for catalog service
      const dummyReadiness = {
        evaluate: jest.fn().mockResolvedValue({ saleReady: true }),
      } as unknown as OnboardingReadinessEvaluator;
      const dummyReconciler = {
        reconcile: jest.fn().mockResolvedValue(session),
      } as unknown as OnboardingStateReconciler;
      const dummySessionService = {
        ensureOnboardingStarted: jest.fn().mockResolvedValue(session),
      } as unknown as OnboardingSessionService;

      const catalogService = new OnboardingCatalogService(
        dataSource,
        dummySessionService,
        dummyReadiness,
        dummyReconciler,
      );

      const changeLogService = new ChangeLogService(
        dataSource.getRepository(ChangeLog),
        // Issue #512 slice 7: change_log is tenant-RLS protected, so the
        // service binds its own tenant transactions through the DataSource.
        dataSource,
      );

      const activationService = new ActivationService(
        attemptRepo,
        checkRepo,
        followUpRepo,
        sessionRepo,
        fiscalService,
        catalogService,
        dummyReadiness,
        dataSource,
        changeLogService,
      );

      // 1. Start activation
      const attempt = await activationService.startActivation(
        tenantId,
        { candidateTerminalId: 'term-pos-01' },
        'c0000000-0000-4000-8000-00000000c1a0',
      );
      // This suite pins the LEGACY invoice-based contract: those attempts are
      // still finalizable in flight after #957 shipped, so the V1 evidence
      // path must keep working end to end.
      await attemptRepo.update({ id: attempt.id }, { contractVersion: 1 });

      expect(attempt).toBeDefined();
      expect(attempt.id).toBeDefined();
      expect(attempt.status).toBe(ActivationAttemptStatus.CREATED);
      expect(attempt.candidateTerminalId).toBe('term-pos-01');
      expect(attempt.requiredFiscalRevision).toBe(1);
      expect(attempt.requiredFiscalFingerprint).toBeDefined();
      expect(attempt.verificationProductId).toBe(product.id);
      expect(attempt.verificationProductRevision).toBe(1);
      expect(attempt.verificationProductFingerprint).toBeDefined();
      expect(attempt.serverTimeAnchorAt).toBeDefined();

      // Verify Session in DB
      const updatedSession = await sessionRepo.findOne({
        where: { tenantId },
      });
      expect(updatedSession?.lifecycleState).toBe(
        OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
      );
      expect(updatedSession?.currentActivationAttemptId).toBe(attempt.id);

      // 2. Reject second concurrent attempt (application & database constraint).
      // The session is ACTIVATION_IN_PROGRESS with an active attempt: the
      // active-attempt guard fires first and throws ConflictException.
      await expect(
        activationService.startActivation(
          tenantId,
          { candidateTerminalId: 'term-pos-02' },
          'c0000000-0000-4000-8000-00000000c1a0',
        ),
      ).rejects.toThrow(ConflictException); // Active attempt blocks even in ACTIVATION_IN_PROGRESS

      // Even if session state was temporarily simulated as SALE_READY, the active attempt guard catches it:
      updatedSession.lifecycleState = OnboardingLifecycleState.SALE_READY;
      await sessionRepo.save(updatedSession);

      await expect(
        activationService.startActivation(
          tenantId,
          { candidateTerminalId: 'term-pos-02' },
          'c0000000-0000-4000-8000-00000000c1a0',
        ),
      ).rejects.toThrow(ConflictException);

      // ONB1.7B Ingest Check Real Persistence & Uniqueness Constraint
      const devicePrincipal = {
        tenantId,
        terminalId: 'term-pos-01',
      };

      const check1 = await activationService.ingestCheck(
        attempt.id,
        {
          checkCode: ActivationCheckCode.TERMINAL_LINKED,
          status: ActivationCheckStatus.PASS,
          evidenceType: 'DEVICE_IDENTITY',
          evidenceRef: 'token-abc-123',
        },
        devicePrincipal,
      );

      expect(check1).toBeDefined();
      expect(check1.id).toBeDefined();

      const attemptAfterCheck = await attemptRepo.findOne({
        where: { id: attempt.id },
      });
      expect(attemptAfterCheck?.status).toBe(
        ActivationAttemptStatus.IN_PROGRESS,
      );
      expect(attemptAfterCheck?.trustedTerminalId).toBe('term-pos-01');

      // Idempotent re-ingestion
      const checkReplay = await activationService.ingestCheck(
        attempt.id,
        {
          checkCode: ActivationCheckCode.TERMINAL_LINKED,
          status: ActivationCheckStatus.PASS,
          evidenceType: 'DEVICE_IDENTITY',
          evidenceRef: 'token-abc-123',
        },
        devicePrincipal,
      );
      expect(checkReplay.id).toBe(check1.id);

      // Conflicting status on same check triggers INTEGRITY_CONFLICT
      await expect(
        activationService.ingestCheck(
          attempt.id,
          {
            checkCode: ActivationCheckCode.TERMINAL_LINKED,
            status: ActivationCheckStatus.FAIL,
          },
          devicePrincipal,
        ),
      ).rejects.toThrow(ConflictException);

      // ONB1.7C: Ingest all remaining 9 checks with PASS
      const remainingCodes = [
        ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
        ActivationCheckCode.AUTHORIZED_USER_LOCAL,
        ActivationCheckCode.PRINTER_AVAILABLE,
        ActivationCheckCode.TEST_PRINT,
        ActivationCheckCode.SQLITE_DURABILITY,
        ActivationCheckCode.OFFLINE_SALE_PAID,
        ActivationCheckCode.SALE_RECEIPT_PATH,
        ActivationCheckCode.OUTBOX_DURABLE,
        ActivationCheckCode.POST_RECONNECT_SYNC,
      ];

      for (const code of remainingCodes) {
        await activationService.ingestCheck(
          attempt.id,
          {
            checkCode: code,
            status: ActivationCheckStatus.PASS,
            evidenceType: 'REAL_SQLITE_VERIFIED',
          },
          devicePrincipal,
        );
      }

      await persistVerificationSaleEvidence(
        dataSource,
        attempt.id,
        tenantId,
        'c0000000-0000-4000-8000-00000000c1a0',
      );

      // Authoritative Backend Finalization: PASS
      const finalizedPass = await activationService.finalizeActivation(
        tenantId,
        attempt.id,
        'c0000000-0000-4000-8000-00000000c1a0',
      );

      expect(finalizedPass.status).toBe(ActivationAttemptStatus.PASS);
      expect(finalizedPass.completedAt).toBeDefined();

      const sessionActivated = await sessionRepo.findOne({
        where: { tenantId },
      });
      expect(sessionActivated?.lifecycleState).toBe(
        OnboardingLifecycleState.ACTIVATED,
      );
      expect(sessionActivated?.activatedAt).toBeDefined();

      // Idempotent finalize replay
      const finalizeReplay = await activationService.finalizeActivation(
        tenantId,
        attempt.id,
        'c0000000-0000-4000-8000-00000000c1a0',
      );
      expect(finalizeReplay.id).toBe(attempt.id);
      expect(finalizeReplay.status).toBe(ActivationAttemptStatus.PASS);
    });
  });

  it('ONB1.7C: executes PASS_WITH_WARNING with persistent ActivationFollowUp and FAIL with lifecycle revert in real PostgreSQL', async () => {
    await withIsolatedSchema('onb_act_warn_fail', async ({ dataSource }) => {
      const tenantRepo = dataSource.getRepository(Tenant);
      const paramRepo = dataSource.getRepository(SystemParametersConfig);
      const revRepo = dataSource.getRepository(FiscalConfigRevision);
      const prodRepo = dataSource.getRepository(Product);
      const sessionRepo = dataSource.getRepository(OnboardingSession);
      const attemptRepo = dataSource.getRepository(ActivationAttempt);
      const checkRepo = dataSource.getRepository(ActivationCheckResult);
      const followUpRepo = dataSource.getRepository(ActivationFollowUp);

      const tenantId = randomUUID();
      await tenantRepo.save({
        id: tenantId,
        name: 'Sucursal Warning/Fail',
        slug: normalizeTenantSlug('Sucursal Warning/Fail'),
        ruc: 'J0310000009999',
        is_active: true,
      });

      await paramRepo.save({
        tenant_id: tenantId,
        paramKey: 'FISCAL_REGIME',
        paramValue: 'REGIMEN_GENERAL',
        isActive: true,
      });

      await prodRepo.save({
        tenant_id: tenantId,
        name: 'Tostada con Queso',
        sellPrice: 40,
        uom: 'UN',
        product_type: ProductType.SIMPLE,
        is_active: true,
        stock: 0,
        averageCost: 0,
      });

      await sessionRepo.save({
        tenantId,
        lifecycleState: OnboardingLifecycleState.SALE_READY,
        saleReadyFirstAt: new Date(),
        measurementEligible: true,
        legacyBaseline: false,
        optimisticVersion: 1,
      });

      const fiscalService = new FiscalConfigVersionService(
        revRepo,
        tenantRepo,
        dataSource,
      );
      const dummyReadiness = {
        evaluate: jest.fn().mockResolvedValue({ saleReady: true }),
      } as unknown as OnboardingReadinessEvaluator;
      const dummyReconciler = {
        reconcile: jest.fn(),
      } as unknown as OnboardingStateReconciler;
      const dummySessionService = {
        ensureOnboardingStarted: jest.fn(),
      } as unknown as OnboardingSessionService;

      const catalogService = new OnboardingCatalogService(
        dataSource,
        dummySessionService,
        dummyReadiness,
        dummyReconciler,
      );

      const changeLogService = new ChangeLogService(
        dataSource.getRepository(ChangeLog),
        // Issue #512 slice 7: change_log is tenant-RLS protected, so the
        // service binds its own tenant transactions through the DataSource.
        dataSource,
      );

      const activationService = new ActivationService(
        attemptRepo,
        checkRepo,
        followUpRepo,
        sessionRepo,
        fiscalService,
        catalogService,
        dummyReadiness,
        dataSource,
        changeLogService,
      );

      // --- Scenario 1: FAIL execution ---
      const attemptFail = await activationService.startActivation(
        tenantId,
        { candidateTerminalId: 'term-warn-01' },
        'c0000000-0000-4000-8000-00000000c1a0',
      );
      await dataSource
        .getRepository(ActivationAttempt)
        .update({ id: attemptFail.id }, { contractVersion: 1 });

      const devicePrincipal = {
        tenantId,
        terminalId: 'term-warn-01',
      };

      // Ingest 1 check that is FAIL
      await activationService.ingestCheck(
        attemptFail.id,
        {
          checkCode: ActivationCheckCode.TERMINAL_LINKED,
          status: ActivationCheckStatus.FAIL,
        },
        devicePrincipal,
      );

      const finalizedFail = await activationService.finalizeActivation(
        tenantId,
        attemptFail.id,
        'c0000000-0000-4000-8000-00000000c1a0',
      );

      expect(finalizedFail.status).toBe(ActivationAttemptStatus.FAIL);
      expect(finalizedFail.failureCode).toBeDefined();

      const sessionAfterFail = await sessionRepo.findOne({
        where: { tenantId },
      });
      // Reverted to SALE_READY because readiness was evaluated as true
      expect(sessionAfterFail?.lifecycleState).toBe(
        OnboardingLifecycleState.SALE_READY,
      );
      expect(sessionAfterFail?.activatedAt).toBeNull();

      // Constraint liberated: Since attemptFail is now in status FAIL, a new attempt can be started!
      const attemptWarn = await activationService.startActivation(
        tenantId,
        { candidateTerminalId: 'term-warn-01' },
        'c0000000-0000-4000-8000-00000000c1a0',
      );
      expect(attemptWarn.id).not.toBe(attemptFail.id);
      expect(attemptWarn.status).toBe(ActivationAttemptStatus.CREATED);
      await dataSource
        .getRepository(ActivationAttempt)
        .update({ id: attemptWarn.id }, { contractVersion: 1 });

      // --- Scenario 2: PASS_WITH_WARNING execution ---
      // Ingest 9 checks as PASS
      const first9Codes = [
        ActivationCheckCode.TERMINAL_LINKED,
        ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
        ActivationCheckCode.AUTHORIZED_USER_LOCAL,
        ActivationCheckCode.PRINTER_AVAILABLE,
        ActivationCheckCode.TEST_PRINT,
        ActivationCheckCode.SQLITE_DURABILITY,
        ActivationCheckCode.OFFLINE_SALE_PAID,
        ActivationCheckCode.SALE_RECEIPT_PATH,
        ActivationCheckCode.OUTBOX_DURABLE,
      ];

      for (const code of first9Codes) {
        await activationService.ingestCheck(
          attemptWarn.id,
          {
            checkCode: code,
            status: ActivationCheckStatus.PASS,
          },
          devicePrincipal,
        );
      }

      // Ingest POST_RECONNECT_SYNC as WARNING
      await activationService.ingestCheck(
        attemptWarn.id,
        {
          checkCode: ActivationCheckCode.POST_RECONNECT_SYNC,
          status: ActivationCheckStatus.WARNING,
          evidenceRef: 'wan-network-drop-proof',
        },
        devicePrincipal,
      );

      await persistVerificationSaleEvidence(
        dataSource,
        attemptWarn.id,
        tenantId,
        'c0000000-0000-4000-8000-00000000c1a0',
      );

      const finalizedWarn = await activationService.finalizeActivation(
        tenantId,
        attemptWarn.id,
        'c0000000-0000-4000-8000-00000000c1a0',
      );

      expect(finalizedWarn.status).toBe(
        ActivationAttemptStatus.PASS_WITH_WARNING,
      );
      expect(finalizedWarn.warningsCount).toBe(1);

      // Session is ACTIVATED
      const sessionAfterWarn = await sessionRepo.findOne({
        where: { tenantId },
      });
      expect(sessionAfterWarn?.lifecycleState).toBe(
        OnboardingLifecycleState.ACTIVATED,
      );
      expect(sessionAfterWarn?.activatedAt).toBeDefined();

      // Follow-up persisted in PostgreSQL
      const followUps = await followUpRepo.find({
        where: { tenantId, activationAttemptId: attemptWarn.id },
      });
      expect(followUps.length).toBe(1);
      expect(followUps[0].warningCode).toBe('POST_RECONNECT_SYNC_TRANSIENT');
      expect(followUps[0].status).toBe(ActivationFollowUpStatus.OPEN);
      expect(followUps[0].closureEvidenceRef).toBe('wan-network-drop-proof');

      // Close follow-up
      const closedFollowUp = await activationService.closeFollowUp(
        tenantId,
        followUps[0].id,
        { closureNote: 'Sync converged after connection restore' },
        'c0000000-0000-4000-8000-00000000c1a0',
      );
      expect(closedFollowUp.status).toBe(ActivationFollowUpStatus.CLOSED);
      expect(closedFollowUp.closedAt).toBeDefined();

      // Ensure activatedAt in session remained intact
      const sessionFinal = await sessionRepo.findOne({
        where: { tenantId },
      });
      expect(sessionFinal?.activatedAt?.getTime()).toBe(
        sessionAfterWarn?.activatedAt?.getTime(),
      );
    });
  });

  it('ONB1.7D–F: executes background convergence reconciliation, support overrides, and diagnostic audit in real PostgreSQL', async () => {
    await withIsolatedSchema('onb_act_hardening', async ({ dataSource }) => {
      const tenantRepo = dataSource.getRepository(Tenant);
      const paramRepo = dataSource.getRepository(SystemParametersConfig);
      const revRepo = dataSource.getRepository(FiscalConfigRevision);
      const prodRepo = dataSource.getRepository(Product);
      const sessionRepo = dataSource.getRepository(OnboardingSession);
      const attemptRepo = dataSource.getRepository(ActivationAttempt);
      const checkRepo = dataSource.getRepository(ActivationCheckResult);
      const followUpRepo = dataSource.getRepository(ActivationFollowUp);
      const changeLogRepo = dataSource.getRepository(ChangeLog);

      const tenantId = randomUUID();
      await tenantRepo.save({
        id: tenantId,
        name: 'Restaurante Convergencia Real',
        slug: normalizeTenantSlug('Restaurante Convergencia Real'),
        ruc: 'J0310000009999',
        is_active: true,
      });

      await paramRepo.save([
        {
          tenant_id: tenantId,
          paramKey: 'FISCAL_REGIME',
          paramValue: 'REGIMEN_GENERAL',
          isActive: true,
        },
      ]);

      const product = await prodRepo.save({
        tenant_id: tenantId,
        name: 'Plato Verificacion Hardening',
        sellPrice: 120,
        uom: 'UN',
        product_type: ProductType.SIMPLE,
        is_active: true,
        stock: 0,
        averageCost: 0,
      });

      const initialSession = await sessionRepo.save({
        tenantId,
        lifecycleState: OnboardingLifecycleState.SALE_READY,
        saleReadyFirstAt: new Date(),
        measurementEligible: true,
        legacyBaseline: false,
        optimisticVersion: 1,
      });

      const fiscalService = new FiscalConfigVersionService(
        revRepo,
        tenantRepo,
        dataSource,
      );
      const dummyReadiness = {
        evaluate: jest.fn().mockResolvedValue({
          saleReady: true,
          blockers: [],
          warnings: [],
        }),
      } as unknown as OnboardingReadinessEvaluator;
      const dummyReconciler = {
        reconcile: jest.fn().mockResolvedValue(initialSession),
      } as unknown as OnboardingStateReconciler;
      const dummySessionService = {
        ensureOnboardingStarted: jest.fn().mockResolvedValue(initialSession),
      } as unknown as OnboardingSessionService;

      const catalogService = new OnboardingCatalogService(
        dataSource,
        dummySessionService,
        dummyReadiness,
        dummyReconciler,
      );

      const changeLogService = new ChangeLogService(
        changeLogRepo,
        // Issue #512 slice 7: change_log is tenant-RLS protected, so the
        // service binds its own tenant transactions through the DataSource.
        dataSource,
      );

      const activationService = new ActivationService(
        attemptRepo,
        checkRepo,
        followUpRepo,
        sessionRepo,
        fiscalService,
        catalogService,
        dummyReadiness,
        dataSource,
        changeLogService,
      );

      // 1. Start activation and verify ChangeLog in PostgreSQL
      const attempt = await activationService.startActivation(
        tenantId,
        { candidateTerminalId: 'term-hard-01' },
        'e0000000-0000-4000-8000-00000000000e',
      );
      expect(attempt.verificationProductId).toBe(product.id);
      await dataSource
        .getRepository(ActivationAttempt)
        .update({ id: attempt.id }, { contractVersion: 1 });

      const startLogs = await changeLogRepo.find({
        where: {
          tenant_id: tenantId,
          action: 'ONBOARDING_ACTIVATION_ATTEMPT_STARTED',
        },
      });
      expect(startLogs.length).toBe(1);
      expect(startLogs[0].target_id).toBe(attempt.id);

      const devicePrincipal = {
        tenantId,
        terminalId: 'term-hard-01',
      };

      // 2. Ingest first 9 checks as PASS
      const first9Codes = [
        ActivationCheckCode.TERMINAL_LINKED,
        ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
        ActivationCheckCode.AUTHORIZED_USER_LOCAL,
        ActivationCheckCode.PRINTER_AVAILABLE,
        ActivationCheckCode.TEST_PRINT,
        ActivationCheckCode.SQLITE_DURABILITY,
        ActivationCheckCode.OFFLINE_SALE_PAID,
        ActivationCheckCode.SALE_RECEIPT_PATH,
        ActivationCheckCode.OUTBOX_DURABLE,
      ];

      for (const code of first9Codes) {
        await activationService.ingestCheck(
          attempt.id,
          { checkCode: code, status: ActivationCheckStatus.PASS },
          devicePrincipal,
        );
      }

      // Ingest POST_RECONNECT_SYNC as WARNING
      await activationService.ingestCheck(
        attempt.id,
        {
          checkCode: ActivationCheckCode.POST_RECONNECT_SYNC,
          status: ActivationCheckStatus.WARNING,
          evidenceRef: 'wifi-signal-degraded-504',
        },
        devicePrincipal,
      );

      const verifyInvoiceId = await persistVerificationSaleEvidence(
        dataSource,
        attempt.id,
        tenantId,
        'e0000000-0000-4000-8000-00000000000e',
      );

      // Finalize -> PASS_WITH_WARNING
      const finalized = await activationService.finalizeActivation(
        tenantId,
        attempt.id,
        'e0000000-0000-4000-8000-00000000000e',
      );
      expect(finalized.status).toBe(ActivationAttemptStatus.PASS_WITH_WARNING);

      const sessionAfterFinalize = await sessionRepo.findOne({
        where: { tenantId },
      });
      expect(sessionAfterFinalize?.lifecycleState).toBe(
        OnboardingLifecycleState.ACTIVATED,
      );
      const authoritativeActivatedAt = sessionAfterFinalize?.activatedAt;
      expect(authoritativeActivatedAt).toBeDefined();

      // Open follow-up exists in PostgreSQL
      const openFollowUps = await followUpRepo.find({
        where: { tenantId, activationAttemptId: attempt.id },
      });
      expect(openFollowUps.length).toBe(1);
      expect(openFollowUps[0].status).toBe(ActivationFollowUpStatus.OPEN);

      // Verify follow-up opened audit in DB
      const openedLogs = await changeLogRepo.find({
        where: {
          tenant_id: tenantId,
          action: 'ONBOARDING_ACTIVATION_FOLLOW_UP_OPENED',
        },
      });
      expect(openedLogs.length).toBe(1);

      // 3. Convergence Reconciler in background:
      // A canceled verification sale is not valid convergence evidence.
      await dataSource
        .getRepository(Invoice)
        .update(
          { id: verifyInvoiceId, tenant_id: tenantId },
          { isCanceled: true },
        );

      // First try: POST_RECONNECT_SYNC is still WARNING, so reconciler leaves it OPEN.
      const preReconcile =
        await activationService.reconcileFollowUpConvergence(tenantId);
      expect(preReconcile.evaluatedCount).toBe(1);
      expect(preReconcile.closedCount).toBe(0);
      expect(preReconcile.closedFollowUpIds).toEqual([]);
      expect(preReconcile.unresolvedCount).toBe(1);
      const unresolvedFollowUp = await followUpRepo.findOne({
        where: { id: openFollowUps[0].id, tenantId },
      });
      expect(unresolvedFollowUp?.status).toBe(ActivationFollowUpStatus.OPEN);

      // Now terminal reconnects and sync succeeds: update check to PASS in PostgreSQL
      const checkToUpdate = await checkRepo.findOne({
        where: {
          tenantId,
          activationAttemptId: attempt.id,
          checkCode: ActivationCheckCode.POST_RECONNECT_SYNC,
        },
      });
      expect(checkToUpdate).toBeDefined();
      checkToUpdate.status = ActivationCheckStatus.PASS;
      checkToUpdate.evidenceRef = 'SYNC_BATCH_RECONNECTED_OK_999';
      await checkRepo.save(checkToUpdate);

      // Run background convergence reconciler
      const postReconcile =
        await activationService.reconcileFollowUpConvergence(tenantId);
      expect(postReconcile.evaluatedCount).toBe(1);
      expect(postReconcile.closedCount).toBe(1);
      expect(postReconcile.closedFollowUpIds).toContain(openFollowUps[0].id);

      // Verify follow-up in PostgreSQL is CLOSED by SYSTEM_RECONCILER
      const closedFupInDb = await followUpRepo.findOne({
        where: { id: openFollowUps[0].id },
      });
      expect(closedFupInDb?.status).toBe(ActivationFollowUpStatus.CLOSED);
      expect(closedFupInDb?.closedBy).toBe('SYSTEM_RECONCILER');
      expect(closedFupInDb?.closedAt).toBeDefined();
      expect(closedFupInDb?.closureEvidenceRef).toBe(
        'SYNC_BATCH_RECONNECTED_OK_999',
      );

      // STRICT INVARIANT: activatedAt on session in PostgreSQL is completely unchanged!
      const sessionAfterReconciliation = await sessionRepo.findOne({
        where: { tenantId },
      });
      expect(sessionAfterReconciliation?.activatedAt?.getTime()).toBe(
        authoritativeActivatedAt?.getTime(),
      );

      // 4. Support Overrides & Diagnostics in PostgreSQL:
      // Test support override DISMISS_WARNING on an open follow-up or RECORD_DIAGNOSTIC_ASSIST
      const overrideResult = await activationService.executeSupportOverride(
        tenantId,
        attempt.id,
        {
          reason:
            'Periodic compliance review and diagnostic verification performed by L2 support',
          overrideAction: SupportOverrideAction.RECORD_DIAGNOSTIC_ASSIST,
          notes: 'Terminal hardware validated on site',
        },
        // users.id is a uuid; the actor identity recorded here is the
        // authenticated user's id, not a label (issue #412).
        'a1111111-1111-4111-8111-111111111111',
      );
      expect(overrideResult.attempt.id).toBe(attempt.id);

      const overrideLogs = await changeLogRepo.find({
        where: {
          tenant_id: tenantId,
          action: 'ONBOARDING_ACTIVATION_SUPPORT_OVERRIDE',
        },
      });
      expect(overrideLogs.length).toBe(1);

      // Diagnostics verification in PostgreSQL
      const diagnostics = await activationService.getActivationDiagnostics(
        tenantId,
        attempt.id,
      );
      expect(diagnostics.attempt.id).toBe(attempt.id);
      expect(diagnostics.session.lifecycleState).toBe(
        OnboardingLifecycleState.ACTIVATED,
      );
      expect(diagnostics.checksMatrix.length).toBe(10);
      expect(diagnostics.missingChecks.length).toBe(0); // All 10 ingested
      expect(diagnostics.followUps.length).toBe(1);
      expect(diagnostics.followUps[0].status).toBe(
        ActivationFollowUpStatus.CLOSED,
      );
      expect(diagnostics.auditTrail?.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('Issue #957: finalizes a V2 attempt on invoice-free evidence and rejects a folio that collides with the cloud watermark', async () => {
    await withIsolatedSchema('onb_act_v2', async ({ dataSource }) => {
      const tenantRepo = dataSource.getRepository(Tenant);
      const paramRepo = dataSource.getRepository(SystemParametersConfig);
      const revRepo = dataSource.getRepository(FiscalConfigRevision);
      const prodRepo = dataSource.getRepository(Product);
      const sessionRepo = dataSource.getRepository(OnboardingSession);
      const attemptRepo = dataSource.getRepository(ActivationAttempt);
      const checkRepo = dataSource.getRepository(ActivationCheckResult);
      const followUpRepo = dataSource.getRepository(ActivationFollowUp);
      const invoiceRepo = dataSource.getRepository(Invoice);

      const tenantId = randomUUID();
      const userId = 'c0000000-0000-4000-8000-00000000c1a0';
      await tenantRepo.save({
        id: tenantId,
        name: 'Fonda La Prueba',
        slug: normalizeTenantSlug('Fonda La Prueba'),
        ruc: 'J0310000005678',
        is_active: true,
      });

      await paramRepo.save([
        {
          tenant_id: tenantId,
          paramKey: 'FISCAL_REGIME',
          paramValue: 'REGIMEN_GENERAL',
          isActive: true,
        },
        {
          tenant_id: tenantId,
          paramKey: 'TAX_RATE_IVA',
          paramValue: 0.15,
          isActive: true,
        },
      ]);

      const product = await prodRepo.save({
        tenant_id: tenantId,
        name: 'Quesillo',
        sellPrice: 40,
        uom: 'UN',
        product_type: ProductType.SIMPLE,
        is_active: true,
        stock: 0,
        averageCost: 0,
      });

      const session = await sessionRepo.save({
        tenantId,
        lifecycleState: OnboardingLifecycleState.SALE_READY,
        saleReadyFirstAt: new Date(),
        measurementEligible: true,
        legacyBaseline: false,
        optimisticVersion: 1,
      });

      const fiscalService = new FiscalConfigVersionService(
        revRepo,
        tenantRepo,
        dataSource,
      );
      const dummyReadiness = {
        evaluate: jest.fn().mockResolvedValue({ saleReady: true }),
      } as unknown as OnboardingReadinessEvaluator;
      const dummyReconciler = {
        reconcile: jest.fn().mockResolvedValue(session),
      } as unknown as OnboardingStateReconciler;
      const dummySessionService = {
        ensureOnboardingStarted: jest.fn().mockResolvedValue(session),
      } as unknown as OnboardingSessionService;
      const catalogService = new OnboardingCatalogService(
        dataSource,
        dummySessionService,
        dummyReadiness,
        dummyReconciler,
      );
      const changeLogService = new ChangeLogService(
        dataSource.getRepository(ChangeLog),
        dataSource,
      );
      const activationService = new ActivationService(
        attemptRepo,
        checkRepo,
        followUpRepo,
        sessionRepo,
        fiscalService,
        catalogService,
        dummyReadiness,
        dataSource,
        changeLogService,
      );

      // A real fiscal invoice already in the cloud sets the watermark at 7.
      await invoiceRepo.save({
        id: randomUUID(),
        tenant_id: tenantId,
        number: '001-001-01-00000007',
        created_at: new Date(),
        userId,
        subtotal: 1,
        totalTax: 0,
        total: 1,
        paymentStatus: 'paid',
      });
      const invoiceCountBefore = await invoiceRepo.count({
        where: { tenant_id: tenantId },
      });

      const attempt = await activationService.startActivation(
        tenantId,
        { candidateTerminalId: 'term-v2-01' },
        userId,
      );
      expect(attempt.contractVersion).toBe(2);
      expect(attempt.verificationProductId).toBe(product.id);

      const v2Codes = [
        ActivationCheckCode.TERMINAL_LINKED,
        ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
        ActivationCheckCode.AUTHORIZED_USER_LOCAL,
        ActivationCheckCode.PRINTER_AVAILABLE,
        ActivationCheckCode.NON_FISCAL_TEST_PRINT,
        ActivationCheckCode.SQLITE_DURABILITY,
        ActivationCheckCode.VERIFICATION_SEQUENCE_DRY_RUN,
        ActivationCheckCode.OUTBOX_DURABLE,
        ActivationCheckCode.POST_RECONNECT_SYNC,
      ];
      for (const code of v2Codes) {
        await activationService.ingestCheck(
          attempt.id,
          {
            checkCode: code,
            status: ActivationCheckStatus.PASS,
            evidenceType: 'REAL_SQLITE_VERIFIED',
            detailsSanitizedJson:
              code === ActivationCheckCode.VERIFICATION_SEQUENCE_DRY_RUN
                ? { proposedSequence: 8, proposedFolio: '001-001-01-00000008' }
                : undefined,
          },
          { tenantId, terminalId: 'term-v2-01' },
        );
      }

      const finalized = await activationService.finalizeActivation(
        tenantId,
        attempt.id,
        userId,
      );
      expect(finalized.status).toBe(ActivationAttemptStatus.PASS);
      expect(finalized.contractVersion).toBe(2);
      // The dry run never writes an invoice and never advances the sequence.
      expect(await invoiceRepo.count({ where: { tenant_id: tenantId } })).toBe(
        invoiceCountBefore,
      );

      // Second attempt: proposing the folio the cloud already used must fail.
      const staleAttempt = await activationService.startActivation(
        tenantId,
        { candidateTerminalId: 'term-v2-02' },
        userId,
      );
      for (const code of v2Codes) {
        await activationService.ingestCheck(
          staleAttempt.id,
          {
            checkCode: code,
            status: ActivationCheckStatus.PASS,
            evidenceType: 'REAL_SQLITE_VERIFIED',
            detailsSanitizedJson:
              code === ActivationCheckCode.VERIFICATION_SEQUENCE_DRY_RUN
                ? { proposedSequence: 7, proposedFolio: '001-001-01-00000007' }
                : undefined,
          },
          { tenantId, terminalId: 'term-v2-02' },
        );
      }

      const finalizedStale = await activationService.finalizeActivation(
        tenantId,
        staleAttempt.id,
        userId,
      );
      expect(finalizedStale.status).toBe(ActivationAttemptStatus.FAIL);
      expect(finalizedStale.failureCode).toBe(
        'FISCAL_SEQUENCE_RECOVERY_REQUIRED',
      );
      expect(await invoiceRepo.count({ where: { tenant_id: tenantId } })).toBe(
        invoiceCountBefore,
      );
    });
  });
});
