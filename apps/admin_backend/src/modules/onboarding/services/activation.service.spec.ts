import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  ActivationService,
  V1_REQUIRED_ACTIVATION_CHECKS,
} from './activation.service';
import {
  ActivationAttempt,
  ActivationAttemptStatus,
} from '../entities/activation-attempt.entity';
import {
  OnboardingSession,
  OnboardingLifecycleState,
} from '../entities/onboarding-session.entity';
import {
  ActivationCheckCode,
  ActivationCheckResult,
  ActivationCheckStatus,
} from '../entities/activation-check-result.entity';
import { ActivationFollowUp } from '../entities/activation-follow-up.entity';
import { DevicePrincipal, SupportOverrideAction } from '../dto/activation.dto';
import { ActivationFollowUpStatus } from '../entities/activation-follow-up.entity';
import { Invoice } from '../../sales/entities/invoice.entity';
import {
  DeviceSyncCredential,
  DeviceSyncCredentialStatus,
} from '../../identity/entities/device-sync-credential.entity';
import {
  ReactivationChallengeStatus,
  TerminalReactivationChallenge,
} from '../entities/terminal-reactivation-challenge.entity';
import { TerminalRecoveryCode } from '../entities/terminal-recovery-code.entity';

describe('ActivationService — ONB1.7A StartActivation', () => {
  let service: ActivationService;
  let attemptRepo: any;
  let checkRepo: any;
  let followUpRepo: any;
  let sessionRepo: any;
  let invoiceRepo: any;
  let fiscalConfigVersionService: any;
  let onboardingCatalogService: any;
  let dataSource: any;
  // The manager the tenant-bound transaction hands back: audit writes and
  // reads issued inside an activation transaction must ride THIS manager
  // (issue #512 slice 7), never the pooled repositories.
  let transactionalManager: any;
  let changeLogService: any;

  const tenantId = 'tenant-founder-01';
  const userId = 'user-owner-01';
  const candidateTerminalId = 'pos-term-01';

  beforeEach(() => {
    attemptRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((dto) => ({ ...dto, id: 'attempt-uuid-1' })),
      save: jest.fn((entity) =>
        Promise.resolve({ ...entity, id: entity.id || 'attempt-uuid-1' }),
      ),
    };

    checkRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((dto) => ({ ...dto, id: 'check-uuid-1' })),
      save: jest.fn((entity) =>
        Promise.resolve({ ...entity, id: entity.id || 'check-uuid-1' }),
      ),
    };

    followUpRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((dto) => ({ ...dto, id: 'follow-up-uuid-1' })),
      save: jest.fn((entity) =>
        Promise.resolve({ ...entity, id: entity.id || 'follow-up-uuid-1' }),
      ),
    };

    sessionRepo = {
      findOne: jest.fn(),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };
    invoiceRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'verification-invoice-1',
        tenant_id: tenantId,
        isCanceled: false,
        paymentStatus: 'paid',
      }),
    };

    fiscalConfigVersionService = {
      getLatestRevision: jest.fn().mockResolvedValue({
        revision: 2,
        fingerprint: 'fiscal-sha256-rev2',
        payload: { businessName: 'Founder Store' },
      }),
    };

    onboardingCatalogService = {
      getVerificationProductCandidate: jest.fn().mockResolvedValue({
        verificationProductId: 'prod-uuid-10',
        name: 'Cafe Americano',
        sellPrice: 50,
        uom: 'UN',
        tenantId,
        isActive: true,
        verificationProductRevision: 1,
        verificationProductFingerprint: 'product-sha256-rev1',
      }),
    };

    transactionalManager = {
      // Transaction-local tenant context binding (RLS pre-policy).
      query: jest.fn().mockResolvedValue(undefined),
      getRepository: (entityClass: any) => {
        if (entityClass === ActivationAttempt) return attemptRepo;
        if (entityClass === OnboardingSession) return sessionRepo;
        if (entityClass === ActivationCheckResult) return checkRepo;
        if (entityClass === ActivationFollowUp) return followUpRepo;
        if (entityClass === Invoice) return invoiceRepo;
        return null;
      },
    };

    dataSource = {
      transaction: jest.fn((cb) => cb(transactionalManager)),
    };

    changeLogService = {
      log: jest.fn().mockResolvedValue(undefined),
      findByTarget: jest.fn().mockResolvedValue([]),
    };

    service = new ActivationService(
      attemptRepo,
      checkRepo,
      followUpRepo,
      sessionRepo,
      fiscalConfigVersionService,
      onboardingCatalogService,
      {
        evaluate: jest.fn().mockResolvedValue({ saleReady: true }),
      } as any,
      dataSource,
      changeLogService,
    );
  });

  it('rejects StartActivation if tenantId or candidateTerminalId is empty', async () => {
    await expect(
      service.startActivation('', { candidateTerminalId }, userId),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.startActivation(tenantId, { candidateTerminalId: '   ' }, userId),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces strict precondition: current SALE_READY=true in session', async () => {
    sessionRepo.findOne.mockResolvedValueOnce(null);

    await expect(
      service.startActivation(tenantId, { candidateTerminalId }, userId),
    ).rejects.toThrow(BadRequestException);

    // Session exists but is SETUP_IN_PROGRESS
    sessionRepo.findOne.mockResolvedValueOnce({
      id: 'sess-1',
      tenantId,
      lifecycleState: OnboardingLifecycleState.SETUP_IN_PROGRESS,
    });

    await expect(
      service.startActivation(tenantId, { candidateTerminalId }, userId),
    ).rejects.toThrow(BadRequestException);
  });

  it('enforces strict precondition: no other active attempt in progress (CREATED or IN_PROGRESS)', async () => {
    sessionRepo.findOne.mockResolvedValueOnce({
      id: 'sess-1',
      tenantId,
      lifecycleState: OnboardingLifecycleState.SALE_READY,
    });

    // Active attempt already exists
    attemptRepo.findOne.mockResolvedValueOnce({
      id: 'existing-att-1',
      tenantId,
      onboardingSessionId: 'sess-1',
      status: ActivationAttemptStatus.IN_PROGRESS,
    });

    await expect(
      service.startActivation(tenantId, { candidateTerminalId }, userId),
    ).rejects.toThrow(ConflictException);
  });

  it('pins required fiscal and verification product revisions, fingerprints, and serverTimeAnchorAt', async () => {
    const session = {
      id: 'sess-1',
      tenantId,
      lifecycleState: OnboardingLifecycleState.SALE_READY,
      activationStartedAt: null,
      currentActivationAttemptId: null,
      lastActivityAt: null,
    };
    sessionRepo.findOne.mockResolvedValueOnce(session);
    attemptRepo.findOne.mockResolvedValueOnce(null); // No active attempt

    const result = await service.startActivation(
      tenantId,
      { candidateTerminalId },
      userId,
    );

    expect(result).toBeDefined();
    expect(attemptRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId,
        onboardingSessionId: 'sess-1',
        candidateTerminalId: 'pos-term-01',
        status: ActivationAttemptStatus.CREATED,
        startedByUserId: userId,
        requiredFiscalRevision: 2,
        requiredFiscalFingerprint: 'fiscal-sha256-rev2',
        verificationProductId: 'prod-uuid-10',
        verificationProductRevision: 1,
        verificationProductFingerprint: 'product-sha256-rev1',
        serverTimeAnchorAt: expect.any(Date),
      }),
    );

    // Session transitioned to ACTIVATION_IN_PROGRESS and current attempt referenced
    expect(session.lifecycleState).toBe(
      OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
    );
    expect(session.currentActivationAttemptId).toBe('attempt-uuid-1');
    expect(session.activationStartedAt).toBeDefined();
    expect(sessionRepo.save).toHaveBeenCalledWith(session);
  });

  it('triangulation: allows custom requestedProductId and records idempotencyKey', async () => {
    const session = {
      id: 'sess-1',
      tenantId,
      lifecycleState: OnboardingLifecycleState.SALE_READY,
      activationStartedAt: null,
      currentActivationAttemptId: null,
    };
    sessionRepo.findOne.mockResolvedValueOnce(session);
    attemptRepo.findOne.mockResolvedValueOnce(null);

    const result = await service.startActivation(
      tenantId,
      {
        candidateTerminalId: 'pos-term-02',
        verificationProductId: 'prod-custom-99',
        idempotencyKey: 'idem-key-123',
      },
      userId,
    );

    expect(result).toBeDefined();
    expect(
      onboardingCatalogService.getVerificationProductCandidate,
    ).toHaveBeenCalledWith(tenantId, 'prod-custom-99');
    expect(attemptRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateTerminalId: 'pos-term-02',
        idempotencyKey: 'idem-key-123',
      }),
    );
  });

  it('triangulation: idempotent replay returns existing attempt when same idempotencyKey is used', async () => {
    const existingAttempt = {
      id: 'existing-att-1',
      tenantId,
      candidateTerminalId: 'pos-term-01',
      idempotencyKey: 'idem-key-replay',
      status: ActivationAttemptStatus.CREATED,
    };
    attemptRepo.findOne.mockResolvedValueOnce(existingAttempt);

    const result = await service.startActivation(
      tenantId,
      { candidateTerminalId: 'pos-term-01', idempotencyKey: 'idem-key-replay' },
      userId,
    );

    expect(result.id).toBe('existing-att-1');
    expect(attemptRepo.create).not.toHaveBeenCalled();
  });

  describe('ONB1.7B — Activation Check / Evidence Ingestion', () => {
    const attemptId = 'attempt-uuid-1';
    const devicePrincipal: DevicePrincipal = {
      tenantId,
      terminalId: candidateTerminalId,
    };

    it('rejects declarative forgery when payload tenant or terminal does not match DevicePrincipal', async () => {
      await expect(
        service.ingestCheck(
          attemptId,
          {
            checkCode: ActivationCheckCode.TERMINAL_LINKED,
            status: ActivationCheckStatus.PASS,
            declarativeTenantId: 'forged-tenant-b',
          },
          devicePrincipal,
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.ingestCheck(
          attemptId,
          {
            checkCode: ActivationCheckCode.TERMINAL_LINKED,
            status: ActivationCheckStatus.PASS,
            declarativeTerminalId: 'forged-terminal-99',
          },
          devicePrincipal,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects check if attempt does not exist or belongs to another tenant', async () => {
      attemptRepo.findOne.mockResolvedValueOnce(null);

      await expect(
        service.ingestCheck(
          attemptId,
          {
            checkCode: ActivationCheckCode.TERMINAL_LINKED,
            status: ActivationCheckStatus.PASS,
          },
          devicePrincipal,
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects check if DevicePrincipal terminal does not match candidateTerminalId', async () => {
      attemptRepo.findOne.mockResolvedValueOnce({
        id: attemptId,
        tenantId,
        candidateTerminalId: 'different-terminal-99',
        status: ActivationAttemptStatus.CREATED,
      });

      await expect(
        service.ingestCheck(
          attemptId,
          {
            checkCode: ActivationCheckCode.TERMINAL_LINKED,
            status: ActivationCheckStatus.PASS,
          },
          devicePrincipal,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects check if attempt is already completed (PASS, PASS_WITH_WARNING, FAIL)', async () => {
      attemptRepo.findOne.mockResolvedValueOnce({
        id: attemptId,
        tenantId,
        candidateTerminalId,
        status: ActivationAttemptStatus.PASS,
      });

      await expect(
        service.ingestCheck(
          attemptId,
          {
            checkCode: ActivationCheckCode.TERMINAL_LINKED,
            status: ActivationCheckStatus.PASS,
          },
          devicePrincipal,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects WARNING status for any check code other than POST_RECONNECT_SYNC', async () => {
      attemptRepo.findOne.mockResolvedValueOnce({
        id: attemptId,
        tenantId,
        candidateTerminalId,
        status: ActivationAttemptStatus.CREATED,
      });

      await expect(
        service.ingestCheck(
          attemptId,
          {
            checkCode: ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
            status: ActivationCheckStatus.WARNING,
          },
          devicePrincipal,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('ingests check, materializes trustedTerminalId, and advances CREATED attempt to IN_PROGRESS', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        candidateTerminalId,
        trustedTerminalId: null,
        status: ActivationAttemptStatus.CREATED,
      };
      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      checkRepo.findOne.mockResolvedValueOnce(null); // No previous check result

      const result = await service.ingestCheck(
        attemptId,
        {
          checkCode: ActivationCheckCode.TERMINAL_LINKED,
          status: ActivationCheckStatus.PASS,
          evidenceType: 'DEVICE_IDENTITY',
          evidenceRef: 'token-uuid',
        },
        devicePrincipal,
      );

      expect(result).toBeDefined();
      expect(checkRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId,
          activationAttemptId: attemptId,
          checkCode: ActivationCheckCode.TERMINAL_LINKED,
          status: ActivationCheckStatus.PASS,
          required: true,
        }),
      );
      expect(checkRepo.save).toHaveBeenCalled();

      // Attempt transitioned to IN_PROGRESS and trustedTerminalId materialized
      expect(attempt.status).toBe(ActivationAttemptStatus.IN_PROGRESS);
      expect(attempt.trustedTerminalId).toBe(candidateTerminalId);
      expect(attemptRepo.save).toHaveBeenCalledWith(attempt);
    });

    it('triangulation: idempotent ingestion for identical check result and details', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        candidateTerminalId,
        trustedTerminalId: candidateTerminalId,
        status: ActivationAttemptStatus.IN_PROGRESS,
      };
      const existingCheck = {
        id: 'check-1',
        tenantId,
        activationAttemptId: attemptId,
        checkCode: ActivationCheckCode.TERMINAL_LINKED,
        status: ActivationCheckStatus.PASS,
        evidenceType: 'DEVICE_IDENTITY',
      };
      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      checkRepo.findOne.mockResolvedValueOnce(existingCheck);

      const result = await service.ingestCheck(
        attemptId,
        {
          checkCode: ActivationCheckCode.TERMINAL_LINKED,
          status: ActivationCheckStatus.PASS,
          evidenceType: 'DEVICE_IDENTITY',
        },
        devicePrincipal,
      );

      expect(result.id).toBe('check-1');
      expect(checkRepo.create).not.toHaveBeenCalled();
    });

    it('triangulation: raises INTEGRITY_CONFLICT when replaying existing check with contradictory status', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        candidateTerminalId,
        trustedTerminalId: candidateTerminalId,
        status: ActivationAttemptStatus.IN_PROGRESS,
      };
      const existingCheck = {
        id: 'check-1',
        tenantId,
        activationAttemptId: attemptId,
        checkCode: ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
        status: ActivationCheckStatus.PASS,
      };
      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      checkRepo.findOne.mockResolvedValueOnce(existingCheck);

      await expect(
        service.ingestCheck(
          attemptId,
          {
            checkCode: ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
            status: ActivationCheckStatus.FAIL,
          },
          devicePrincipal,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('ONB1.7C — Check Catalogue & Backend Finalizer', () => {
    const attemptId = 'attempt-uuid-1';
    const allChecksPass = [
      ActivationCheckCode.TERMINAL_LINKED,
      ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
      ActivationCheckCode.AUTHORIZED_USER_LOCAL,
      ActivationCheckCode.PRINTER_AVAILABLE,
      ActivationCheckCode.TEST_PRINT,
      ActivationCheckCode.SQLITE_DURABILITY,
      ActivationCheckCode.OFFLINE_SALE_PAID,
      ActivationCheckCode.SALE_RECEIPT_PATH,
      ActivationCheckCode.OUTBOX_DURABLE,
      ActivationCheckCode.POST_RECONNECT_SYNC,
    ].map((checkCode) => ({
      id: `chk-${checkCode}`,
      tenantId,
      activationAttemptId: attemptId,
      checkCode,
      required: true,
      status: ActivationCheckStatus.PASS,
    }));

    it('finalizes attempt with PASS and transitions session to ACTIVATED when all checks PASS', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        verificationTicketId: 'verification-invoice-1',
        status: ActivationAttemptStatus.IN_PROGRESS,
        completedAt: null,
        warningsCount: 0,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(allChecksPass);

      const result = await service.finalizeActivation(
        tenantId,
        attemptId,
        userId,
      );

      expect(result.status).toBe(ActivationAttemptStatus.PASS);
      expect(result.completedAt).toBeDefined();
      expect(session.lifecycleState).toBe(OnboardingLifecycleState.ACTIVATED);
      expect(session.activatedAt).toBeDefined();
      expect(followUpRepo.save).not.toHaveBeenCalled();
    });

    describe('Issue #957 — contract V2 (invoice-free activation)', () => {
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
      ] as const;

      const buildV2Checks = (proposedSequence = 8) =>
        v2Codes.map((checkCode) => ({
          id: `chk-${checkCode}`,
          tenantId,
          activationAttemptId: attemptId,
          checkCode,
          required: true,
          status: ActivationCheckStatus.PASS,
          evidenceRef: null,
          detailsSanitizedJson:
            checkCode === ActivationCheckCode.VERIFICATION_SEQUENCE_DRY_RUN
              ? { proposedSequence }
              : null,
        }));

      const buildV2Attempt = () => ({
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        candidateTerminalId: 'pos-term-01',
        contractVersion: 2,
        verificationTicketId: null,
        status: ActivationAttemptStatus.IN_PROGRESS,
        completedAt: null,
        warningsCount: 0,
      });

      const buildSession = () => ({
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      });

      const mockWatermark = (highest: number | null, throws = false) => {
        transactionalManager.query.mockImplementation((sql: string) => {
          if (typeof sql === 'string' && sql.includes('FROM invoices')) {
            if (throws) return Promise.reject(new Error('invoices unreadable'));
            return Promise.resolve([
              { maxSeq: highest === null ? null : String(highest) },
            ]);
          }
          return Promise.resolve(undefined);
        });
      };

      it('PASSes on invoice-free evidence and never looks up a verification invoice', async () => {
        attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
        sessionRepo.findOne.mockResolvedValueOnce(buildSession());
        checkRepo.find.mockResolvedValueOnce(buildV2Checks(8));
        mockWatermark(7);

        const result = await service.finalizeActivation(
          tenantId,
          attemptId,
          userId,
        );

        expect(result.status).toBe(ActivationAttemptStatus.PASS);
        expect(invoiceRepo.findOne).not.toHaveBeenCalled();
      });

      it('fails with FISCAL_SEQUENCE_RECOVERY_REQUIRED when the proposal collides with the cloud watermark', async () => {
        attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
        sessionRepo.findOne.mockResolvedValueOnce(buildSession());
        checkRepo.find.mockResolvedValueOnce(buildV2Checks(8));
        // The cloud already issued 8: the terminal's claimed next folio is taken.
        mockWatermark(8);

        const result = await service.finalizeActivation(
          tenantId,
          attemptId,
          userId,
        );

        expect(result.status).toBe(ActivationAttemptStatus.FAIL);
        expect(result.failureCode).toBe('FISCAL_SEQUENCE_RECOVERY_REQUIRED');
      });

      it('fails closed when the cloud watermark cannot be read', async () => {
        attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
        sessionRepo.findOne.mockResolvedValueOnce(buildSession());
        checkRepo.find.mockResolvedValueOnce(buildV2Checks(8));
        mockWatermark(0, true);

        const result = await service.finalizeActivation(
          tenantId,
          attemptId,
          userId,
        );

        expect(result.status).toBe(ActivationAttemptStatus.FAIL);
        expect(result.failureCode).toBe('FISCAL_SEQUENCE_RECOVERY_REQUIRED');
      });

      it('fails with VERIFICATION_SEQUENCE_DRY_RUN_INVALID when the evidence carries no usable proposal', async () => {
        attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
        sessionRepo.findOne.mockResolvedValueOnce(buildSession());
        const checks = buildV2Checks(0);
        checkRepo.find.mockResolvedValueOnce(checks);
        mockWatermark(3);

        const result = await service.finalizeActivation(
          tenantId,
          attemptId,
          userId,
        );

        expect(result.status).toBe(ActivationAttemptStatus.FAIL);
        expect(result.failureCode).toBe(
          'VERIFICATION_SEQUENCE_DRY_RUN_INVALID',
        );
      });

      it('names the contract drift when a V2 attempt only carries legacy V1 evidence', async () => {
        attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
        sessionRepo.findOne.mockResolvedValueOnce(buildSession());
        checkRepo.find.mockResolvedValueOnce(allChecksPass);

        const result = await service.finalizeActivation(
          tenantId,
          attemptId,
          userId,
        );

        expect(result.status).toBe(ActivationAttemptStatus.FAIL);
        expect(result.failureCode).toBe('ACTIVATION_CONTRACT_MISMATCH');
      });

      it('a V1 attempt finalizes on its invoice even when the dry-run watermark is behind', async () => {
        const attempt = {
          id: attemptId,
          tenantId,
          onboardingSessionId: 'sess-1',
          contractVersion: 1,
          verificationTicketId: 'verification-invoice-1',
          status: ActivationAttemptStatus.IN_PROGRESS,
          completedAt: null,
          warningsCount: 0,
        };
        attemptRepo.findOne.mockResolvedValueOnce(attempt);
        sessionRepo.findOne.mockResolvedValueOnce(buildSession());
        checkRepo.find.mockResolvedValueOnce(allChecksPass);
        mockWatermark(99);

        const result = await service.finalizeActivation(
          tenantId,
          attemptId,
          userId,
        );

        expect(result.status).toBe(ActivationAttemptStatus.PASS);
      });

      describe('Issue #961 — reject mock printer evidence at finalization', () => {
        const buildV2ChecksWithPrinterDetails = (
          overrides: Partial<
            Record<ActivationCheckCode, Record<string, unknown>>
          >,
        ) =>
          buildV2Checks(8).map((chk) => {
            const override = overrides[chk.checkCode];
            return override ? { ...chk, detailsSanitizedJson: override } : chk;
          });

        it.each(['MOCK', 'mock', '  Mock  '])(
          'rejects finalizeActivation when NON_FISCAL_TEST_PRINT has driverType=%s',
          async (driverType) => {
            const session = buildSession();
            attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
            sessionRepo.findOne.mockResolvedValueOnce(session);
            checkRepo.find.mockResolvedValueOnce(
              buildV2ChecksWithPrinterDetails({
                [ActivationCheckCode.NON_FISCAL_TEST_PRINT]: {
                  driverType,
                  simulated: true,
                },
              }),
            );
            mockWatermark(7);

            const result = await service.finalizeActivation(
              tenantId,
              attemptId,
              userId,
            );

            expect(result.status).toBe(ActivationAttemptStatus.FAIL);
            expect(result.failureCode).toBe(
              'ACTIVATION_MOCK_PRINTER_EVIDENCE_NOT_ALLOWED',
            );
            expect(session.lifecycleState).not.toBe(
              OnboardingLifecycleState.ACTIVATED,
            );
          },
        );

        it('rejects finalizeActivation when NON_FISCAL_TEST_PRINT has simulated=true even without driverType', async () => {
          attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
          sessionRepo.findOne.mockResolvedValueOnce(buildSession());
          checkRepo.find.mockResolvedValueOnce(
            buildV2ChecksWithPrinterDetails({
              [ActivationCheckCode.NON_FISCAL_TEST_PRINT]: {
                simulated: true,
              },
            }),
          );
          mockWatermark(7);

          const result = await service.finalizeActivation(
            tenantId,
            attemptId,
            userId,
          );

          expect(result.status).toBe(ActivationAttemptStatus.FAIL);
          expect(result.failureCode).toBe(
            'ACTIVATION_MOCK_PRINTER_EVIDENCE_NOT_ALLOWED',
          );
        });

        it('rejects finalizeActivation when PRINTER_AVAILABLE has driverType=MOCK', async () => {
          attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
          sessionRepo.findOne.mockResolvedValueOnce(buildSession());
          checkRepo.find.mockResolvedValueOnce(
            buildV2ChecksWithPrinterDetails({
              [ActivationCheckCode.PRINTER_AVAILABLE]: {
                driverType: 'MOCK',
                simulated: true,
              },
            }),
          );
          mockWatermark(7);

          const result = await service.finalizeActivation(
            tenantId,
            attemptId,
            userId,
          );

          expect(result.status).toBe(ActivationAttemptStatus.FAIL);
          expect(result.failureCode).toBe(
            'ACTIVATION_MOCK_PRINTER_EVIDENCE_NOT_ALLOWED',
          );
        });

        it('rejects finalizeActivation when V1 TEST_PRINT has driverType=MOCK', async () => {
          const attempt = {
            id: attemptId,
            tenantId,
            onboardingSessionId: 'sess-1',
            contractVersion: 1,
            verificationTicketId: 'verification-invoice-1',
            status: ActivationAttemptStatus.IN_PROGRESS,
            completedAt: null,
            warningsCount: 0,
          };
          const v1ChecksWithMockPrint = allChecksPass.map((chk) =>
            chk.checkCode === ActivationCheckCode.TEST_PRINT
              ? {
                  ...chk,
                  detailsSanitizedJson: { driverType: 'MOCK', simulated: true },
                }
              : chk,
          );

          attemptRepo.findOne.mockResolvedValueOnce(attempt);
          sessionRepo.findOne.mockResolvedValueOnce(buildSession());
          checkRepo.find.mockResolvedValueOnce(v1ChecksWithMockPrint);

          const result = await service.finalizeActivation(
            tenantId,
            attemptId,
            userId,
          );

          expect(result.status).toBe(ActivationAttemptStatus.FAIL);
          expect(result.failureCode).toBe(
            'ACTIVATION_MOCK_PRINTER_EVIDENCE_NOT_ALLOWED',
          );
        });

        it.each(['IPOS_Q80', 'SUNMI_V2S'])(
          'accepts finalizeActivation when NON_FISCAL_TEST_PRINT and PRINTER_AVAILABLE use real driver %s',
          async (driverType) => {
            const session = buildSession();
            attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());
            sessionRepo.findOne.mockResolvedValueOnce(session);
            checkRepo.find.mockResolvedValueOnce(
              buildV2ChecksWithPrinterDetails({
                [ActivationCheckCode.PRINTER_AVAILABLE]: {
                  driverType,
                  simulated: false,
                },
                [ActivationCheckCode.NON_FISCAL_TEST_PRINT]: {
                  driverType,
                  simulated: false,
                },
              }),
            );
            mockWatermark(7);

            const result = await service.finalizeActivation(
              tenantId,
              attemptId,
              userId,
            );

            expect(result.status).toBe(ActivationAttemptStatus.PASS);
            expect(result.failureCode).toBeUndefined();
            expect(session.lifecycleState).toBe(
              OnboardingLifecycleState.ACTIVATED,
            );
          },
        );
      });

      it('syncVerificationSale rejects a V2 attempt before touching the invoice pipeline', async () => {
        attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());

        await expect(
          service.syncVerificationSale(
            attemptId,
            {
              documentType: 'SALE',
              flowType: 'sales',
              invoiceId: 'inv-1',
              invoice: { id: 'inv-1' },
              sourceDeviceId: 'pos-term-01',
              terminalId: 'pos-term-01',
            } as any,
            { tenantId, terminalId: 'pos-term-01' },
          ),
        ).rejects.toThrow(BadRequestException);
      });

      it('claimFirstSuccessfulSale rejects a V2 attempt', async () => {
        attemptRepo.findOne.mockResolvedValueOnce(buildV2Attempt());

        await expect(
          service.claimFirstSuccessfulSale(
            attemptId,
            {
              ticketId: 'inv-1',
              declarativeTenantId: tenantId,
              declarativeTerminalId: 'pos-term-01',
              activationAttemptId: attemptId,
              deviceOccurredAt: '2026-10-23T12:00:00.000Z',
              clockConfidence: 'ANCHORED',
            } as any,
            { tenantId, terminalId: 'pos-term-01' },
          ),
        ).rejects.toThrow(BadRequestException);
      });
    });

    it('finalizes attempt with PASS_WITH_WARNING and creates ActivationFollowUp when only POST_RECONNECT_SYNC has WARNING', async () => {
      const checksWithWarning = allChecksPass.map((c) =>
        c.checkCode === ActivationCheckCode.POST_RECONNECT_SYNC
          ? {
              ...c,
              status: ActivationCheckStatus.WARNING,
              evidenceRef: 'ref-wan-timeout',
            }
          : c,
      );

      const attempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        verificationTicketId: 'verification-invoice-1',
        status: ActivationAttemptStatus.IN_PROGRESS,
        completedAt: null,
        warningsCount: 0,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(checksWithWarning);

      const result = await service.finalizeActivation(
        tenantId,
        attemptId,
        userId,
      );

      expect(result.status).toBe(ActivationAttemptStatus.PASS_WITH_WARNING);
      expect(result.warningsCount).toBe(1);
      expect(session.lifecycleState).toBe(OnboardingLifecycleState.ACTIVATED);
      expect(session.activatedAt).toBeDefined();

      expect(followUpRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId,
          activationAttemptId: attemptId,
          warningCode: 'POST_RECONNECT_SYNC_TRANSIENT',
          status: 'OPEN',
          openedBy: userId,
        }),
      );
      expect(followUpRepo.save).toHaveBeenCalled();
    });

    it('finalizes V2 attempt with PASS_WITH_WARNING and BYOD_NO_PRINTER_CONFIGURED when printer checks declare NONE + noPrinterMode (#1080)', async () => {
      const noPrinterDetails = {
        driverType: 'NONE',
        noPrinterMode: true,
        simulated: false,
      };
      const v2Checks = [
        ActivationCheckCode.TERMINAL_LINKED,
        ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
        ActivationCheckCode.AUTHORIZED_USER_LOCAL,
        ActivationCheckCode.PRINTER_AVAILABLE,
        ActivationCheckCode.NON_FISCAL_TEST_PRINT,
        ActivationCheckCode.SQLITE_DURABILITY,
        ActivationCheckCode.VERIFICATION_SEQUENCE_DRY_RUN,
        ActivationCheckCode.OUTBOX_DURABLE,
        ActivationCheckCode.POST_RECONNECT_SYNC,
      ].map((code) => ({
        id: `chk-${code}`,
        tenantId,
        activationAttemptId: attemptId,
        checkCode: code,
        required: true,
        status:
          code === ActivationCheckCode.PRINTER_AVAILABLE ||
          code === ActivationCheckCode.NON_FISCAL_TEST_PRINT
            ? ActivationCheckStatus.WARNING
            : ActivationCheckStatus.PASS,
        evidenceRef:
          code === ActivationCheckCode.PRINTER_AVAILABLE ||
          code === ActivationCheckCode.NON_FISCAL_TEST_PRINT
            ? 'NO_PRINTER_CONFIGURED'
            : `ref-${code}`,
        detailsSanitizedJson:
          code === ActivationCheckCode.PRINTER_AVAILABLE ||
          code === ActivationCheckCode.NON_FISCAL_TEST_PRINT
            ? noPrinterDetails
            : code === ActivationCheckCode.VERIFICATION_SEQUENCE_DRY_RUN
              ? { proposedSequence: 1 }
              : null,
      }));

      const attempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        contractVersion: 2,
        verificationTicketId: null,
        status: ActivationAttemptStatus.IN_PROGRESS,
        completedAt: null,
        warningsCount: 0,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(v2Checks);

      const result = await service.finalizeActivation(
        tenantId,
        attemptId,
        userId,
      );

      expect(result.status).toBe(ActivationAttemptStatus.PASS_WITH_WARNING);
      expect(result.warningsCount).toBe(2);
      expect(session.lifecycleState).toBe(OnboardingLifecycleState.ACTIVATED);
      expect(followUpRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId,
          activationAttemptId: attemptId,
          warningCode: 'BYOD_NO_PRINTER_CONFIGURED',
          closureEvidenceRef: 'NO_PRINTER_CONFIGURED',
          status: 'OPEN',
        }),
      );
    });

    it('rejects WARNING on PRINTER_AVAILABLE when driverType=NONE omits noPrinterMode=true (#1080)', async () => {
      const checksMissingOptIn = allChecksPass.map((c) =>
        c.checkCode === ActivationCheckCode.PRINTER_AVAILABLE
          ? {
              ...c,
              status: ActivationCheckStatus.WARNING,
              detailsSanitizedJson: { driverType: 'NONE', simulated: false },
            }
          : c,
      );
      const attempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        verificationTicketId: 'verification-invoice-1',
        status: ActivationAttemptStatus.IN_PROGRESS,
        completedAt: null,
        warningsCount: 0,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(checksMissingOptIn);

      const result = await service.finalizeActivation(
        tenantId,
        attemptId,
        userId,
      );

      expect(result.status).toBe(ActivationAttemptStatus.FAIL);
      expect(result.failureCode).toBe('INVALID_WARNING_PRINTER_AVAILABLE');
    });

    it('still rejects MOCK/simulated printer evidence even when noPrinterMode=true (#961 + #1080)', async () => {
      const checksMockDisguised = allChecksPass.map((c) =>
        c.checkCode === ActivationCheckCode.PRINTER_AVAILABLE
          ? {
              ...c,
              status: ActivationCheckStatus.WARNING,
              detailsSanitizedJson: {
                driverType: 'NONE',
                noPrinterMode: true,
                simulated: true,
              },
            }
          : c,
      );
      const attempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        verificationTicketId: 'verification-invoice-1',
        status: ActivationAttemptStatus.IN_PROGRESS,
        completedAt: null,
        warningsCount: 0,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(checksMockDisguised);

      const result = await service.finalizeActivation(
        tenantId,
        attemptId,
        userId,
      );

      expect(result.status).toBe(ActivationAttemptStatus.FAIL);
      expect(result.failureCode).toBe('INVALID_WARNING_PRINTER_AVAILABLE');
    });

    it('finalizes attempt with FAIL and reverts session to SALE_READY when a required check fails', async () => {
      const checksWithFailure = allChecksPass.map((c) =>
        c.checkCode === ActivationCheckCode.SQLITE_DURABILITY
          ? { ...c, status: ActivationCheckStatus.FAIL }
          : c,
      );

      const attempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        verificationTicketId: 'verification-invoice-1',
        status: ActivationAttemptStatus.IN_PROGRESS,
        completedAt: null,
        failureCode: null,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(checksWithFailure);

      const result = await service.finalizeActivation(
        tenantId,
        attemptId,
        userId,
      );

      expect(result.status).toBe(ActivationAttemptStatus.FAIL);
      expect(result.failureCode).toBe('CHECK_FAILED_SQLITE_DURABILITY');
      expect(session.lifecycleState).toBe(OnboardingLifecycleState.SALE_READY);
      expect(session.activatedAt).toBeNull();
    });

    it('finalizes attempt with FAIL when required checks are missing', async () => {
      const partialChecks = allChecksPass.slice(0, 5); // Only 5 of 10 checks

      const attempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        verificationTicketId: 'verification-invoice-1',
        status: ActivationAttemptStatus.IN_PROGRESS,
        completedAt: null,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(partialChecks);

      const result = await service.finalizeActivation(
        tenantId,
        attemptId,
        userId,
      );

      expect(result.status).toBe(ActivationAttemptStatus.FAIL);
      expect(result.failureCode).toBe('MISSING_REQUIRED_CHECKS');
      expect(session.lifecycleState).toBe(OnboardingLifecycleState.SALE_READY);
    });

    it('idempotent replay returns existing completed attempt without mutating session', async () => {
      const completedAttempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        status: ActivationAttemptStatus.PASS,
        completedAt: new Date('2026-09-04T12:00:00Z'),
      };

      attemptRepo.findOne.mockResolvedValueOnce(completedAttempt);

      const result = await service.finalizeActivation(
        tenantId,
        attemptId,
        userId,
      );

      expect(result.id).toBe(attemptId);
      expect(checkRepo.find).not.toHaveBeenCalled();
      expect(sessionRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('ActivationService — ONB1.7D–F Convergence Reconciler & Hardening', () => {
    const attemptId = 'attempt-uuid-conv-1';

    it('records audit log on StartActivation', async () => {
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.SALE_READY,
      };
      sessionRepo.findOne.mockResolvedValueOnce(session);

      await service.startActivation(
        tenantId,
        { candidateTerminalId: 'term-conv-1' },
        userId,
      );

      expect(changeLogService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId,
          actor: { userId },
          action: 'ONBOARDING_ACTIVATION_ATTEMPT_STARTED',
          targetType: 'ActivationAttempt',
        }),
      );
    });

    it('records audit log on check failure ingestion', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        candidateTerminalId: 'pos-term-01',
        status: ActivationAttemptStatus.IN_PROGRESS,
      };
      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      checkRepo.findOne.mockResolvedValueOnce(null);

      const devicePrincipal: DevicePrincipal = {
        tenantId,
        terminalId: 'pos-term-01',
      };

      await service.ingestCheck(
        attemptId,
        {
          checkCode: ActivationCheckCode.TEST_PRINT,
          status: ActivationCheckStatus.FAIL,
        },
        devicePrincipal,
      );

      expect(changeLogService.log).toHaveBeenCalledTimes(1);
      expect(changeLogService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId,
          action: 'ONBOARDING_ACTIVATION_CHECK_FAILED',
          targetType: 'ActivationCheckResult',
        }),
      );
    });

    it('does not record audit log on idempotent re-ingest of a persisted FAIL check', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        candidateTerminalId: 'pos-term-01',
        trustedTerminalId: 'pos-term-01',
        status: ActivationAttemptStatus.IN_PROGRESS,
      };
      const existingCheck = {
        id: 'check-1',
        tenantId,
        activationAttemptId: attemptId,
        checkCode: ActivationCheckCode.TEST_PRINT,
        status: ActivationCheckStatus.FAIL,
        evidenceType: null,
        evidenceRef: null,
      };
      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      checkRepo.findOne.mockResolvedValueOnce(existingCheck);

      const devicePrincipal: DevicePrincipal = {
        tenantId,
        terminalId: 'pos-term-01',
      };

      await service.ingestCheck(
        attemptId,
        {
          checkCode: ActivationCheckCode.TEST_PRINT,
          status: ActivationCheckStatus.FAIL,
        },
        devicePrincipal,
      );

      expect(checkRepo.save).toHaveBeenCalled();
      expect(changeLogService.log).not.toHaveBeenCalled();
    });

    it('records audit log on FinalizeActivation (PASS)', async () => {
      const allChecksPass = V1_REQUIRED_ACTIVATION_CHECKS.map((code) => ({
        id: `chk-${code}`,
        checkCode: code,
        status: ActivationCheckStatus.PASS,
      }));

      const attempt = {
        id: attemptId,
        tenantId,
        onboardingSessionId: 'sess-1',
        verificationTicketId: 'verification-invoice-1',
        status: ActivationAttemptStatus.IN_PROGRESS,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(allChecksPass);

      await service.finalizeActivation(tenantId, attemptId, userId);

      expect(changeLogService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId,
          actor: { userId },
          action: 'ONBOARDING_ACTIVATION_FINALIZED',
          targetType: 'ActivationAttempt',
          changes: expect.objectContaining({
            status: ActivationAttemptStatus.PASS,
          }),
        }),
      );
    });

    it('reconcileFollowUpConvergence auto-closes follow-up when POST_RECONNECT_SYNC converges to PASS without altering activatedAt', async () => {
      const originalActivatedAt = new Date('2026-09-04T10:00:00Z');
      const openFollowUp = {
        id: 'fup-conv-1',
        tenantId,
        activationAttemptId: attemptId,
        warningCode: 'POST_RECONNECT_SYNC_TRANSIENT',
        status: ActivationFollowUpStatus.OPEN,
        openedAt: new Date('2026-09-04T10:00:00Z'),
        closureEvidenceRef: null,
        closedAt: null,
        closedBy: null,
      };

      const convergedCheck = {
        id: 'chk-sync-pass',
        tenantId,
        activationAttemptId: attemptId,
        checkCode: ActivationCheckCode.POST_RECONNECT_SYNC,
        status: ActivationCheckStatus.PASS,
        evidenceRef: 'SYNC_BATCH_ACK_12345',
      };

      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATED,
        activatedAt: originalActivatedAt,
      };

      followUpRepo.find.mockResolvedValueOnce([openFollowUp]);
      checkRepo.findOne.mockResolvedValueOnce(convergedCheck);
      sessionRepo.findOne.mockResolvedValueOnce(session);

      const result = await service.reconcileFollowUpConvergence(tenantId);

      expect(result.evaluatedCount).toBe(1);
      expect(result.closedCount).toBe(1);
      expect(result.closedFollowUpIds).toContain('fup-conv-1');

      // Verify follow up was mutated to CLOSED by SYSTEM_RECONCILER
      expect(openFollowUp.status).toBe(ActivationFollowUpStatus.CLOSED);
      expect(openFollowUp.closedBy).toBe('SYSTEM_RECONCILER');
      expect(openFollowUp.closedAt).toBeInstanceOf(Date);
      expect(openFollowUp.closureEvidenceRef).toBe('SYNC_BATCH_ACK_12345');

      // Crucial Invariant: activatedAt remains strictly unmodified!
      expect(session.activatedAt).toEqual(originalActivatedAt);
      expect(sessionRepo.save).not.toHaveBeenCalled();

      // Audit logged
      expect(changeLogService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId,
          actor: { ref: 'SYSTEM_RECONCILER' },
          action: 'ONBOARDING_ACTIVATION_FOLLOW_UP_CLOSED',
          targetType: 'ActivationFollowUp',
        }),
      );
    });

    it('reconcileFollowUpConvergence leaves follow-up OPEN when no convergence evidence is available', async () => {
      const openFollowUp = {
        id: 'fup-unresolved',
        tenantId,
        activationAttemptId: attemptId,
        warningCode: 'POST_RECONNECT_SYNC_TRANSIENT',
        status: ActivationFollowUpStatus.OPEN,
      };

      // Check is still WARNING (no convergence)
      const pendingCheck = {
        id: 'chk-sync-warning',
        tenantId,
        activationAttemptId: attemptId,
        checkCode: ActivationCheckCode.POST_RECONNECT_SYNC,
        status: ActivationCheckStatus.WARNING,
      };

      followUpRepo.find.mockResolvedValueOnce([openFollowUp]);
      checkRepo.findOne.mockResolvedValueOnce(pendingCheck);

      const result = await service.reconcileFollowUpConvergence(tenantId);

      expect(result.evaluatedCount).toBe(1);
      expect(result.closedCount).toBe(0);
      expect(result.unresolvedCount).toBe(1);
      expect(openFollowUp.status).toBe(ActivationFollowUpStatus.OPEN);
    });

    it('executeSupportOverride rejects when reason is under 10 characters', async () => {
      await expect(
        service.executeSupportOverride(
          tenantId,
          attemptId,
          {
            reason: 'short',
            overrideAction: SupportOverrideAction.FORCE_FAIL,
          },
          userId,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('executeSupportOverride FORCE_FAIL terminates attempt and reverts session lifecycle', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        status: ActivationAttemptStatus.IN_PROGRESS,
        failureCode: null,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);

      const result = await service.executeSupportOverride(
        tenantId,
        attemptId,
        {
          reason: 'Manual support intervention requested due to hardware fault',
          overrideAction: SupportOverrideAction.FORCE_FAIL,
        },
        userId,
      );

      expect(result.attempt.status).toBe(ActivationAttemptStatus.FAIL);
      expect(result.attempt.failureCode).toBe('SUPPORT_OVERRIDE_FAIL');
      expect(session.lifecycleState).toBe(OnboardingLifecycleState.SALE_READY);

      // Audit logged, riding the tenant-bound transaction's manager
      // (issue #512 slice 7): the override write and its audit entry share
      // the same bound transaction.
      expect(changeLogService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId,
          actor: { userId },
          action: 'ONBOARDING_ACTIVATION_SUPPORT_OVERRIDE',
          targetType: 'ActivationAttempt',
        }),
        transactionalManager,
      );
    });

    it('executeSupportOverride DISMISS_WARNING closes open follow-ups and leaves session ACTIVATED', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        status: ActivationAttemptStatus.PASS_WITH_WARNING,
      };
      const followUp = {
        id: 'fup-override-1',
        tenantId,
        activationAttemptId: attemptId,
        status: ActivationFollowUpStatus.OPEN,
      };
      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATED,
        activatedAt: new Date('2026-09-04T10:00:00Z'),
      };

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      followUpRepo.find.mockResolvedValueOnce([followUp]);
      sessionRepo.findOne.mockResolvedValueOnce(session);

      const result = await service.executeSupportOverride(
        tenantId,
        attemptId,
        {
          reason:
            'Manual approval of transient sync variance under supervision',
          overrideAction: SupportOverrideAction.DISMISS_WARNING,
        },
        userId,
      );

      expect(result.closedFollowUpsCount).toBe(1);
      expect(followUp.status).toBe(ActivationFollowUpStatus.CLOSED);
      expect(session.lifecycleState).toBe(OnboardingLifecycleState.ACTIVATED);
    });

    it('getActivationDiagnostics returns full diagnostic view with matrix of 10 checks and audit trail', async () => {
      const attempt = {
        id: attemptId,
        tenantId,
        candidateTerminalId: 'pos-term-01',
        trustedTerminalId: 'pos-term-01',
        status: ActivationAttemptStatus.IN_PROGRESS,
        requiredFiscalRevision: 1,
        requiredFiscalFingerprint: 'fiscal-fp-1',
        verificationProductId: 'prod-1',
        verificationProductRevision: 1,
        startedAt: new Date(),
        warningsCount: 0,
      };

      const session = {
        id: 'sess-1',
        tenantId,
        lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
        activatedAt: null,
      };

      const recordedChecks = [
        {
          checkCode: ActivationCheckCode.TERMINAL_LINKED,
          status: ActivationCheckStatus.PASS,
          required: true,
          recordedAt: new Date(),
        },
      ];

      attemptRepo.findOne.mockResolvedValueOnce(attempt);
      sessionRepo.findOne.mockResolvedValueOnce(session);
      checkRepo.find.mockResolvedValueOnce(recordedChecks);
      followUpRepo.find.mockResolvedValueOnce([]);
      changeLogService.findByTarget.mockResolvedValueOnce([
        { action: 'ONBOARDING_ACTIVATION_ATTEMPT_STARTED', user_id: userId },
      ]);

      const diag = await service.getActivationDiagnostics(tenantId, attemptId);

      // The audit-trail read rides the tenant-bound transaction's manager
      // (issue #512 slice 7), never the pooled repository.
      expect(changeLogService.findByTarget).toHaveBeenCalledWith(
        tenantId,
        'ActivationAttempt',
        attemptId,
        transactionalManager,
      );

      expect(diag.attempt.id).toBe(attemptId);
      expect(diag.session.lifecycleState).toBe(
        OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
      );
      expect(diag.checksMatrix).toHaveLength(10);
      // 1 recorded + 9 missing
      expect(diag.missingChecks).toHaveLength(9);
      expect(
        diag.checksMatrix.find(
          (c) => c.checkCode === ActivationCheckCode.TERMINAL_LINKED,
        )?.status,
      ).toBe(ActivationCheckStatus.PASS);
      expect(
        diag.checksMatrix.find(
          (c) => c.checkCode === ActivationCheckCode.SQLITE_DURABILITY,
        )?.isMissing,
      ).toBe(true);
      expect(diag.auditTrail).toHaveLength(1);
    });
  });
});

describe('ActivationService — transaction-local tenant binding (RLS pre-policy)', () => {
  const tenantId = 'tenant-founder-01';
  const terminalId = 'pos-term-01';
  const userId = 'user-owner-01';
  const devicePrincipal: DevicePrincipal = { tenantId, terminalId };

  let service: ActivationService;
  let dataSource: any;
  let setConfigCalls: Array<{ sql: string; params: unknown[] }>;
  let accessOrder: string[];
  let attemptRepo: any;
  let checkRepo: any;
  let followUpRepo: any;
  let sessionRepo: any;

  beforeEach(() => {
    setConfigCalls = [];
    accessOrder = [];

    const makeRepo = (name: string) => ({
      findOne: jest.fn(async () => {
        accessOrder.push(`${name}.findOne`);
        return null;
      }),
      find: jest.fn(async () => {
        accessOrder.push(`${name}.find`);
        return [] as unknown[];
      }),
      create: jest.fn((dto: any) => ({ ...dto, id: `${name}-uuid-1` })),
      save: jest.fn(async (entity: any) => {
        accessOrder.push(`${name}.save`);
        return entity;
      }),
    });

    attemptRepo = makeRepo('attempt');
    checkRepo = makeRepo('check');
    followUpRepo = makeRepo('followUp');
    sessionRepo = makeRepo('session');
    const invoiceRepo = makeRepo('invoice');

    dataSource = {
      transaction: jest.fn(async (cb: (m: any) => Promise<unknown>) =>
        cb({
          query: jest.fn(async (sql: string, params: unknown[]) => {
            accessOrder.push('set_config');
            setConfigCalls.push({ sql, params });
            return undefined;
          }),
          getRepository: (entityClass: any) => {
            if (entityClass === ActivationAttempt) return attemptRepo;
            if (entityClass === ActivationCheckResult) return checkRepo;
            if (entityClass === ActivationFollowUp) return followUpRepo;
            if (entityClass === OnboardingSession) return sessionRepo;
            if (entityClass === Invoice) return invoiceRepo;
            return null;
          },
        }),
      ),
    };

    service = new ActivationService(
      attemptRepo,
      checkRepo,
      followUpRepo,
      sessionRepo,
      {
        getLatestRevision: jest.fn().mockResolvedValue({
          revision: 2,
          fingerprint: 'fiscal-sha256-rev2',
        }),
      } as any,
      {
        getVerificationProductCandidate: jest.fn().mockResolvedValue({
          verificationProductId: 'prod-uuid-10',
          verificationProductRevision: 1,
          verificationProductFingerprint: 'product-sha256-rev1',
        }),
      } as any,
      { evaluate: jest.fn().mockResolvedValue({ saleReady: true }) } as any,
      dataSource,
      {
        log: jest.fn().mockResolvedValue(undefined),
        findByTarget: jest.fn().mockResolvedValue([]),
      } as any,
    );
  });

  const publicPaths: Array<{ name: string; run: () => Promise<unknown> }> = [
    {
      name: 'syncVerificationSale',
      run: () =>
        service.syncVerificationSale(
          'attempt-uuid-1',
          {
            documentType: 'SALE',
            flowType: 'sales',
            invoiceId: 'verification-invoice-1',
            invoice: { id: 'verification-invoice-1' },
            sourceDeviceId: terminalId,
            terminalId,
          } as any,
          devicePrincipal,
        ),
    },
    {
      name: 'claimFirstSuccessfulSale',
      run: () =>
        service.claimFirstSuccessfulSale(
          'attempt-uuid-1',
          {
            declarativeTenantId: tenantId,
            declarativeTerminalId: terminalId,
            activationAttemptId: 'attempt-uuid-1',
            ticketId: 'verification-invoice-1',
            deviceOccurredAt: new Date().toISOString(),
          } as any,
          devicePrincipal,
        ),
    },
    {
      name: 'startActivation',
      run: () =>
        service.startActivation(
          tenantId,
          { candidateTerminalId: terminalId },
          userId,
        ),
    },
    {
      name: 'ingestCheck',
      run: () =>
        service.ingestCheck(
          'attempt-uuid-1',
          {
            checkCode: ActivationCheckCode.TERMINAL_LINKED,
            status: ActivationCheckStatus.PASS,
          },
          devicePrincipal,
        ),
    },
    {
      name: 'finalizeActivation',
      run: () => service.finalizeActivation(tenantId, 'attempt-uuid-1', userId),
    },
    {
      name: 'getAttempt',
      run: () => service.getAttempt(tenantId, 'attempt-uuid-1'),
    },
    {
      name: 'getActiveAttempt',
      run: () => service.getActiveAttempt(tenantId),
    },
    {
      name: 'getFollowUps',
      run: () => service.getFollowUps(tenantId, 'attempt-uuid-1'),
    },
    {
      name: 'closeFollowUp',
      run: () =>
        service.closeFollowUp(
          tenantId,
          'follow-up-uuid-1',
          { closureEvidenceRef: 'ref-1' },
          userId,
        ),
    },
    {
      name: 'reconcileFollowUpConvergence',
      run: () => service.reconcileFollowUpConvergence(tenantId),
    },
    {
      name: 'executeSupportOverride',
      run: () =>
        service.executeSupportOverride(
          tenantId,
          'attempt-uuid-1',
          {
            reason: 'Manual support intervention requested',
            overrideAction: SupportOverrideAction.FORCE_FAIL,
          },
          userId,
        ),
    },
    {
      name: 'getActivationDiagnostics',
      run: () => service.getActivationDiagnostics(tenantId, 'attempt-uuid-1'),
    },
    {
      name: 'provisionDeviceCredential',
      run: () => service.provisionDeviceCredential(tenantId, 'attempt-uuid-1'),
    },
    {
      name: 'confirmDeviceCredential',
      run: () =>
        service.confirmDeviceCredential(tenantId, 'attempt-uuid-1', {
          deviceId: terminalId,
          credentialId: 'cred-1',
          credentialVersion: 1,
          renewalSecret: 'renewal-secret',
        }),
    },
    {
      name: 'resolveLatestFinalizedAttemptForDevice',
      run: () =>
        service.resolveLatestFinalizedAttemptForDevice(tenantId, terminalId),
    },
    {
      name: 'provisionBootstrapDeviceCredential',
      run: () =>
        service.provisionBootstrapDeviceCredential(tenantId, terminalId),
    },
    {
      name: 'confirmBootstrapDeviceCredential',
      run: () =>
        service.confirmBootstrapDeviceCredential(tenantId, {
          deviceId: terminalId,
          credentialId: 'cred-1',
          credentialVersion: 1,
          renewalSecret: 'renewal-secret',
        }),
    },
  ];

  it.each(publicPaths.map((p) => [p.name]))(
    'binds app.tenant_id inside a DataSource transaction before repository access: %s',
    async (name) => {
      const path = publicPaths.find((p) => p.name === name);
      // Outcomes are asserted by the behavioral suites; this suite asserts the
      // binding contract, which holds whether the path resolves or rejects.
      await path.run().catch(() => undefined);

      expect(dataSource.transaction).toHaveBeenCalled();
      expect(setConfigCalls.length).toBeGreaterThanOrEqual(1);
      for (const call of setConfigCalls) {
        // Exact SQL: the tenant id is a bound parameter, never interpolated.
        expect(call.sql).toBe("SELECT set_config('app.tenant_id', $1, true)");
        expect(call.params).toEqual([tenantId]);
      }
      // Ordering: the transaction-local bind precedes every repository access.
      expect(accessOrder[0]).toBe('set_config');
    },
  );

  it('opens no transaction and issues no SQL for a blank tenant id', async () => {
    await expect(service.reconcileFollowUpConvergence('   ')).rejects.toThrow(
      BadRequestException,
    );

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(setConfigCalls).toHaveLength(0);
    expect(accessOrder).toHaveLength(0);
  });

  it('reconcileFollowUpConvergence binds once per convergence transaction', async () => {
    followUpRepo.find.mockImplementationOnce(async () => {
      accessOrder.push('followUp.find');
      return [
        {
          id: 'fup-1',
          tenantId,
          activationAttemptId: 'attempt-uuid-1',
          status: ActivationFollowUpStatus.OPEN,
          closureEvidenceRef: null,
        },
        {
          id: 'fup-2',
          tenantId,
          activationAttemptId: 'attempt-uuid-1',
          status: ActivationFollowUpStatus.OPEN,
          closureEvidenceRef: null,
        },
      ];
    });
    checkRepo.findOne.mockImplementationOnce(async () => {
      accessOrder.push('check.findOne');
      return {
        id: 'chk-sync-1',
        tenantId,
        activationAttemptId: 'attempt-uuid-1',
        checkCode: ActivationCheckCode.POST_RECONNECT_SYNC,
        status: ActivationCheckStatus.PASS,
        evidenceRef: 'SYNC_BATCH_ACK_1',
      };
    });
    checkRepo.findOne.mockImplementationOnce(async () => {
      accessOrder.push('check.findOne');
      return {
        id: 'chk-sync-2',
        tenantId,
        activationAttemptId: 'attempt-uuid-1',
        checkCode: ActivationCheckCode.POST_RECONNECT_SYNC,
        status: ActivationCheckStatus.PASS,
        evidenceRef: 'SYNC_BATCH_ACK_2',
      };
    });

    const result = await service.reconcileFollowUpConvergence(tenantId);

    expect(result.closedCount).toBe(2);
    // One transaction for the scan plus one per follow-up convergence step;
    // each transaction binds the tenant context exactly once at its start.
    expect(dataSource.transaction).toHaveBeenCalledTimes(3);
    expect(setConfigCalls).toHaveLength(3);
    expect(accessOrder.slice(0, 2)).toEqual(['set_config', 'followUp.find']);
  });
});

describe('ActivationService — claimFirstSuccessfulSale re-activation (issue #556)', () => {
  const tenantId = 'tenant-founder-01';
  const terminalId = 'pos-term-01';
  const devicePrincipal: DevicePrincipal = { tenantId, terminalId };

  const buildService = () => {
    const attemptRepo: any = {
      findOne: jest.fn(async () => ({
        id: 'attempt-uuid-1',
        tenantId,
        candidateTerminalId: terminalId,
        verificationTicketId: null,
      })),
      save: jest.fn(async (entity: any) => entity),
    };
    const sessionRepo: any = {
      findOne: jest.fn(async () => ({
        id: 'session-uuid-1',
        tenantId,
        // RE-ACTIVATION: a previous attempt already set the tenant-level
        // first-sale marker.
        firstSuccessfulSaleAt: new Date('2026-01-01T10:00:00.000Z'),
        lastActivityAt: new Date('2026-01-01T09:00:00.000Z'),
        optimisticVersion: 1,
      })),
      save: jest.fn(async (entity: any) => entity),
    };
    const invoiceRepo: any = {
      findOne: jest.fn(async () => ({
        id: 'verification-invoice-1',
        tenant_id: tenantId,
        isCanceled: false,
        paymentStatus: 'paid',
      })),
    };
    const dataSource: any = {
      transaction: jest.fn(async (cb: (m: any) => Promise<unknown>) =>
        cb({
          query: jest.fn(async () => undefined),
          getRepository: (entityClass: any) => {
            if (entityClass === ActivationAttempt) return attemptRepo;
            if (entityClass === OnboardingSession) return sessionRepo;
            if (entityClass === Invoice) return invoiceRepo;
            return null;
          },
        }),
      ),
    };

    const service = new ActivationService(
      attemptRepo,
      { find: jest.fn() } as any,
      { findOne: jest.fn() } as any,
      sessionRepo,
      {} as any,
      {} as any,
      {} as any,
      dataSource,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
    );

    return { service, attemptRepo, sessionRepo, invoiceRepo };
  };

  const claim = (service: ActivationService) =>
    service.claimFirstSuccessfulSale(
      'attempt-uuid-1',
      {
        declarativeTenantId: tenantId,
        declarativeTerminalId: terminalId,
        activationAttemptId: 'attempt-uuid-1',
        ticketId: 'verification-invoice-1',
        anchoredOccurredAt: '2026-09-24T12:00:00.000Z',
        deviceOccurredAt: '2026-09-24T12:00:01.000Z',
      } as any,
      devicePrincipal,
    );

  it('binds the ticket to the attempt even when the tenant first-sale marker is already set', async () => {
    const { service, attemptRepo } = buildService();

    const result = await claim(service);

    // (a) the NEW attempt receives the verification evidence...
    expect(attemptRepo.save).toHaveBeenCalledTimes(1);
    const savedAttempt = attemptRepo.save.mock.calls[0][0];
    expect(savedAttempt.verificationTicketId).toBe('verification-invoice-1');
    // (d) ...and the claim is reported as claimed.
    expect(result).toEqual({
      claimed: true,
      ticketId: 'verification-invoice-1',
    });
  });

  it('never overwrites the existing tenant firstSuccessfulSaleAt marker', async () => {
    const { service, sessionRepo } = buildService();

    await claim(service);

    expect(sessionRepo.save).toHaveBeenCalledTimes(1);
    const savedSession = sessionRepo.save.mock.calls[0][0];
    // (c) first-ever only: the previous attempt's marker must survive intact.
    expect(savedSession.firstSuccessfulSaleAt).toEqual(
      new Date('2026-01-01T10:00:00.000Z'),
    );
    // Session bookkeeping still advances.
    expect(savedSession.optimisticVersion).toBe(2);
    expect(savedSession.lastActivityAt.getTime()).toBeGreaterThan(
      new Date('2026-01-01T09:00:00.000Z').getTime(),
    );
  });
});

describe('ActivationService — claimFirstSuccessfulSale stamps posBuild write-once (audit item #78)', () => {
  const tenantId = 'tenant-founder-01';
  const terminalId = 'pos-term-01';
  const devicePrincipal: DevicePrincipal = { tenantId, terminalId };

  const buildService = (attemptPosBuild: string | null = null) => {
    const attemptRepo: any = {
      findOne: jest.fn(async () => ({
        id: 'attempt-uuid-1',
        tenantId,
        candidateTerminalId: terminalId,
        verificationTicketId: null,
        posBuild: attemptPosBuild,
      })),
      save: jest.fn(async (entity: any) => entity),
    };
    const sessionRepo: any = {
      findOne: jest.fn(async () => ({
        id: 'session-uuid-1',
        tenantId,
        firstSuccessfulSaleAt: null,
        lastActivityAt: null,
        optimisticVersion: 1,
      })),
      save: jest.fn(async (entity: any) => entity),
    };
    const invoiceRepo: any = {
      findOne: jest.fn(async () => ({
        id: 'verification-invoice-1',
        tenant_id: tenantId,
        isCanceled: false,
        paymentStatus: 'paid',
      })),
    };
    const dataSource: any = {
      transaction: jest.fn(async (cb: (m: any) => Promise<unknown>) =>
        cb({
          query: jest.fn(async () => undefined),
          getRepository: (entityClass: any) => {
            if (entityClass === ActivationAttempt) return attemptRepo;
            if (entityClass === OnboardingSession) return sessionRepo;
            if (entityClass === Invoice) return invoiceRepo;
            return null;
          },
        }),
      ),
    };

    const service = new ActivationService(
      attemptRepo,
      { find: jest.fn() } as any,
      { findOne: jest.fn() } as any,
      sessionRepo,
      {} as any,
      {} as any,
      {} as any,
      dataSource,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
    );

    return { service, attemptRepo };
  };

  const claim = (service: ActivationService, posBuild?: string) =>
    service.claimFirstSuccessfulSale(
      'attempt-uuid-1',
      {
        declarativeTenantId: tenantId,
        declarativeTerminalId: terminalId,
        activationAttemptId: 'attempt-uuid-1',
        ticketId: 'verification-invoice-1',
        anchoredOccurredAt: '2026-09-24T12:00:00.000Z',
        deviceOccurredAt: '2026-09-24T12:00:01.000Z',
        posBuild,
      } as any,
      devicePrincipal,
    );

  it('stamps the claimed pos build (trimmed) on an attempt whose pos_build is still empty', async () => {
    const { service, attemptRepo } = buildService(null);

    await claim(service, '  2.14.3+918  ');

    const savedAttempt = attemptRepo.save.mock.calls[0][0];
    expect(savedAttempt.posBuild).toBe('2.14.3+918');
  });

  it('never overwrites a pos build already recorded on the attempt', async () => {
    const { service, attemptRepo } = buildService('1.2.0+3');

    await claim(service, '9.9.9+1');

    const savedAttempt = attemptRepo.save.mock.calls[0][0];
    // The artifact identity of the attempt is write-once: a later claim must
    // not silently rewrite which build produced the verification sale.
    expect(savedAttempt.posBuild).toBe('1.2.0+3');
  });

  it('leaves pos_build untouched when the claim carries no posBuild', async () => {
    const { service, attemptRepo } = buildService(null);

    await claim(service);

    const savedAttempt = attemptRepo.save.mock.calls[0][0];
    expect(savedAttempt.posBuild).toBeNull();
  });

  it('leaves a blank-string pos_build stampable but does not store whitespace', async () => {
    const { service, attemptRepo } = buildService('   ');

    await claim(service, '2.14.3+918');

    const savedAttempt = attemptRepo.save.mock.calls[0][0];
    expect(savedAttempt.posBuild).toBe('2.14.3+918');
  });
});

describe('ActivationService — Issue #566 lifecycle protection & recovery code', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';
  const terminalId = 'pos-term-active-01';
  const challengeId = '66666666-6666-4666-8666-666666666666';

  const setup = () => {
    const attemptRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((dto: Record<string, unknown>) => ({
        ...dto,
        id: 'attempt-566-1',
      })),
      save: jest.fn((entity: Record<string, unknown>) =>
        Promise.resolve({ ...entity, id: entity.id || 'attempt-566-1' }),
      ),
    };
    const checkRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((dto: Record<string, unknown>) => dto),
      save: jest.fn((entity: Record<string, unknown>) =>
        Promise.resolve(entity),
      ),
    };
    const followUpRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((dto: Record<string, unknown>) => dto),
      save: jest.fn((entity: Record<string, unknown>) =>
        Promise.resolve(entity),
      ),
    };
    const sessionRepo = {
      findOne: jest.fn(),
      save: jest.fn((entity: Record<string, unknown>) =>
        Promise.resolve(entity),
      ),
    };
    const invoiceRepo = {
      findOne: jest.fn(),
    };
    const credRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    const challengeRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };
    const recoveryRepo = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((dto: Record<string, unknown>) => ({
        id: 'rc-566-1',
        ...dto,
      })),
      save: jest.fn((entity: Record<string, unknown>) =>
        Promise.resolve(entity),
      ),
    };

    const manager = {
      query: jest.fn().mockResolvedValue([]),
      getRepository: (entityClass: unknown) => {
        if (entityClass === ActivationAttempt) return attemptRepo;
        if (entityClass === OnboardingSession) return sessionRepo;
        if (entityClass === ActivationCheckResult) return checkRepo;
        if (entityClass === ActivationFollowUp) return followUpRepo;
        if (entityClass === Invoice) return invoiceRepo;
        if (entityClass === DeviceSyncCredential) return credRepo;
        if (entityClass === TerminalReactivationChallenge) return challengeRepo;
        if (entityClass === TerminalRecoveryCode) return recoveryRepo;
        return null;
      },
    };

    const dataSource = {
      transaction: jest.fn(
        async <T>(cb: (em: unknown) => Promise<T>): Promise<T> => cb(manager),
      ),
    };

    const fiscalConfigVersionService = {
      getLatestRevision: jest.fn().mockResolvedValue({
        revision: 2,
        fingerprint: 'fiscal-fp-2',
      }),
    };
    const onboardingCatalogService = {
      getVerificationProductCandidate: jest.fn().mockResolvedValue({
        verificationProductId: 'prod-1',
        verificationProductRevision: 1,
        verificationProductFingerprint: 'prod-fp-1',
      }),
    };
    const readinessEvaluator = {
      evaluate: jest.fn().mockResolvedValue({ saleReady: true }),
    };
    const changeLogService = { log: jest.fn().mockResolvedValue(undefined) };

    const service = new ActivationService(
      attemptRepo as never,
      checkRepo as never,
      followUpRepo as never,
      sessionRepo as never,
      fiscalConfigVersionService as never,
      onboardingCatalogService as never,
      readinessEvaluator as never,
      dataSource as never,
      changeLogService as never,
    );

    return {
      service,
      attemptRepo,
      checkRepo,
      sessionRepo,
      credRepo,
      challengeRepo,
      recoveryRepo,
      DeviceSyncCredentialStatus,
      ReactivationChallengeStatus,
    };
  };

  it('rejects startActivation for an already-ACTIVE terminal without an approved reactivationChallengeId', async () => {
    const ctx = setup();
    ctx.sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      tenantId,
      lifecycleState: OnboardingLifecycleState.ACTIVATED,
    });
    ctx.attemptRepo.findOne.mockResolvedValue(null);
    ctx.credRepo.find.mockResolvedValue([
      {
        id: 'cred-1',
        tenantId,
        status: ctx.DeviceSyncCredentialStatus.ACTIVE,
        activationAttempt: { trustedTerminalId: terminalId },
      },
    ]);

    try {
      await ctx.service.startActivation(
        tenantId,
        { candidateTerminalId: terminalId },
        userId,
      );
      fail('Expected ConflictException');
    } catch (err) {
      expect(err).toBeInstanceOf(ConflictException);
      const body = (err as ConflictException).getResponse() as {
        code?: string;
      };
      expect(body.code).toBe('TERMINAL_ALREADY_ACTIVE_USE_REACTIVATION');
    }
  });

  it('allows startActivation with an APPROVED non-expired reactivationChallengeId and never rolls back ACTIVATED session', async () => {
    const ctx = setup();
    const session = {
      id: 'session-1',
      tenantId,
      lifecycleState: OnboardingLifecycleState.ACTIVATED,
      optimisticVersion: 3,
    };
    ctx.sessionRepo.findOne.mockResolvedValue(session);
    ctx.attemptRepo.findOne.mockResolvedValue(null);
    ctx.credRepo.find.mockResolvedValue([
      {
        id: 'cred-1',
        tenantId,
        status: ctx.DeviceSyncCredentialStatus.ACTIVE,
        activationAttempt: { trustedTerminalId: terminalId },
      },
    ]);
    ctx.challengeRepo.findOne.mockResolvedValue({
      id: challengeId,
      tenantId,
      terminalId,
      status: ctx.ReactivationChallengeStatus.APPROVED,
      expiresAt: new Date(Date.now() + 600_000),
    });

    const attempt = await ctx.service.startActivation(
      tenantId,
      {
        candidateTerminalId: terminalId,
        reactivationChallengeId: challengeId,
      },
      userId,
    );

    expect(attempt.candidateTerminalId).toBe(terminalId);
    // Session must remain ACTIVATED (never rolled back to ACTIVATION_IN_PROGRESS or SALE_READY)
    expect(session.lifecycleState).toBe(OnboardingLifecycleState.ACTIVATED);
  });

  it('issues a one-time 6-digit recoveryCode on finalizeActivation PASS and persists its bcrypt hash', async () => {
    const ctx = setup();
    ctx.attemptRepo.findOne.mockResolvedValue({
      id: 'attempt-566-1',
      tenantId,
      candidateTerminalId: terminalId,
      trustedTerminalId: terminalId,
      status: ActivationAttemptStatus.IN_PROGRESS,
      contractVersion: 2,
      warningsCount: 0,
    });
    ctx.sessionRepo.findOne.mockResolvedValue({
      id: 'session-1',
      tenantId,
      lifecycleState: OnboardingLifecycleState.ACTIVATION_IN_PROGRESS,
      optimisticVersion: 1,
    });
    ctx.checkRepo.find.mockResolvedValue([
      {
        checkCode: ActivationCheckCode.TERMINAL_LINKED,
        status: ActivationCheckStatus.PASS,
      },
      {
        checkCode: ActivationCheckCode.REQUIRED_CONFIG_LOCAL,
        status: ActivationCheckStatus.PASS,
      },
      {
        checkCode: ActivationCheckCode.AUTHORIZED_USER_LOCAL,
        status: ActivationCheckStatus.PASS,
      },
      {
        checkCode: ActivationCheckCode.PRINTER_AVAILABLE,
        status: ActivationCheckStatus.PASS,
      },
      {
        checkCode: ActivationCheckCode.NON_FISCAL_TEST_PRINT,
        status: ActivationCheckStatus.PASS,
      },
      {
        checkCode: ActivationCheckCode.SQLITE_DURABILITY,
        status: ActivationCheckStatus.PASS,
      },
      {
        checkCode: ActivationCheckCode.VERIFICATION_SEQUENCE_DRY_RUN,
        status: ActivationCheckStatus.PASS,
        detailsSanitizedJson: { proposedSequence: 1 },
      },
      {
        checkCode: ActivationCheckCode.OUTBOX_DURABLE,
        status: ActivationCheckStatus.PASS,
      },
      {
        checkCode: ActivationCheckCode.POST_RECONNECT_SYNC,
        status: ActivationCheckStatus.PASS,
      },
    ]);

    const finalized = await ctx.service.finalizeActivation(
      tenantId,
      'attempt-566-1',
      userId,
    );

    expect(finalized.status).toBe(ActivationAttemptStatus.PASS);
    expect(finalized.recoveryCode).toMatch(/^\d{6}$/);
    expect(ctx.recoveryRepo.save).toHaveBeenCalledTimes(1);
    const savedRecord = ctx.recoveryRepo.save.mock.calls[0][0] as {
      codeHash: string;
      terminalId: string;
    };
    expect(savedRecord.terminalId).toBe(terminalId);
    expect(savedRecord.codeHash).not.toBe(finalized.recoveryCode);
    expect(savedRecord.codeHash).toMatch(/^\$2[aby]\$10\$/);
  });
});
