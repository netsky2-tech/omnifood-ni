import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { FiscalConfigVersionService } from './fiscal-config-version.service';
import {
  TENANT_CONTEXT_SET_CONFIG_SQL,
  TenantContextRequiredError,
} from '../../../core/database/tenant-transaction';
import { FiscalConfigRevision } from '../entities/fiscal-config-revision.entity';
import { Tenant } from '../../tenant/entities/tenant.entity';
import { TenantBrandAsset } from '../../tenant/entities/tenant-brand-asset.entity';
import {
  SystemParametersConfig,
  SystemParametersConfigActiveView,
} from '../../inventory/entities/system-parameters-config.entity';
import { EffectiveFiscalPayload } from '../dto/fiscal-config-version.dto';
import {
  CheckoutFxMode,
  FiscalRegime,
  TenantOperationMode,
} from '../dto/fiscal-setup.dto';
import { computeJcsSha256 } from '../utils/canonical-jcs';
import { normalizeTenantSlug } from '../../tenant/tenant-slug';

describe('FiscalConfigVersionService (Unit & Triangulation)', () => {
  let service: FiscalConfigVersionService;
  let revisionRepo: jest.Mocked<Repository<FiscalConfigRevision>>;
  let tenantRepo: jest.Mocked<Repository<Tenant>>;
  let sysParamRepo: jest.Mocked<Repository<SystemParametersConfigActiveView>>;
  // P3 slice 1: the snapshot reads the logo REFERENCE from the brand-asset
  // table; the mock resolves it to "no logo" unless a test seeds a row.
  let brandAssetRepo: jest.Mocked<Repository<TenantBrandAsset>>;
  let dataSource: jest.Mocked<DataSource>;
  let mockManager: jest.Mocked<EntityManager>;

  const tenantId = 'tenant-test-uuid';

  const mockTenant: Tenant = {
    id: tenantId,
    name: 'Restaurante El Volcán',
    slug: normalizeTenantSlug('Restaurante El Volcán'),
    ruc: 'J0310000000001',
    phone: '+505 2255-0000',
    email: 'facturacion@elvolcan.ni',
    address: 'Km 12 Carretera Sur, Managua',
    is_active: true,
    created_at: new Date('2026-01-01'),
    updated_at: new Date('2026-01-01'),
  };

  const mockParams: SystemParametersConfig[] = [
    {
      id: '1',
      tenant_id: tenantId,
      tenant: mockTenant,
      paramKey: 'FISCAL_REGIME',
      paramValue: FiscalRegime.REGIMEN_GENERAL,
      version: 1,
      effectiveFrom: new Date(),
      effectiveTo: null,
      isActive: true,
      createdBy: 'user-1',
      createdAt: new Date(),
    },
    {
      id: '2',
      tenant_id: tenantId,
      tenant: mockTenant,
      paramKey: 'TAX_RATE_IVA',
      paramValue: 0.15,
      version: 1,
      effectiveFrom: new Date(),
      effectiveTo: null,
      isActive: true,
      createdBy: 'user-1',
      createdAt: new Date(),
    },
    {
      id: '3',
      tenant_id: tenantId,
      tenant: mockTenant,
      paramKey: 'PRICES_INCLUDE_TAX',
      paramValue: true,
      version: 1,
      effectiveFrom: new Date(),
      effectiveTo: null,
      isActive: true,
      createdBy: 'user-1',
      createdAt: new Date(),
    },
    {
      id: '4',
      tenant_id: tenantId,
      tenant: mockTenant,
      paramKey: 'COMMERCIAL_FX_SPREAD',
      paramValue: 36.5,
      version: 1,
      effectiveFrom: new Date(),
      effectiveTo: null,
      isActive: true,
      createdBy: 'user-1',
      createdAt: new Date(),
    },
  ];

  beforeEach(() => {
    revisionRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((plain: unknown) => plain as FiscalConfigRevision),
      save: jest.fn((entity: unknown) =>
        Promise.resolve(entity as FiscalConfigRevision),
      ),
    } as unknown as jest.Mocked<Repository<FiscalConfigRevision>>;

    tenantRepo = {
      findOne: jest.fn().mockResolvedValue(mockTenant),
    } as unknown as jest.Mocked<Repository<Tenant>>;

    sysParamRepo = {
      find: jest.fn().mockResolvedValue(mockParams),
    } as unknown as jest.Mocked<Repository<SystemParametersConfigActiveView>>;

    brandAssetRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    } as unknown as jest.Mocked<Repository<TenantBrandAsset>>;

    mockManager = {
      query: jest.fn().mockResolvedValue(undefined),
      getRepository: jest.fn((target: unknown) => {
        if (target === Tenant) return tenantRepo;
        // Issue #377: configuration reads resolve through the
        // active-configuration view instead of the append-only table.
        if (target === SystemParametersConfigActiveView) return sysParamRepo;
        if (target === TenantBrandAsset) return brandAssetRepo;
        if (target === FiscalConfigRevision) return revisionRepo;
        throw new Error(
          `Unexpected repository target: ${(target as { name?: string }).name ?? '<anonymous>'}`,
        );
      }),
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn((_cls: unknown, plain: unknown) => plain as object),
      save: jest.fn((_cls: unknown, entity: unknown) =>
        Promise.resolve(entity),
      ),
    } as unknown as jest.Mocked<EntityManager>;

    dataSource = {
      transaction: jest.fn((cb: (mgr: EntityManager) => Promise<unknown>) =>
        cb(mockManager),
      ),
    } as unknown as jest.Mocked<DataSource>;

    // The service no longer takes an injected active-configuration repository: the
    // read resolves through manager.getRepository(...) inside the tenant-bound
    // transaction (issue #377), so the injection was dead and its absence is what
    // keeps every test module that builds this service free of an extra provider.
    service = new FiscalConfigVersionService(
      revisionRepo,
      tenantRepo,
      dataSource,
    );
  });

  describe('Effective Payload & Fingerprint', () => {
    it('constructs effective payload and computes deterministic SHA-256 fingerprint', async () => {
      const payload = await service.getEffectiveFiscalPayload(tenantId);

      expect(payload).toEqual({
        tenantId,
        businessName: 'Restaurante El Volcán',
        ruc: 'J0310000000001',
        // Company identity parity P1: the contact identity rides the
        // fingerprinted payload; absence would read as null (S3).
        phone: '+505 2255-0000',
        address: 'Km 12 Carretera Sur, Managua',
        email: 'facturacion@elvolcan.ni',
        fiscalRegime: FiscalRegime.REGIMEN_GENERAL,
        taxRate: 0.15,
        pricesIncludeTax: true,
        commercialFxSpread: 36.5,
        // BXW-007 U1 rev 2: unconfigured params read as null — the
        // fingerprint of an unconfigured tenant must differ from one that
        // explicitly configured the POS defaults.
        operationMode: null,
        checkoutFxMode: null,
        // D-21 (#554): no DGI authorization configured yet — absence reads
        // as null, never as an empty string.
        dgiAuthorizationCode: null,
        dgiAuthorizationIssuedAt: null,
        dgiAuthorizationExpiresAt: null,
        dgiPrefix: null,
        dgiInitialSequence: null,
        // SOHO P3 (D-A): unconfigured discount caps read as null — they ride
        // the fingerprinted payload as null, same school as D-4.
        maxDiscountAmount: null,
        maxDiscountPercent: null,
        // P3 slice 1: no brand asset seeded in this mock — the logo
        // REFERENCE rides as null (never the bytes).
        logoSha256: null,
        // The tenant's supervision policy rides the same fingerprinted
        // payload: unconfigured reads as null (the terminal keeps the
        // default for its operation mode).
        supervisionPolicy: null,
        vatExonerationCampaigns: [],
      });

      const fingerprint = service.computeCanonicalFingerprint(payload);
      expect(fingerprint).toHaveLength(64);
      expect(fingerprint).toBe(computeJcsSha256(payload));
    });

    it('throws NotFoundException if tenant does not exist', async () => {
      tenantRepo.findOne.mockResolvedValueOnce(null);
      await expect(
        service.getEffectiveFiscalPayload('non-existent'),
      ).rejects.toThrow(NotFoundException);
    });

    it('preserves CONTROL_INTERNO regime and 0.0 taxRate in effective payload and snapshot (#1049, S1)', async () => {
      const controlInternoParams: SystemParametersConfig[] = [
        {
          id: '1',
          tenant_id: tenantId,
          tenant: mockTenant,
          paramKey: 'FISCAL_REGIME',
          paramValue: FiscalRegime.CONTROL_INTERNO,
          version: 1,
          effectiveFrom: new Date(),
          effectiveTo: null,
          isActive: true,
          createdBy: 'user-1',
          createdAt: new Date(),
        },
      ];
      sysParamRepo.find.mockResolvedValue(controlInternoParams);
      tenantRepo.findOne.mockResolvedValue({
        ...mockTenant,
        ruc: null,
      });
      revisionRepo.findOne.mockResolvedValue(null);

      const payload = await service.getEffectiveFiscalPayload(tenantId);
      expect(payload.fiscalRegime).toBe(FiscalRegime.CONTROL_INTERNO);
      expect(payload.taxRate).toBe(0);
      expect(payload.ruc).toBeNull();

      const snapshot = await service.getFiscalConfigSnapshot(tenantId);
      expect(snapshot.fiscalRegime).toBe(FiscalRegime.CONTROL_INTERNO);
      expect(snapshot.taxRate).toBe(0);
    });
  });

  // D-21 (#554): the DGI authorization fields ride the fingerprinted
  // effective payload so every material authorization change is versioned
  // and synced to the POS through the existing snapshot channel.
  describe('DGI authorization exposure (D-21, #554)', () => {
    const dgiRow = (
      paramKey: string,
      paramValue: string | null,
    ): SystemParametersConfig => ({
      id: `dgi-${paramKey}`,
      tenant_id: tenantId,
      tenant: mockTenant,
      paramKey,
      paramValue,
      version: 1,
      effectiveFrom: new Date(),
      effectiveTo: null,
      isActive: true,
      createdBy: 'user-1',
      createdAt: new Date(),
    });

    const paramsWithDgi: SystemParametersConfig[] = [
      ...mockParams,
      dgiRow('DGI_AUTHORIZATION_CODE', 'DGI-SFC-2024-00123'),
      dgiRow('DGI_AUTHORIZATION_ISSUED_AT', '2025-01-15'),
      dgiRow('DGI_AUTHORIZATION_EXPIRES_AT', '2026-01-15'),
    ];

    it('exposes the DGI authorization fields in the effective payload when configured', async () => {
      sysParamRepo.find.mockResolvedValueOnce(paramsWithDgi);

      const payload = await service.getEffectiveFiscalPayload(tenantId);

      expect(payload.dgiAuthorizationCode).toBe('DGI-SFC-2024-00123');
      expect(payload.dgiAuthorizationIssuedAt).toBe('2025-01-15');
      expect(payload.dgiAuthorizationExpiresAt).toBe('2026-01-15');
    });

    it('reads a stored empty-string code as null (absence looks like absence, D-16 spirit)', async () => {
      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        dgiRow('DGI_AUTHORIZATION_CODE', ''),
      ]);

      const payload = await service.getEffectiveFiscalPayload(tenantId);

      expect(payload.dgiAuthorizationCode).toBeNull();
    });

    it('exposes the DGI authorization fields in the config snapshot for cloud sync', async () => {
      sysParamRepo.find.mockResolvedValue(paramsWithDgi);
      revisionRepo.findOne.mockResolvedValue(null);

      const snapshot = await service.getFiscalConfigSnapshot(tenantId);

      expect(snapshot.dgiAuthorizationCode).toBe('DGI-SFC-2024-00123');
      expect(snapshot.dgiAuthorizationIssuedAt).toBe('2025-01-15');
      expect(snapshot.dgiAuthorizationExpiresAt).toBe('2026-01-15');
    });

    it('exposes the company identity (phone, address, email) in the config snapshot for cloud sync (P1, S2 — the existing versioned channel)', async () => {
      revisionRepo.findOne.mockResolvedValue(null);

      const snapshot = await service.getFiscalConfigSnapshot(tenantId);

      expect(snapshot.phone).toBe('+505 2255-0000');
      expect(snapshot.address).toBe('Km 12 Carretera Sur, Managua');
      expect(snapshot.email).toBe('facturacion@elvolcan.ni');
    });

    it('reads unconfigured identity fields as null in the payload (S3 — absence is declared, never "")', async () => {
      tenantRepo.findOne.mockResolvedValueOnce({
        ...mockTenant,
        phone: null,
        address: null,
        email: null,
      });

      const payload = await service.getEffectiveFiscalPayload(tenantId);

      expect(payload.phone).toBeNull();
      expect(payload.address).toBeNull();
      expect(payload.email).toBeNull();
    });

    it('covers the DGI authorization fields in the fingerprint: configuring a code changes it', async () => {
      const payloadWithoutDgi =
        await service.getEffectiveFiscalPayload(tenantId);
      const fingerprintWithoutDgi =
        service.computeCanonicalFingerprint(payloadWithoutDgi);

      sysParamRepo.find.mockResolvedValueOnce(paramsWithDgi);
      const payloadWithDgi = await service.getEffectiveFiscalPayload(tenantId);
      const fingerprintWithDgi =
        service.computeCanonicalFingerprint(payloadWithDgi);

      expect(fingerprintWithDgi).not.toBe(fingerprintWithoutDgi);
    });

    it('records a strictly higher revision when the DGI authorization code changes', async () => {
      const baselinePayload = await service.getEffectiveFiscalPayload(tenantId);
      const baselineFingerprint =
        service.computeCanonicalFingerprint(baselinePayload);

      const existingRevision: FiscalConfigRevision = {
        id: 'rev-1-id',
        tenant_id: tenantId,
        revision: 1,
        fingerprint: baselineFingerprint,
        payload: baselinePayload as unknown as Record<string, unknown>,
        created_at: new Date('2026-01-01'),
      };
      revisionRepo.findOne.mockResolvedValueOnce(existingRevision);
      sysParamRepo.find.mockResolvedValueOnce(paramsWithDgi);

      const result = await service.recordRevisionChange(tenantId);

      expect(result.revision).toBe(2);
      expect(result.fingerprint).not.toBe(baselineFingerprint);
      expect(revisionRepo.save).toHaveBeenCalled();
    });
  });

  // BXW-007 U1: the Business Profile operation mode and checkout FX mode ride
  // the fingerprinted effective payload so every material change is versioned
  // and synced to the POS through the existing snapshot channel.
  describe('operation mode & checkout FX mode exposure (BXW-007 U1)', () => {
    const modeRow = (
      paramKey: string,
      paramValue: SystemParametersConfig['paramValue'],
    ): SystemParametersConfig => ({
      id: `mode-${paramKey}`,
      tenant_id: tenantId,
      tenant: mockTenant,
      paramKey,
      paramValue,
      version: 1,
      effectiveFrom: new Date(),
      effectiveTo: null,
      isActive: true,
      createdBy: 'user-1',
      createdAt: new Date(),
    });

    it('exposes the stored operationMode/checkoutFxMode in the effective payload', async () => {
      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        modeRow('OPERATION_MODE', TenantOperationMode.RESTAURANT),
        modeRow('CHECKOUT_FX_MODE', CheckoutFxMode.BCN_OFFICIAL),
      ]);

      const payload = await service.getEffectiveFiscalPayload(tenantId);

      expect(payload.operationMode).toBe(TenantOperationMode.RESTAURANT);
      expect(payload.checkoutFxMode).toBe(CheckoutFxMode.BCN_OFFICIAL);
    });

    it('reads unconfigured or corrupt values as null (absence must look like absence, never rebased to a default)', async () => {
      const unconfigured = await service.getEffectiveFiscalPayload(tenantId);
      expect(unconfigured.operationMode).toBeNull();
      expect(unconfigured.checkoutFxMode).toBeNull();

      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        modeRow('OPERATION_MODE', 'BOGUS_MODE'),
        modeRow('CHECKOUT_FX_MODE', 123),
      ]);
      const corrupted = await service.getEffectiveFiscalPayload(tenantId);
      expect(corrupted.operationMode).toBeNull();
      expect(corrupted.checkoutFxMode).toBeNull();
    });

    it('exposes both fields in the config snapshot for cloud sync', async () => {
      sysParamRepo.find.mockResolvedValue([
        ...mockParams,
        modeRow('OPERATION_MODE', TenantOperationMode.RESTAURANT),
        modeRow('CHECKOUT_FX_MODE', CheckoutFxMode.BCN_OFFICIAL),
      ]);
      revisionRepo.findOne.mockResolvedValue(null);

      const snapshot = await service.getFiscalConfigSnapshot(tenantId);

      expect(snapshot.operationMode).toBe(TenantOperationMode.RESTAURANT);
      expect(snapshot.checkoutFxMode).toBe(CheckoutFxMode.BCN_OFFICIAL);
    });

    it('fingerprints null differently from an explicitly configured POS default', async () => {
      const baseline = await service.getEffectiveFiscalPayload(tenantId);
      const nullFingerprint = service.computeCanonicalFingerprint(baseline);
      expect(baseline.operationMode).toBeNull();
      expect(baseline.checkoutFxMode).toBeNull();

      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        modeRow('OPERATION_MODE', TenantOperationMode.FOODPARK_QSR),
        modeRow('CHECKOUT_FX_MODE', CheckoutFxMode.COMMERCIAL),
      ]);
      const explicitDefaults =
        await service.getEffectiveFiscalPayload(tenantId);
      const explicitFingerprint =
        service.computeCanonicalFingerprint(explicitDefaults);
      expect(explicitDefaults.operationMode).toBe(
        TenantOperationMode.FOODPARK_QSR,
      );
      expect(explicitDefaults.checkoutFxMode).toBe(CheckoutFxMode.COMMERCIAL);

      // The core rev-2 decision: never-configured vs configured-with-default
      // are DIFFERENT configurations and must not collide in the fingerprint.
      expect(explicitFingerprint).not.toBe(nullFingerprint);
    });

    it('covers both fields in the fingerprint: changing the operation mode changes it', async () => {
      const baseline = await service.getEffectiveFiscalPayload(tenantId);
      const baselineFingerprint = service.computeCanonicalFingerprint(baseline);

      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        modeRow('OPERATION_MODE', TenantOperationMode.RESTAURANT),
      ]);
      const changed = await service.getEffectiveFiscalPayload(tenantId);
      const changedFingerprint = service.computeCanonicalFingerprint(changed);

      expect(changedFingerprint).not.toBe(baselineFingerprint);
    });

    it('records a strictly higher revision when the checkout FX mode changes materially', async () => {
      const baselinePayload = await service.getEffectiveFiscalPayload(tenantId);
      const baselineFingerprint =
        service.computeCanonicalFingerprint(baselinePayload);

      const existingRevision: FiscalConfigRevision = {
        id: 'rev-1-id',
        tenant_id: tenantId,
        revision: 1,
        fingerprint: baselineFingerprint,
        payload: baselinePayload as unknown as Record<string, unknown>,
        created_at: new Date('2026-01-01'),
      };
      revisionRepo.findOne.mockResolvedValueOnce(existingRevision);
      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        modeRow('CHECKOUT_FX_MODE', CheckoutFxMode.BCN_OFFICIAL),
      ]);

      const result = await service.recordRevisionChange(tenantId);

      expect(result.revision).toBe(2);
      expect(result.fingerprint).not.toBe(baselineFingerprint);
      expect(revisionRepo.save).toHaveBeenCalled();
    });
  });

  // SOHO P3 (D-A): the manual-discount caps ride the fingerprinted effective
  // payload so every material cap change is versioned and synced to the POS
  // through the existing snapshot channel.
  describe('manual discount caps exposure (SOHO P3, D-A)', () => {
    const capRow = (
      paramKey: string,
      paramValue: SystemParametersConfig['paramValue'],
    ): SystemParametersConfig => ({
      id: `cap-${paramKey}`,
      tenant_id: tenantId,
      tenant: mockTenant,
      paramKey,
      paramValue,
      version: 1,
      effectiveFrom: new Date(),
      effectiveTo: null,
      isActive: true,
      createdBy: 'user-1',
      createdAt: new Date(),
    });

    it('reads unconfigured caps as null in the effective payload (absence must look like absence)', async () => {
      const payload = await service.getEffectiveFiscalPayload(tenantId);
      expect(payload.maxDiscountAmount).toBeNull();
      expect(payload.maxDiscountPercent).toBeNull();
    });

    it('exposes the stored caps in the effective payload when configured', async () => {
      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        capRow('MAX_DISCOUNT_AMOUNT', 500),
        capRow('MAX_DISCOUNT_PERCENT', 15),
      ]);

      const payload = await service.getEffectiveFiscalPayload(tenantId);
      expect(payload.maxDiscountAmount).toBe(500);
      expect(payload.maxDiscountPercent).toBe(15);
    });

    it('reads corrupt stored caps as null (never fabricated)', async () => {
      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        capRow('MAX_DISCOUNT_AMOUNT', 'corrupt'),
        capRow('MAX_DISCOUNT_PERCENT', true),
      ]);

      const payload = await service.getEffectiveFiscalPayload(tenantId);
      expect(payload.maxDiscountAmount).toBeNull();
      expect(payload.maxDiscountPercent).toBeNull();
    });

    it('exposes the caps in the config snapshot for cloud sync', async () => {
      sysParamRepo.find.mockResolvedValue([
        ...mockParams,
        capRow('MAX_DISCOUNT_AMOUNT', 500),
        capRow('MAX_DISCOUNT_PERCENT', 15),
      ]);
      revisionRepo.findOne.mockResolvedValue(null);

      const snapshot = await service.getFiscalConfigSnapshot(tenantId);
      expect(snapshot.maxDiscountAmount).toBe(500);
      expect(snapshot.maxDiscountPercent).toBe(15);
    });

    it('covers the caps in the fingerprint: configuring a cap changes it', async () => {
      const baseline = await service.getEffectiveFiscalPayload(tenantId);
      const baselineFingerprint = service.computeCanonicalFingerprint(baseline);

      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        capRow('MAX_DISCOUNT_AMOUNT', 500),
      ]);
      const capped = await service.getEffectiveFiscalPayload(tenantId);
      const cappedFingerprint = service.computeCanonicalFingerprint(capped);

      expect(cappedFingerprint).not.toBe(baselineFingerprint);
    });

    // FINGERPRINT BLAST RADIUS (required finding): adding the two cap keys to
    // the payload shape re-fingerprints EVERY tenant — including tenants with
    // no discount configured — because the keys ride the payload as null
    // (D-4: the fingerprint covers null). This test pins the wave: an
    // unconfigured tenant's fingerprint changes exactly because of the shape
    // change, producing one revision bump at the next material save.
    it('re-fingerprints an UNCONFIGURED tenant when the payload shape gains the cap keys (documented wave, D-4)', async () => {
      // Unconfigured tenant under the NEW payload shape: both caps null.
      const newShape = await service.getEffectiveFiscalPayload(tenantId);
      expect(newShape.maxDiscountAmount).toBeNull();
      expect(newShape.maxDiscountPercent).toBeNull();

      // Simulate the PRE-CHANGE payload shape by removing the cap keys.
      const {
        maxDiscountAmount: _amount,
        maxDiscountPercent: _percent,
        ...oldShape
      } = newShape as unknown as Record<string, unknown>;
      expect(Object.keys(oldShape)).not.toContain('maxDiscountAmount');

      const newShapeFingerprint = service.computeCanonicalFingerprint(newShape);
      const oldShapeFingerprint = service.computeCanonicalFingerprint(
        oldShape as unknown as EffectiveFiscalPayload,
      );

      // The shape change alone (no configuration change) alters the
      // fingerprint — the documented re-fingerprint wave.
      expect(newShapeFingerprint).not.toBe(oldShapeFingerprint);
    });

    it('records a strictly higher revision when a cap changes materially', async () => {
      const baselinePayload = await service.getEffectiveFiscalPayload(tenantId);
      const baselineFingerprint =
        service.computeCanonicalFingerprint(baselinePayload);

      const existingRevision: FiscalConfigRevision = {
        id: 'rev-1-id',
        tenant_id: tenantId,
        revision: 1,
        fingerprint: baselineFingerprint,
        payload: baselinePayload as unknown as Record<string, unknown>,
        created_at: new Date('2026-01-01'),
      };
      revisionRepo.findOne.mockResolvedValueOnce(existingRevision);
      sysParamRepo.find.mockResolvedValueOnce([
        ...mockParams,
        capRow('MAX_DISCOUNT_PERCENT', 15),
      ]);

      const result = await service.recordRevisionChange(tenantId);

      expect(result.revision).toBe(2);
      expect(result.fingerprint).not.toBe(baselineFingerprint);
      expect(revisionRepo.save).toHaveBeenCalled();
    });
  });

  describe('Revision Tracking & Monotonic Increment', () => {
    it('creates baseline revision 1 when no revision exists yet', async () => {
      revisionRepo.findOne.mockResolvedValueOnce(null);

      const snapshot = await service.getFiscalConfigSnapshot(tenantId);

      expect(snapshot.configVersion.revision).toBe(1);
      expect(snapshot.configVersion.fingerprint).toHaveLength(64);
      expect(snapshot.tenantId).toBe(tenantId);
      expect(snapshot.businessName).toBe('Restaurante El Volcán');
      expect(revisionRepo.save).toHaveBeenCalled();
    });

    it('returns existing revision without increment when effective config has not materially changed', async () => {
      const payload = await service.getEffectiveFiscalPayload(tenantId);
      const fingerprint = service.computeCanonicalFingerprint(payload);

      const existingRevision: FiscalConfigRevision = {
        id: 'rev-1-id',
        tenant_id: tenantId,
        revision: 1,
        fingerprint,
        payload: payload as unknown as Record<string, unknown>,
        created_at: new Date('2026-01-01'),
      };

      revisionRepo.findOne.mockResolvedValueOnce(existingRevision);

      const res = await service.recordRevisionChange(tenantId);
      expect(res.revision).toBe(1);
      expect(res.fingerprint).toBe(fingerprint);
      expect(revisionRepo.save).not.toHaveBeenCalled();
    });

    it('strictly increments revision (prev.revision + 1) when effective config changes materially', async () => {
      const oldPayload: EffectiveFiscalPayload = {
        tenantId,
        businessName: 'Old Business Name',
        ruc: 'J0310000000001',
        phone: null,
        address: null,
        email: null,
        logoSha256: null,
        fiscalRegime: FiscalRegime.CUOTA_FIJA,
        taxRate: 0.0,
        pricesIncludeTax: true,
        commercialFxSpread: 36.5,
        operationMode: null,
        checkoutFxMode: null,
        dgiAuthorizationCode: null,
        dgiAuthorizationIssuedAt: null,
        dgiAuthorizationExpiresAt: null,
        dgiPrefix: null,
        dgiInitialSequence: null,
        maxDiscountAmount: null,
        maxDiscountPercent: null,
        supervisionPolicy: null,
        vatExonerationCampaigns: [],
      };
      const oldFingerprint = service.computeCanonicalFingerprint(oldPayload);

      const existingRevision: FiscalConfigRevision = {
        id: 'rev-1-id',
        tenant_id: tenantId,
        revision: 1,
        fingerprint: oldFingerprint,
        payload: oldPayload as unknown as Record<string, unknown>,
        created_at: new Date('2026-01-01'),
      };

      revisionRepo.findOne.mockResolvedValueOnce(existingRevision);

      // Now the current effective payload (mockTenant + mockParams) has REGIMEN_GENERAL and 0.15
      const newRes = await service.recordRevisionChange(tenantId);

      expect(newRes.revision).toBe(2);
      expect(newRes.fingerprint).not.toBe(oldFingerprint);
      expect(revisionRepo.save).toHaveBeenCalled();
    });
  });

  describe('Integrity Invariant (INTEGRITY_CONFLICT)', () => {
    it('throws INTEGRITY_CONFLICT when same revision has a different fingerprint', async () => {
      const existingRevision: FiscalConfigRevision = {
        id: 'rev-1-id',
        tenant_id: tenantId,
        revision: 3,
        fingerprint:
          'correct-sha256-hash-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        payload: {},
        created_at: new Date(),
      };

      revisionRepo.findOne.mockResolvedValueOnce(existingRevision);

      await expect(
        service.validateIntegrity(
          tenantId,
          3,
          'tampered-sha256-hash-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        ),
      ).rejects.toThrow(ConflictException);

      revisionRepo.findOne.mockResolvedValueOnce(existingRevision);
      try {
        await service.validateIntegrity(
          tenantId,
          3,
          'tampered-sha256-hash-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        );
      } catch (err: any) {
        expect(err.message).toContain('INTEGRITY_CONFLICT');
      }
    });

    it('passes integrity validation when revision and fingerprint match exactly', async () => {
      const fingerprint =
        'valid-sha256-hash-cccccccccccccccccccccccccccccccccccccccccccc';
      const existingRevision: FiscalConfigRevision = {
        id: 'rev-1-id',
        tenant_id: tenantId,
        revision: 3,
        fingerprint,
        payload: {},
        created_at: new Date(),
      };

      revisionRepo.findOne.mockResolvedValueOnce(existingRevision);

      await expect(
        service.validateIntegrity(tenantId, 3, fingerprint),
      ).resolves.toBeUndefined();
    });
  });

  describe('Tenant context binding (RLS pre-hardening)', () => {
    it('binds tenant context with a parameterized set_config before reading fiscal_config_revisions when no manager is supplied', async () => {
      revisionRepo.findOne.mockResolvedValueOnce(null);

      await service.recordRevisionChange(tenantId);

      expect(dataSource.transaction).toHaveBeenCalled();
      expect(mockManager.query).toHaveBeenCalledWith(
        TENANT_CONTEXT_SET_CONFIG_SQL,
        [tenantId],
      );
      expect(mockManager.query.mock.invocationCallOrder[0]).toBeLessThan(
        revisionRepo.findOne.mock.invocationCallOrder[0],
      );
    });

    it('does not open a nested transaction when a caller-supplied manager is used; binds on that manager instead', async () => {
      revisionRepo.findOne.mockResolvedValueOnce(null);

      await service.validateIntegrity(tenantId, 1, 'fp-1', mockManager);

      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(mockManager.query).toHaveBeenCalledWith(
        TENANT_CONTEXT_SET_CONFIG_SQL,
        [tenantId],
      );
      expect(mockManager.query.mock.invocationCallOrder[0]).toBeLessThan(
        revisionRepo.findOne.mock.invocationCallOrder[0],
      );
    });

    it('preserves BadRequestException for a blank tenant on getFiscalConfigSnapshot without any SQL', async () => {
      await expect(service.getFiscalConfigSnapshot('   ')).rejects.toThrow(
        BadRequestException,
      );
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(mockManager.query).not.toHaveBeenCalled();
    });

    it('fails with TenantContextRequiredError before any SQL for a blank tenant id', async () => {
      await expect(service.getLatestRevision('   ')).rejects.toThrow(
        TenantContextRequiredError,
      );
      await expect(service.recordRevisionChange('  ')).rejects.toThrow(
        TenantContextRequiredError,
      );
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(mockManager.query).not.toHaveBeenCalled();
    });

    it('includes dgiPrefix and dgiInitialSequence in EffectiveFiscalPayload, FiscalConfigSnapshot, and JCS fingerprint (#1058)', async () => {
      const basePayload: EffectiveFiscalPayload = {
        tenantId,
        businessName: 'Café Managua',
        ruc: 'J0310000000001',
        phone: null,
        address: null,
        email: null,
        logoSha256: null,
        fiscalRegime: FiscalRegime.CUOTA_FIJA,
        taxRate: 0.0,
        pricesIncludeTax: true,
        commercialFxSpread: 36.5,
        operationMode: null,
        checkoutFxMode: null,
        dgiAuthorizationCode: null,
        dgiAuthorizationIssuedAt: null,
        dgiAuthorizationExpiresAt: null,
        dgiPrefix: null,
        dgiInitialSequence: null,
        maxDiscountAmount: null,
        maxDiscountPercent: null,
        supervisionPolicy: null,
        vatExonerationCampaigns: [],
      };
      const withSeries: EffectiveFiscalPayload = {
        ...basePayload,
        dgiPrefix: 'A-',
        dgiInitialSequence: 25,
      };

      expect(service.computeCanonicalFingerprint(withSeries)).not.toBe(
        service.computeCanonicalFingerprint(basePayload),
      );
    });
  });
});
