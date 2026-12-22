import {
  ExecutionContext,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { CostCalculatorService } from '../../src/modules/inventory/cost-calculator.service';
import { CountSessionService } from '../../src/modules/inventory/count-session.service';
import { InventoryMovementController } from '../../src/modules/inventory/inventory-movement.controller';
import { FxRateResolverService } from '../../src/modules/inventory/fx-rate-resolver.service';
import {
  FX_RATE_RESOLVER,
  type PurchasePreview,
  InventoryPurchaseService,
} from '../../src/modules/inventory/inventory-purchase.service';
import { PurchaseDocument } from '../../src/modules/inventory/entities/purchase-document.entity';
import {
  InventoryMovement,
  MovementType,
} from '../../src/modules/inventory/entities/inventory-movement.entity';
import { Supplier } from '../../src/modules/inventory/entities/supplier.entity';
import { Insumo } from '../../src/modules/inventory/entities/insumo.entity';
import { ProductionService } from '../../src/modules/inventory/production.service';
import { InventoryAdjustmentService } from '../../src/modules/inventory/services/inventory-adjustment.service';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { ShrinkageService } from '../../src/modules/inventory/shrinkage.service';
import { InventoryReportsService } from '../../src/modules/inventory/services/inventory-reports.service';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../../src/modules/identity/guards/authoritative-current-user.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { CurrentUserAuthorizationService } from '../../src/modules/identity/services/current-user-authorization.service';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import {
  createIdentityJwtConfigProvider,
  createIdentityJwtTestConfigProvider,
  signIdentityJwtAccessToken,
} from '../support/identity-jwt-test.fixture';
import {
  closeEntitlementsFixture,
  ENTITLEMENTS_TEST_DATA_SOURCE,
  entitlementsServiceProvider,
  openEntitlementsFixture,
  seedActiveSubscription,
  type EntitlementsFixture,
} from '../support/entitlements-fixture';

interface PurchasePreviewResponseBody extends PurchasePreview {
  statusCode?: number;
}

interface ConflictResponseBody {
  message: string;
  statusCode: number;
}

interface NotFoundResponseBody {
  error: string;
  message: string;
  statusCode: number;
}

interface RecordPurchaseResponseBody {
  purchaseDocument: PurchaseDocumentResponseBody;
  insumo: InsumoResponseBody;
  preview: PurchasePreview;
}

interface PurchaseDocumentResponseBody {
  id: string;
  tenant_id: string;
  insumo_id: string;
  supplier_id: string;
  invoice_number: string;
  fiscal_authorization_code: string | null;
  invoice_date: string;
  entry_date: string;
  entry_timestamp: string;
  quantity: number;
  unit_cost: number;
  currency: 'NIO' | 'USD';
  bcn_rate: number;
  unit_cost_nio: number;
  projected_cpp_nio: number;
  lot_code: string | null;
  received_date: string | null;
  expiration_date: string | null;
}

interface InsumoResponseBody {
  id: string;
  tenant_id: string;
  stock: number;
  averageCost: number;
  existenciaActual: number;
  is_perishable: boolean;
}

interface UnauthorizedResponseBody {
  message: string;
}

interface BadRequestResponseBody {
  message: string[];
  error: string;
  statusCode: number;
}

interface BcnFxRateResponseBody {
  invoiceDate: string;
  effectiveDate: string;
  rateNio: number;
  message?: string;
  statusCode?: number;
}

// The device posting route (PurchaseDocumentDto) validates @IsUUID() on id,
// insumoId and supplierId (commit 9b70b806): those ids travel into `uuid`
// columns (inventory_purchase_documents.insumo_id/supplier_id are uuid; see
// migration 1776000000000), so the terminal sends real UUIDs, not literals.
const VALID_PURCHASE_DOCUMENT_UUID = 'd2c7f90e-3a4b-4c1a-8a1b-5f2e6d7c8a90';
const VALID_INSUMO_UUID = '3f8b4a2c-9d1e-4f6a-b7c3-2e5d4a6b8c90';
const VALID_SUPPLIER_UUID = '7a1d4f6b-2c3e-4b8a-9f0d-5e6c7a8b9d01';
const OFFICIAL_MODE_PURCHASE_DOCUMENT_UUID =
  'c4e2a1d3-5b6c-4f7e-a9b0-1d2e3f4a5b6c';

const validPurchasePayload = {
  id: VALID_PURCHASE_DOCUMENT_UUID,
  insumoId: VALID_INSUMO_UUID,
  supplierId: VALID_SUPPLIER_UUID,
  invoiceNumber: 'INV-1001',
  fiscalAuthorizationCode: 'CAE-ABC-123',
  quantity: 2,
  unitCost: 10,
  currency: 'USD' as const,
  invoiceDate: '2026-01-03',
  entryTimestamp: '2026-01-03T08:15:00.000Z',
  bcnRate: 36.5,
};

const officialModePurchasePayload = {
  ...validPurchasePayload,
  id: OFFICIAL_MODE_PURCHASE_DOCUMENT_UUID,
  invoiceNumber: 'INV-2001',
  invoiceDate: '2026-01-06',
  entryTimestamp: '2026-01-06T08:15:00.000Z',
  fxRateMode: 'official' as const,
};

// Preview payload (POST /inventory/purchase): the PreviewPurchaseDto wall
// forbids `id` (generated server-side at commit) and `fiscalAuthorizationCode`
// (consumed only by the commit path), so the human preview requests below
// carry exactly the fields the projection reads.
const validPurchasePreviewPayload = {
  insumoId: 'ins-1',
  supplierId: 'sup-1',
  invoiceNumber: 'INV-1001',
  quantity: 2,
  unitCost: 10,
  currency: 'USD' as const,
  invoiceDate: '2026-01-03',
  entryTimestamp: '2026-01-03T08:15:00.000Z',
  bcnRate: 36.5,
};

const officialModePurchasePreviewPayload = {
  ...validPurchasePreviewPayload,
  invoiceNumber: 'INV-2001',
  invoiceDate: '2026-01-06',
  entryTimestamp: '2026-01-06T08:15:00.000Z',
  fxRateMode: 'official' as const,
};

const INVENTORY_API_PREFIX = '/api/inventory';

// Device transport fixture (ST-03, issue #478): POST /inventory/purchases is
// now guarded by SyncTransportGuard. This fixture keeps the suite's route
// behavior coverage while mirroring the real guard's contract: fail-closed on
// a missing or non-device bearer, and when it accepts, it attaches the device
// principal exactly like the real guard does. Cryptographic token validation
// is proven in src/modules/inventory/inventory-movement.controller.spec.ts.
const DEVICE_SYNC_BEARER_TOKEN = 'device-sync-route-test-token';
const DEVICE_PRINCIPAL_FIXTURE = {
  principalType: 'DEVICE_SYNC',
  credentialId: 'device-credential-1',
  tenantId: 'tenant-A',
  deviceId: 'terminal-A',
  scopes: ['sync:push'],
  credentialVersion: 1,
};

interface RequestWithDevicePrincipalFixture {
  headers?: Record<string, unknown>;
  devicePrincipal?: Record<string, unknown>;
}

const deviceTransportGuardOverride = {
  canActivate: (context: ExecutionContext): boolean => {
    const request = context
      .switchToHttp()
      .getRequest<RequestWithDevicePrincipalFixture>();
    const header = request.headers?.authorization;
    if (header !== `Bearer ${DEVICE_SYNC_BEARER_TOKEN}`) {
      throw new UnauthorizedException(
        'Missing or invalid device authorization header',
      );
    }
    request.devicePrincipal = { ...DEVICE_PRINCIPAL_FIXTURE };
    return true;
  },
};

const deviceAuth = (): string => `Bearer ${DEVICE_SYNC_BEARER_TOKEN}`;

const buildInsumoRecord = (
  overrides: Partial<InsumoResponseBody> = {},
): InsumoResponseBody => ({
  id: validPurchasePayload.insumoId,
  tenant_id: 'tenant-A',
  stock: 10,
  averageCost: 50,
  existenciaActual: 10,
  is_perishable: false,
  ...overrides,
});

describe('Inventory purchase routes (integration)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const getBcnRateByInvoiceDate = jest.fn();
  const resolveBcnRateByDate = jest.fn();
  const repositoryFindOne = jest.fn();
  const transaction = jest.fn();
  const queryBuilder = {
    setLock: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn(),
  };
  const manager = {
    createQueryBuilder: jest.fn(),
    findOne: jest.fn(),
    find: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    query: jest.fn(),
    save: jest.fn(),
    create: jest.fn(),
  };
  const dataSource = {
    transaction,
    getRepository: jest.fn(() => ({
      findOne: repositoryFindOne,
    })),
  };

  let currentInsumo = buildInsumoRecord();
  let existingPurchaseDocument: { id: string } | null = null;
  let entitlementsFixture: EntitlementsFixture;

  beforeAll(async () => {
    // ENT-03 (issue #984): the premium inventory routes carry
    // @RequireCapability('inventory.retail') resolved by the REAL
    // CapabilitiesGuard, so every tenant that reaches a route must really
    // resolve as entitled (PRO grants inventory.retail) against the
    // fixture's real contract tables.
    entitlementsFixture = await openEntitlementsFixture();
    await seedActiveSubscription(
      entitlementsFixture.dataSource,
      'tenant-A',
      'PRO',
    );
    await seedActiveSubscription(
      entitlementsFixture.dataSource,
      'tenant-XYZ',
      'PRO',
    );

    const fxRateResolverService = {
      getBcnRateByInvoiceDate,
      resolveBcnRateByDate,
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [InventoryMovementController],
      providers: [
        {
          provide: FxRateResolverService,
          useValue: fxRateResolverService,
        },
        InventoryPurchaseService,
        CostCalculatorService,
        {
          provide: DataSource,
          useValue: dataSource,
        },
        {
          provide: FX_RATE_RESOLVER,
          useExisting: FxRateResolverService,
        },
        {
          provide: ShrinkageService,
          useValue: {
            recordShrinkage: jest.fn(),
          },
        },
        {
          provide: RecipeService,
          useValue: {
            ingestPosVersion: jest.fn(),
          },
        },
        {
          provide: CountSessionService,
          useValue: {
            replayCountSession: jest.fn(),
          },
        },
        {
          provide: ProductionService,
          useValue: {
            replayProductionClose: jest.fn(),
          },
        },
        {
          provide: InventoryAdjustmentService,
          useValue: {
            recordManualAdjustment: jest.fn(),
          },
        },
        {
          provide: InventoryReportsService,
          useValue: {
            getAlertsSummaryReport: jest.fn(),
          },
        },
        TenantInterceptor,
        AuthGuard,
        AuthoritativeCurrentUserGuard,
        RolesGuard,
        {
          provide: CurrentUserAuthorizationService,
          useValue: { authorize: jest.fn((token: unknown) => token) },
        },
        Reflector,
        JwtService,
        createIdentityJwtTestConfigProvider(),
        createIdentityJwtConfigProvider(),
        {
          provide: ENTITLEMENTS_TEST_DATA_SOURCE,
          useValue: entitlementsFixture.dataSource,
        },
        entitlementsServiceProvider(),
      ],
    })
      // Device transport routes (movements/sync, shrinkage, purchases) declare
      // SyncTransportGuard per-route; this suite verifies route behavior, so
      // the guard is replaced by the fail-closed device fixture above while
      // the dedicated spec in inventory-movement.controller.spec.ts proves
      // the real guard for real.
      .overrideGuard(SyncTransportGuard)
      .useValue(deviceTransportGuardOverride)
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    jwtService = moduleFixture.get(JwtService);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    currentInsumo = buildInsumoRecord();
    existingPurchaseDocument = null;

    repositoryFindOne.mockImplementation(
      ({ where }: { where: { id: string; tenant_id: string } }) =>
        Promise.resolve({
          ...currentInsumo,
          id: where.id,
          tenant_id: where.tenant_id,
        }),
    );
    queryBuilder.getOne.mockImplementation(() =>
      Promise.resolve({ ...currentInsumo }),
    );
    manager.createQueryBuilder.mockReturnValue(queryBuilder);
    manager.findOne.mockImplementation((entity: unknown) => {
      // The preview path (runInTenantTransaction) loads the insumo straight
      // from the transaction's manager via findOne; the posting path loads it
      // through the locked query builder below.
      if (entity === Insumo) {
        return Promise.resolve({ ...currentInsumo });
      }

      if (entity === Supplier) {
        return Promise.resolve({
          id: validPurchasePayload.supplierId,
          tenant_id: currentInsumo.tenant_id,
          name: 'Supplier X',
        });
      }

      if (entity === PurchaseDocument) {
        return Promise.resolve(existingPurchaseDocument);
      }

      return Promise.resolve(null);
    });
    manager.create.mockImplementation(
      (_entity: unknown, payload: Record<string, unknown>) => payload,
    );
    manager.query.mockResolvedValue(undefined);
    manager.save.mockImplementation(
      (_entity: unknown, payload: Record<string, unknown>) =>
        Promise.resolve(payload),
    );
    // Production legitimately uses both call shapes: the single-callback
    // form (runInTenantTransaction) and the ('SERIALIZABLE', callback) form
    // (inventory-purchase.service). Support both, always handing the callback
    // a manager that exposes `query` so bindTenantContext works.
    transaction.mockImplementation(
      (
        isolationOrCallback:
          string | ((entityManager: typeof manager) => unknown),
        maybeCallback?: (entityManager: typeof manager) => unknown,
      ) => {
        const callback =
          typeof isolationOrCallback === 'function'
            ? isolationOrCallback
            : maybeCallback;
        if (!callback) {
          throw new Error(
            'dataSource.transaction fake requires a callback handler',
          );
        }
        return callback(manager);
      },
    );
    getBcnRateByInvoiceDate.mockResolvedValue({
      invoiceDate: '2026-01-03',
      effectiveDate: '2026-01-03',
      rateNio: 36.5,
    });
    resolveBcnRateByDate.mockResolvedValue(1);
  });

  afterAll(async () => {
    await app.close();
    await closeEntitlementsFixture(entitlementsFixture);
  });

  const signToken = (
    overrides: Partial<{
      sub: string;
      email: string;
      role: UserRole;
      tenant_id: string;
    }> = {},
  ): string =>
    signIdentityJwtAccessToken(jwtService, {
      sub: 'user-1',
      email: 'manager@example.com',
      role: UserRole.MANAGER,
      tenant_id: 'tenant-A',
      ...overrides,
    });

  it('returns 401 for purchase preview when no bearer token is provided', async () => {
    await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchase`)
      .send(validPurchasePreviewPayload)
      .expect(401);

    expect(repositoryFindOne).not.toHaveBeenCalled();
  });

  it('returns 401 for BCN FX lookup when no bearer token is provided', async () => {
    await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/fx/bcn?invoiceDate=2026-01-03`)
      .expect(401);

    expect(getBcnRateByInvoiceDate).not.toHaveBeenCalled();
  });

  it('returns 200 with the persisted BCN FX rate for an authenticated valid request', async () => {
    const token = signToken();

    const response = await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/fx/bcn`)
      .query({ invoiceDate: '2026-01-03' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const body = response.body as BcnFxRateResponseBody;
    expect(body).toEqual({
      invoiceDate: '2026-01-03',
      effectiveDate: '2026-01-03',
      rateNio: 36.5,
    });
    expect(getBcnRateByInvoiceDate).toHaveBeenCalledWith('2026-01-03');
  });

  it('returns 404 when the requested BCN FX rate does not exist', async () => {
    const token = signToken();
    getBcnRateByInvoiceDate.mockRejectedValueOnce(
      new NotFoundException(
        'No official BCN FX rate found for invoiceDate 2026-01-04',
      ),
    );

    const response = await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/fx/bcn`)
      .query({ invoiceDate: '2026-01-04' })
      .set('Authorization', `Bearer ${token}`)
      .expect(404);

    const body = response.body as BcnFxRateResponseBody;
    expect(body.message).toBe(
      'No official BCN FX rate found for invoiceDate 2026-01-04',
    );
    expect(body.statusCode).toBe(404);
  });

  it('returns 400 when invoiceDate is missing from the BCN FX lookup query', async () => {
    const token = signToken();

    const response = await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/fx/bcn`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    const body = response.body as BadRequestResponseBody;
    expect(body.error).toBe('Bad Request');
    expect(body.message).toEqual(
      expect.arrayContaining(['invoiceDate should not be empty']),
    );
    expect(getBcnRateByInvoiceDate).not.toHaveBeenCalled();
  });

  it('returns 400 when invoiceDate is malformed for the BCN FX lookup query', async () => {
    const token = signToken();

    const response = await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/fx/bcn`)
      .query({ invoiceDate: '2026/01/03' })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    const body = response.body as BadRequestResponseBody;
    expect(body.error).toBe('Bad Request');
    expect(body.message).toEqual(
      expect.arrayContaining(['invoiceDate must be in YYYY-MM-DD format']),
    );
    expect(getBcnRateByInvoiceDate).not.toHaveBeenCalled();
  });

  it('returns 400 when unexpected query params are sent to the BCN FX lookup route', async () => {
    const token = signToken();

    const response = await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/fx/bcn`)
      .query({ invoiceDate: '2026-01-03', source: 'manual' })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    const body = response.body as BadRequestResponseBody;
    expect(body.error).toBe('Bad Request');
    expect(body.message).toEqual(
      expect.arrayContaining(['property source should not exist']),
    );
    expect(getBcnRateByInvoiceDate).not.toHaveBeenCalled();
  });

  it('returns 401 for purchase preview when the authenticated token lacks tenant context', async () => {
    const token = signToken({ tenant_id: undefined });

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchase`)
      .set('Authorization', `Bearer ${token}`)
      .send(validPurchasePreviewPayload)
      .expect(401);

    const body = response.body as UnauthorizedResponseBody;
    expect(body.message).toBe('Unauthorized');
    expect(repositoryFindOne).not.toHaveBeenCalled();
  });

  it('returns 400 for purchase preview when invoiceNumber is blank after trimming', async () => {
    const token = signToken();

    await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchase`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...validPurchasePreviewPayload,
        invoiceNumber: '   ',
      })
      .expect(400);

    expect(repositoryFindOne).not.toHaveBeenCalled();
  });

  // Re-pointed: the preview DTO no longer carries fiscalAuthorizationCode at
  // all (it is consumed only by the commit path), so the blank-fiscal-code
  // rule now lives on the device posting route (PurchaseDocumentDto) and is
  // asserted there.
  it('returns 400 for purchase posting when fiscalAuthorizationCode is blank after trimming', async () => {
    await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchases`)
      .set('Authorization', deviceAuth())
      .send({
        ...validPurchasePayload,
        fiscalAuthorizationCode: '   ',
      })
      .expect(400);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns 400 for purchase preview when the payload carries a client-supplied document id', async () => {
    // PreviewPurchaseDto forbids `id`: the manual purchase document id is
    // generated server-side at commit, so a posting-shaped payload must be
    // rejected by the preview wall (forbidNonWhitelisted).
    const token = signToken();

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchase`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...validPurchasePreviewPayload,
        id: 'purchase-doc-1',
      })
      .expect(400);

    const body = response.body as BadRequestResponseBody;
    expect(body.error).toBe('Bad Request');
    expect(body.message).toEqual(
      expect.arrayContaining(['property id should not exist']),
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it('accepts an authenticated manager purchase preview request and forwards tenant context', async () => {
    const token = signToken({ tenant_id: 'tenant-XYZ' });

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchase`)
      .set('Authorization', `Bearer ${token}`)
      .send(validPurchasePreviewPayload)
      .expect(201);

    const body = response.body as PurchasePreviewResponseBody;
    expect(body).toMatchObject({
      invoiceDate: validPurchasePayload.invoiceDate,
      currency: validPurchasePayload.currency,
      bcnRate: validPurchasePayload.bcnRate,
      bcnRateSource: 'Document-provided BCN rate',
      unitCostNio: 365,
      previousCppNio: 50,
      projectedCppNio: 102.5,
      previousStock: 10,
      projectedStock: 12,
      requiresBatchTracking: false,
    });
    // Issue #512: the insumo lookup rides the tenant-bound transaction's
    // manager, tenant-scoped; the pooled repository path is gone.
    expect(manager.findOne).toHaveBeenCalledWith(Insumo, {
      where: {
        id: validPurchasePreviewPayload.insumoId,
        tenant_id: 'tenant-XYZ',
      },
    });
    expect(dataSource.getRepository).not.toHaveBeenCalled();
  });

  it('returns 201 for purchase preview in official mode and resolves BCN FX by invoice date', async () => {
    const token = signToken();
    resolveBcnRateByDate.mockResolvedValueOnce(36.7123);

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchase`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...officialModePurchasePreviewPayload,
        bcnRate: undefined,
      })
      .expect(201);

    const body = response.body as PurchasePreviewResponseBody;
    expect(body).toMatchObject({
      invoiceDate: officialModePurchasePayload.invoiceDate,
      currency: officialModePurchasePayload.currency,
      bcnRate: 36.7123,
      bcnRateSource: 'Official BCN rate by invoice date',
      unitCostNio: 367.123,
      previousCppNio: 50,
      projectedCppNio: 102.8538,
      previousStock: 10,
      projectedStock: 12,
      requiresBatchTracking: false,
    });
    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-06');
  });

  it('returns 404 for purchase preview in official mode when no BCN FX rate exists for the invoice date', async () => {
    const token = signToken();
    resolveBcnRateByDate.mockRejectedValueOnce(
      new NotFoundException(
        'No official BCN FX rate found for invoiceDate 2026-01-08',
      ),
    );

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchase`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...officialModePurchasePreviewPayload,
        invoiceDate: '2026-01-08',
        entryTimestamp: '2026-01-08T08:15:00.000Z',
        bcnRate: undefined,
      })
      .expect(404);

    const body = response.body as NotFoundResponseBody;
    expect(body).toEqual({
      error: 'Not Found',
      message: 'No official BCN FX rate found for invoiceDate 2026-01-08',
      statusCode: 404,
    });
    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-08');
    // Issue #512: the insumo lookup rides the tenant-bound transaction's
    // manager, tenant-scoped; the pooled repository path is gone.
    expect(manager.findOne).toHaveBeenCalledWith(Insumo, {
      where: {
        id: officialModePurchasePreviewPayload.insumoId,
        tenant_id: 'tenant-A',
      },
    });
    expect(dataSource.getRepository).not.toHaveBeenCalled();
  });

  // POST /inventory/purchases moved to device transport (ST-03, issue #478):
  // the device transport carries no human roles, so the route-level 403 role
  // case was re-pointed to the purchase correction route, which remains under
  // the human guards and still enforces the owner/manager permission.
  it('returns 403 for purchase correction when the authenticated role lacks permission', async () => {
    const token = signToken({ role: UserRole.CASHIER });

    await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchases/purchase-doc-1/correction`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Wrong invoice entered' })
      .expect(403);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns 401 for purchase posting when no bearer token is provided', async () => {
    // The device transport is fail-closed: without a device bearer the guard
    // rejects before the handler, so no tenant context can be reached.
    await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchases`)
      .send(validPurchasePayload)
      .expect(401);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns 401 for purchase posting when a human bearer reaches the device transport route', async () => {
    // Re-pointed (ST-03, issue #478): the former case asserted a human token
    // lacking tenant context, which tested the retired human transport's
    // tenant source. On device transport the tenant comes from the device
    // principal the guard validated, and a human session bearer is not an
    // accepted transport at all, so a manager JWT must fail closed.
    const token = signToken();

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchases`)
      .set('Authorization', `Bearer ${token}`)
      .send(validPurchasePayload)
      .expect(401);

    const body = response.body as UnauthorizedResponseBody;
    expect(body.message).toBe('Missing or invalid device authorization header');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns 201 with the real purchase posting route contract for a valid device transport request', async () => {
    // The tenant (tenant-A) now comes from the device principal the transport
    // guard attached, not from a human session.
    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchases`)
      .set('Authorization', deviceAuth())
      .send(validPurchasePayload)
      .expect(201);

    const body = response.body as RecordPurchaseResponseBody;
    expect(body).toEqual({
      purchaseDocument: {
        id: validPurchasePayload.id,
        tenant_id: 'tenant-A',
        insumo_id: validPurchasePayload.insumoId,
        supplier_id: validPurchasePayload.supplierId,
        invoice_number: validPurchasePayload.invoiceNumber,
        fiscal_authorization_code: validPurchasePayload.fiscalAuthorizationCode,
        // Calendar days travel as 'YYYY-MM-DD' strings on the wire (the
        // entity types date columns as strings — src/core/database/
        // calendar-day.ts); do not re-serialize through Date.
        invoice_date: validPurchasePayload.invoiceDate,
        entry_date: validPurchasePayload.invoiceDate,
        entry_timestamp: new Date(validPurchasePayload.entryTimestamp).toJSON(),
        quantity: validPurchasePayload.quantity,
        unit_cost: validPurchasePayload.unitCost,
        currency: validPurchasePayload.currency,
        bcn_rate: validPurchasePayload.bcnRate,
        unit_cost_nio: 365,
        projected_cpp_nio: 102.5,
        lot_code: null,
        received_date: null,
        expiration_date: null,
      },
      insumo: {
        id: validPurchasePayload.insumoId,
        tenant_id: 'tenant-A',
        stock: 12,
        averageCost: 102.5,
        existenciaActual: 12,
        is_perishable: false,
      },
      preview: {
        invoiceDate: validPurchasePayload.invoiceDate,
        currency: validPurchasePayload.currency,
        bcnRate: validPurchasePayload.bcnRate,
        bcnRateSource: 'Document-provided BCN rate',
        entryQuantityConsumption: 2,
        invoiceUnitCostNio: 365,
        unitCostNio: 365,
        previousCppNio: 50,
        projectedCppNio: 102.5,
        previousStock: 10,
        projectedStock: 12,
        requiresBatchTracking: false,
      },
    });
    expect(manager.query).toHaveBeenCalledWith(
      "SELECT set_config('app.tenant_id', $1, true)",
      ['tenant-A'],
    );
    expect(manager.save).toHaveBeenCalledWith(
      InventoryMovement,
      expect.objectContaining({
        type: MovementType.ENTRADA_COMPRA,
        sourceDocumentId: validPurchasePayload.id,
        sourceDocumentType: 'PURCHASE',
      }),
    );
  });

  it('returns 201 for purchase posting in official mode and persists the resolved BCN rate', async () => {
    resolveBcnRateByDate.mockResolvedValueOnce(36.95);

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchases`)
      .set('Authorization', deviceAuth())
      .send({
        ...officialModePurchasePayload,
        bcnRate: undefined,
      })
      .expect(201);

    const body = response.body as RecordPurchaseResponseBody;
    expect(body.purchaseDocument).toEqual({
      id: officialModePurchasePayload.id,
      tenant_id: 'tenant-A',
      insumo_id: officialModePurchasePayload.insumoId,
      supplier_id: officialModePurchasePayload.supplierId,
      invoice_number: officialModePurchasePayload.invoiceNumber,
      fiscal_authorization_code:
        officialModePurchasePayload.fiscalAuthorizationCode,
      invoice_date: officialModePurchasePayload.invoiceDate,
      entry_date: officialModePurchasePayload.invoiceDate,
      entry_timestamp: new Date(
        officialModePurchasePayload.entryTimestamp,
      ).toJSON(),
      quantity: officialModePurchasePayload.quantity,
      unit_cost: officialModePurchasePayload.unitCost,
      currency: officialModePurchasePayload.currency,
      bcn_rate: 36.95,
      unit_cost_nio: 369.5,
      projected_cpp_nio: 103.25,
      lot_code: null,
      received_date: null,
      expiration_date: null,
    });
    expect(body.preview).toMatchObject({
      bcnRate: 36.95,
      bcnRateSource: 'Official BCN rate by invoice date',
      unitCostNio: 369.5,
      projectedCppNio: 103.25,
    });
    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-06');
  });

  it('returns 404 for purchase posting in official mode when no BCN FX rate exists for the invoice date', async () => {
    resolveBcnRateByDate.mockRejectedValueOnce(
      new NotFoundException(
        'No official BCN FX rate found for invoiceDate 2026-01-08',
      ),
    );

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchases`)
      .set('Authorization', deviceAuth())
      .send({
        ...officialModePurchasePayload,
        invoiceDate: '2026-01-08',
        entryTimestamp: '2026-01-08T08:15:00.000Z',
        bcnRate: undefined,
      })
      .expect(404);

    const body = response.body as NotFoundResponseBody;
    expect(body).toEqual({
      error: 'Not Found',
      message: 'No official BCN FX rate found for invoiceDate 2026-01-08',
      statusCode: 404,
    });
    expect(resolveBcnRateByDate).toHaveBeenCalledWith('2026-01-08');
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('returns 409 for purchase posting when the invoice is already registered', async () => {
    existingPurchaseDocument = { id: 'purchase-doc-duplicate' };

    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/purchases`)
      .set('Authorization', deviceAuth())
      .send(validPurchasePayload)
      .expect(409);

    const body = response.body as ConflictResponseBody;
    expect(body.message).toBe(
      `Purchase invoice INV-1001 for insumo ${validPurchasePayload.insumoId} is already registered for supplier ${VALID_SUPPLIER_UUID}`,
    );
    expect(body.statusCode).toBe(409);
    expect(manager.findOne).toHaveBeenCalledWith(
      PurchaseDocument,
      expect.objectContaining({
        where: {
          tenant_id: 'tenant-A',
          supplier_id: validPurchasePayload.supplierId,
          invoice_number: validPurchasePayload.invoiceNumber,
          insumo_id: validPurchasePayload.insumoId,
          document_type: 'PURCHASE',
        },
      }),
    );
  });

  it('returns 409 for repeated purchase correction without appending another correction document or movement', async () => {
    const token = signToken();
    const originalDocument = {
      id: 'purchase-doc-original-1',
      tenant_id: 'tenant-A',
      insumo_id: validPurchasePayload.insumoId,
      supplier_id: validPurchasePayload.supplierId,
      invoice_number: 'INV-ORIGINAL-1',
    };
    const existingCorrection = {
      id: 'purchase-doc-correction-1',
      tenant_id: 'tenant-A',
      correction_for_purchase_document_id: originalDocument.id,
    };

    manager.findOne.mockImplementation((entity: unknown, options?: unknown) => {
      if (entity === PurchaseDocument) {
        const where = (options as { where?: Record<string, unknown> })?.where;

        if (where?.id === originalDocument.id) {
          return Promise.resolve(originalDocument);
        }

        if (
          where?.correction_for_purchase_document_id === originalDocument.id
        ) {
          return Promise.resolve(existingCorrection);
        }
      }

      return Promise.resolve(null);
    });

    const response = await request(app.getHttpServer())
      .post(
        `${INVENTORY_API_PREFIX}/purchases/${originalDocument.id}/correction`,
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Wrong invoice entered' })
      .expect(409);

    const body = response.body as ConflictResponseBody;
    expect(body.message).toBe(
      'Purchase document purchase-doc-original-1 has already been corrected',
    );
    expect(body.statusCode).toBe(409);
    expect(manager.save).not.toHaveBeenCalledWith(
      PurchaseDocument,
      expect.objectContaining({ document_type: 'PURCHASE_CORRECTION' }),
    );
    expect(manager.save).not.toHaveBeenCalledWith(
      InventoryMovement,
      expect.objectContaining({ sourceDocumentType: 'PURCHASE_CORRECTION' }),
    );
  });

  it('returns 401 for GET /inventory/suppliers when no bearer token is provided', async () => {
    await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/suppliers`)
      .expect(401);
  });

  it('returns 200 with suppliers list for an authenticated manager', async () => {
    const token = signToken();
    const suppliers = [
      { id: 'sup-1', name: 'Distribuidora A', is_active: true },
    ];
    manager.find.mockResolvedValue(suppliers);

    const response = await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/suppliers`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body).toEqual(suppliers);
    expect(manager.find).toHaveBeenCalledWith(Supplier, {
      where: { tenant_id: 'tenant-A', is_active: true },
      order: { name: 'ASC' },
    });
  });

  it('forwards includeInactive=true in GET /inventory/suppliers', async () => {
    const token = signToken();
    manager.find.mockResolvedValue([]);

    await request(app.getHttpServer())
      .get(`${INVENTORY_API_PREFIX}/suppliers?includeInactive=true`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(manager.find).toHaveBeenCalledWith(Supplier, {
      where: { tenant_id: 'tenant-A' },
      order: { name: 'ASC' },
    });
  });

  it('returns 403 for PUT /inventory/suppliers/:id when role is CASHIER', async () => {
    const token = signToken({ role: UserRole.CASHIER });

    await request(app.getHttpServer())
      .put(`${INVENTORY_API_PREFIX}/suppliers/sup-1`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Nuevo Nombre' })
      .expect(403);
  });

  it('returns 400 for PUT /inventory/suppliers/:id when name is null', async () => {
    const token = signToken({ role: UserRole.OWNER });

    await request(app.getHttpServer())
      .put(`${INVENTORY_API_PREFIX}/suppliers/sup-1`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: null })
      .expect(400);
  });

  it('returns 200 for PUT /inventory/suppliers/:id updating supplier details for an owner', async () => {
    const token = signToken({ role: UserRole.OWNER });
    const existing = {
      id: 'sup-1',
      tenant_id: 'tenant-A',
      name: 'Proveedor Viejo',
      phone: '1234',
      is_active: true,
    };

    manager.findOne.mockImplementation((entity: unknown, options?: unknown) => {
      if (entity === Supplier) {
        const where = (options as { where?: Record<string, unknown> })?.where;
        if (where?.id === 'sup-1' && where?.tenant_id === 'tenant-A') {
          return Promise.resolve({ ...existing });
        }
        if (where?.name === 'Proveedor Nuevo') {
          return Promise.resolve(null);
        }
      }
      return Promise.resolve(null);
    });

    manager.save.mockImplementation(
      (_entity: unknown, payload: Record<string, unknown>) =>
        Promise.resolve(payload),
    );

    const response = await request(app.getHttpServer())
      .put(`${INVENTORY_API_PREFIX}/suppliers/sup-1`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Proveedor Nuevo',
        phone: '5555-4321',
        isActive: false,
      })
      .expect(200);

    expect(response.body).toMatchObject({
      id: 'sup-1',
      name: 'Proveedor Nuevo',
      phone: '5555-4321',
      is_active: false,
    });
  });
});
