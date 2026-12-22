import {
  CallHandler,
  ExecutionContext,
  INestApplication,
  NestInterceptor,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { Observable } from 'rxjs';
import { DataSource } from 'typeorm';
import { InventoryMovementController } from '../../src/modules/inventory/inventory-movement.controller';
import { CountSessionService } from '../../src/modules/inventory/count-session.service';
import { ForensicAlertService } from '../../src/modules/inventory/forensic-alert.service';
import { FxRateResolverService } from '../../src/modules/inventory/fx-rate-resolver.service';
import { InventoryPurchaseService } from '../../src/modules/inventory/inventory-purchase.service';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { ShrinkageService } from '../../src/modules/inventory/shrinkage.service';
import { ProductionService } from '../../src/modules/inventory/production.service';
import { InventoryAdjustmentService } from '../../src/modules/inventory/services/inventory-adjustment.service';
import { InventoryReportsService } from '../../src/modules/inventory/services/inventory-reports.service';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../../src/modules/identity/guards/authoritative-current-user.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { CurrentUserAuthorizationService } from '../../src/modules/identity/services/current-user-authorization.service';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import { Insumo } from '../../src/modules/inventory/entities/insumo.entity';
// R13: drawBatchOutflow asks the transaction manager for the Batch repo when
// the counted variance is negative. This spec exercises the count-session
// route contract with a batch-less insumo, where the outflow is a documented
// no-op (no candidates → return).
import { Batch } from '../../src/modules/inventory/entities/batch.entity';
// R19: the service also persists the count document itself, so this spec's
// manager closure now needs the two session entities as well.
import { CountSession } from '../../src/modules/inventory/entities/count-session.entity';
import { CountSessionEntry } from '../../src/modules/inventory/entities/count-session-entry.entity';
import {
  InventoryMovement,
  MovementType,
} from '../../src/modules/inventory/entities/inventory-movement.entity';
import {
  createIdentityJwtConfigProvider,
  createIdentityJwtTestConfigProvider,
} from '../support/identity-jwt-test.fixture';
import {
  closeEntitlementsFixture,
  ENTITLEMENTS_TEST_DATA_SOURCE,
  entitlementsServiceProvider,
  openEntitlementsFixture,
  seedActiveSubscription,
  type EntitlementsFixture,
} from '../support/entitlements-fixture';

const INVENTORY_API_PREFIX = '/api/inventory';
const TEST_TENANT_ID = 'tenant-count-session';

interface RequestWithUser {
  user?: {
    tenant_id: string;
  };
}

interface CountSessionResponseBody {
  sessionId: string;
  movementsCreated: number;
  skippedExisting: boolean;
}

interface BadRequestResponseBody {
  message: string[];
  error: string;
  statusCode: number;
}

interface TestInsumo {
  id: string;
  tenant_id: string;
  stock: number;
  existenciaActual: number;
  averageCost: number;
}

interface RepositoryFindOneInput {
  where: {
    id: string;
    tenant_id: string;
  };
}

const validCountSessionPayload = {
  id: 'count-session-route-1',
  warehouseId: 'warehouse-1',
  warehouseName: 'Main Warehouse',
  cutoffAt: '2026-06-02T10:00:00.000Z',
  status: 'posted',
  createdAt: '2026-06-02T09:00:00.000Z',
  updatedAt: '2026-06-02T10:00:00.000Z',
  postedAt: '2026-06-02T10:00:00.000Z',
  movementReferences: ['count-session-route-1:line-1'],
  lines: [
    {
      id: 'line-1',
      insumoId: 'ins-count-1',
      insumoName: 'Milk',
      uom: 'L',
      theoreticalQuantity: 15,
      approvedEntryIndex: 0,
      entries: [{ countedQuantity: 10 }],
    },
  ],
};

class TestTenantInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    request.user = { tenant_id: TEST_TENANT_ID };
    return next.handle();
  }
}

describe('Count session route (integration)', () => {
  let app: INestApplication<App>;
  let entitlementsFixture: EntitlementsFixture;
  const savedMovements: InventoryMovement[] = [];
  const findExistingMovement = jest.fn();
  const findInsumo = jest.fn();
  const saveInsumo = jest.fn();
  const bindTenantQuery = jest.fn().mockResolvedValue(undefined);
  const createMovement = jest.fn(
    (movement: Partial<InventoryMovement>): InventoryMovement =>
      movement as InventoryMovement,
  );
  const saveMovement = jest.fn((movement: InventoryMovement) => {
    savedMovements.push(movement);
    return Promise.resolve(movement);
  });
  const managerCreate = jest.fn(
    // TypeORM's EntityManager.create(Entity, plain) returns the hydrated
    // instance, so the stub returns the plain data — that is what manager.save
    // and the assertions below actually see.
    (entity: unknown, data: unknown) => data,
  );
  const managerSave = jest.fn().mockResolvedValue(undefined);
  const manager = {
    // R19 (S13): CountSessionService persists the count document itself
    // through the EntityManager's own create/save on this same transaction,
    // mirroring the stub shape in
    // src/modules/inventory/count-session.service.spec.ts.
    create: managerCreate,
    save: managerSave,
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Insumo) {
        return {
          findOne: findInsumo,
          save: saveInsumo,
        };
      }

      if (entity === InventoryMovement) {
        return {
          create: createMovement,
          findOneBy: findExistingMovement,
          save: saveMovement,
        };
      }

      if (entity === Batch) {
        return {
          find: jest.fn().mockResolvedValue([]),
          save: jest.fn(),
        };
      }

      throw new Error('Unexpected repository');
    }),
    query: bindTenantQuery,
  };
  const transaction = jest.fn(
    (handler: (entityManager: typeof manager) => Promise<unknown>) =>
      handler(manager),
  );

  beforeAll(async () => {
    // ENT-03 (issue #984): POST /inventory/count-sessions is a PREMIUM route
    // (@RequireCapability('inventory.retail')) resolved by the REAL
    // CapabilitiesGuard, so the suite's sentinel tenant must really resolve
    // as entitled against the fixture's contract tables.
    entitlementsFixture = await openEntitlementsFixture();
    await seedActiveSubscription(
      entitlementsFixture.dataSource,
      TEST_TENANT_ID,
      'PRO',
    );

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [InventoryMovementController],
      providers: [
        CountSessionService,
        {
          provide: ForensicAlertService,
          useValue: { create: jest.fn().mockResolvedValue(undefined) },
        },
        {
          provide: DataSource,
          useValue: { transaction },
        },
        {
          provide: FxRateResolverService,
          useValue: { getBcnRateByInvoiceDate: jest.fn() },
        },
        {
          provide: InventoryPurchaseService,
          useValue: {
            previewPurchase: jest.fn(),
            recordPurchase: jest.fn(),
            correctPurchase: jest.fn(),
          },
        },
        {
          provide: ShrinkageService,
          useValue: { recordShrinkage: jest.fn() },
        },
        {
          provide: RecipeService,
          useValue: { ingestPosVersion: jest.fn() },
        },
        {
          provide: ProductionService,
          useValue: { replayProductionClose: jest.fn() },
        },
        {
          provide: InventoryAdjustmentService,
          useValue: { recordManualAdjustment: jest.fn() },
        },
        {
          provide: InventoryReportsService,
          useValue: { getAlertsSummaryReport: jest.fn() },
        },
        {
          provide: TenantInterceptor,
          useClass: TestTenantInterceptor,
        },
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
      // The device transport guard is declared per-route on movements/sync and
      // shrinkage; this suite verifies route behavior, so the guard's token
      // validation is overridden while the dedicated spec in
      // inventory-movement.controller.spec.ts proves the guard for real.
      .overrideGuard(SyncTransportGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(
      (request: RequestWithUser, _response: unknown, next: () => void) => {
        request.user = { tenant_id: TEST_TENANT_ID };
        next();
      },
    );
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    savedMovements.length = 0;
    findExistingMovement.mockResolvedValue(null);
    findInsumo.mockImplementation(({ where }: RepositoryFindOneInput) =>
      Promise.resolve<TestInsumo>({
        id: where.id,
        tenant_id: where.tenant_id,
        stock: 15,
        existenciaActual: 15,
        averageCost: 8,
      }),
    );
    saveInsumo.mockImplementation((insumo: TestInsumo) =>
      Promise.resolve(insumo),
    );
  });

  afterAll(async () => {
    await app?.close();
    await closeEntitlementsFixture(entitlementsFixture);
  });

  it('accepts a valid count-session document and links the resulting adjustment movement', async () => {
    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/count-sessions`)
      .send(validCountSessionPayload)
      .expect(201);

    const body = response.body as CountSessionResponseBody;
    expect(body).toEqual({
      sessionId: validCountSessionPayload.id,
      movementsCreated: 1,
      skippedExisting: false,
    });

    expect(findInsumo).toHaveBeenCalledWith({
      where: { id: 'ins-count-1', tenant_id: TEST_TENANT_ID },
    });
    // L1-11: the RLS tenant context must be bound on the service's own
    // transaction before any RLS-protected query runs.
    expect(bindTenantQuery).toHaveBeenCalledWith(
      "SELECT set_config('app.tenant_id', $1, true)",
      [TEST_TENANT_ID],
    );
    expect(bindTenantQuery.mock.invocationCallOrder[0]).toBeLessThan(
      findInsumo.mock.invocationCallOrder[0],
    );
    expect(saveInsumo).toHaveBeenCalledWith(
      expect.objectContaining({ stock: 10, existenciaActual: 10 }),
    );
    // R19 (S13): the count document itself persists on the SAME transaction,
    // so the route response only exists after the header and entries were
    // queued for save on this manager.
    expect(managerCreate).toHaveBeenCalledWith(
      CountSession,
      expect.objectContaining({
        id: validCountSessionPayload.id,
        tenant_id: TEST_TENANT_ID,
      }),
    );
    expect(managerSave).toHaveBeenCalledWith(
      CountSessionEntry,
      expect.arrayContaining([
        expect.objectContaining({
          insumo_id: 'ins-count-1',
          counted_quantity: 10,
          is_approved: true,
        }),
      ]),
    );
    expect(savedMovements).toHaveLength(1);
    expect(savedMovements[0]).toEqual(
      expect.objectContaining({
        tenant_id: TEST_TENANT_ID,
        insumoId: 'ins-count-1',
        type: MovementType.ADJUSTMENT,
        quantity: -5,
        sourceDocumentType: 'AJUSTE_CONTEO',
        sourceDocumentId: validCountSessionPayload.id,
      }),
    );
  });

  it('rejects missing required count-session fields before persistence is attempted', async () => {
    const response = await request(app.getHttpServer())
      .post(`${INVENTORY_API_PREFIX}/count-sessions`)
      .send({ ...validCountSessionPayload, lines: undefined })
      .expect(400);

    const body = response.body as BadRequestResponseBody;
    expect(body.error).toBe('Bad Request');
    expect(body.message).toEqual(
      expect.arrayContaining(['lines must be an array']),
    );
    expect(transaction).not.toHaveBeenCalled();
    expect(createMovement).not.toHaveBeenCalled();
  });
});
