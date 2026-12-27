import {
  Controller,
  Get,
  INestApplication,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { App } from 'supertest/types';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../../src/modules/identity/guards/authoritative-current-user.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { CurrentUserAuthorizationService } from '../../src/modules/identity/services/current-user-authorization.service';
import { SyncTransportGuard } from '../../src/modules/identity/guards/sync-transport.guard';
import { AuthController } from '../../src/modules/identity/controllers/auth.controller';
import { AuthService } from '../../src/modules/identity/services/auth.service';
import { SupervisorOverrideService } from '../../src/modules/identity/services/supervisor-override.service';
import { SalesReportsService } from '../../src/modules/sales/services/sales-reports.service';
import { FiscalReportsService } from '../../src/modules/sales/services/fiscal-reports.service';
import { SalesExportService } from '../../src/modules/sales/services/sales-export.service';
import { VetExonerationReportService } from '../../src/modules/sales/services/vet-exoneration-report.service';
import { UsersController } from '../../src/modules/identity/controllers/users.controller';
import { ReportsController } from '../../src/modules/sales/controllers/reports.controller';
import { InventoryMovementController } from '../../src/modules/inventory/inventory-movement.controller';
import { CatalogController } from '../../src/modules/catalog/catalog.controller';
import { FxRateResolverService } from '../../src/modules/inventory/fx-rate-resolver.service';
import { InventoryPurchaseService } from '../../src/modules/inventory/inventory-purchase.service';
import { ShrinkageService } from '../../src/modules/inventory/shrinkage.service';
import { RecipeService } from '../../src/modules/inventory/recipe.service';
import { CountSessionService } from '../../src/modules/inventory/count-session.service';
import { ProductionService } from '../../src/modules/inventory/production.service';
import { InventoryAdjustmentService } from '../../src/modules/inventory/services/inventory-adjustment.service';
import { InventoryReportsService } from '../../src/modules/inventory/services/inventory-reports.service';
import { CatalogService } from '../../src/modules/catalog/catalog.service';
import {
  IDENTITY_JWT_CONFIG,
  type IdentityJwtConfig,
} from '../../src/modules/identity/config/identity-jwt.config';
import { AuthAuditService } from '../../src/modules/identity/services/auth-audit.service';
import { getOptionsToken, getStorageToken } from '@nestjs/throttler';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
import { User } from '../../src/modules/identity/entities/user.entity';
import { UserSession } from '../../src/modules/identity/entities/user-session.entity';
import { DataSource } from 'typeorm';
import {
  closeEntitlementsFixture,
  ENTITLEMENTS_TEST_DATA_SOURCE,
  entitlementsServiceProvider,
  openEntitlementsFixture,
  type EntitlementsFixture,
} from '../support/entitlements-fixture';

@Controller('identity')
class SensitiveIdentityController {
  @UseGuards(AuthGuard, AuthoritativeCurrentUserGuard, RolesGuard)
  @Post('users')
  write() {
    return { ok: true };
  }
  @UseGuards(AuthGuard, RolesGuard)
  @Get('users')
  read() {
    return { ok: true };
  }
}

@Controller('v1/sync')
class CreditNoteBoundaryController {
  @UseGuards(AuthGuard, RolesGuard)
  @Post('batch')
  batch() {
    return { ok: true };
  }
}

const handler = (prototype: object, name: string): object => {
  const descriptor = Object.getOwnPropertyDescriptor(prototype, name) as
    | {
        value?: unknown;
      }
    | undefined;
  const value = descriptor?.value;
  if (typeof value !== 'function') {
    throw new Error(`Missing ${name} handler`);
  }
  return value;
};

describe('authoritative identity routes (e2e)', () => {
  let app: INestApplication<App>;
  const auth = { canActivate: jest.fn() };
  const authoritative = { canActivate: jest.fn() };
  const roles = { canActivate: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [SensitiveIdentityController, CreditNoteBoundaryController],
    })
      .overrideGuard(AuthGuard)
      .useValue(auth)
      .overrideGuard(AuthoritativeCurrentUserGuard)
      .useValue(authoritative)
      .overrideGuard(RolesGuard)
      .useValue(roles)
      .overrideProvider(CurrentUserAuthorizationService)
      .useValue({})
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    auth.canActivate.mockReset().mockResolvedValue(true);
    authoritative.canActivate.mockReset().mockResolvedValue(true);
    roles.canActivate.mockReset().mockResolvedValue(true);
  });

  it('fails a protected write before the handler when authoritative authorization rejects', async () => {
    authoritative.canActivate.mockRejectedValue(new UnauthorizedException());

    await request(app.getHttpServer()).post('/identity/users').expect(401);
    expect(auth.canActivate).toHaveBeenCalledTimes(1);
    expect(roles.canActivate).not.toHaveBeenCalled();
  });

  it('keeps the non-sensitive GET route outside authoritative enforcement', async () => {
    await request(app.getHttpServer()).get('/identity/users').expect(200);
    expect(authoritative.canActivate).not.toHaveBeenCalled();
  });

  it('keeps CREDIT_NOTE synchronization outside this 2A-E boundary', async () => {
    await request(app.getHttpServer()).post('/v1/sync/batch').expect(201);
    expect(authoritative.canActivate).not.toHaveBeenCalled();
  });

  it('declares AuthGuard, authoritative guard, then RolesGuard only on approved identity routes', () => {
    const userCreate = handler(UsersController.prototype, 'create');
    const userList = handler(UsersController.prototype, 'list');
    const getStaff = handler(AuthController.prototype, 'getStaff');

    expect(Reflect.getMetadata(GUARDS_METADATA, userCreate)).toEqual([
      AuthGuard,
      AuthoritativeCurrentUserGuard,
      RolesGuard,
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, userList)).toEqual([
      AuthGuard,
      RolesGuard,
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, getStaff)).toEqual([
      AuthGuard,
      AuthoritativeCurrentUserGuard,
      RolesGuard,
    ]);
  });

  afterAll(async () => app.close());
});

describe('authoritative remaining sensitive routes (e2e)', () => {
  let entitlementsFixture: EntitlementsFixture;

  const jwtEnvironment = {
    JWT_SECRET: 'test-only-jwt-secret-with-at-least-thirty-two-bytes',
    JWT_ISSUER: 'omnifood-admin-test',
    JWT_AUDIENCE: 'omnifood-pos-test',
    JWT_ALGORITHM: 'HS256',
  } as const;
  const jwtConfig: IdentityJwtConfig = {
    secret: jwtEnvironment.JWT_SECRET,
    issuer: jwtEnvironment.JWT_ISSUER,
    audience: jwtEnvironment.JWT_AUDIENCE,
    accessTokenTtlSeconds: 3600,
    refreshTokenTtlSeconds: 604800,
    clockToleranceSeconds: 5,
    algorithm: jwtEnvironment.JWT_ALGORITHM,
  };
  const currentUser = {
    email: 'manager@example.com',
    tenant_id: 'tenant-A',
    role: UserRole.MANAGER,
    is_active: true,
    security_version: 1,
  };
  const authorize = jest.fn((token: Record<string, unknown>) => {
    if (
      token.email !== currentUser.email ||
      token.tenant_id !== currentUser.tenant_id ||
      token.role !== currentUser.role ||
      token.is_active !== currentUser.is_active ||
      token.security_version !== currentUser.security_version
    ) {
      throw new UnauthorizedException();
    }
    return Promise.resolve(currentUser);
  });
  const purchaseService = {
    recordPurchase: jest.fn().mockResolvedValue({ id: 'purchase-1' }),
    correctPurchase: jest.fn().mockResolvedValue({ id: 'correction-1' }),
  };
  const catalogService = {
    seedDefaults: jest.fn().mockResolvedValue(1),
  };
  const loginUser = {
    id: 'user-1',
    name: 'Manager',
    email: currentUser.email,
    password_hash: '',
    role: UserRole.MANAGER,
    tenant_id: currentUser.tenant_id,
    is_active: true,
    security_version: 1,
  };
  const users = {
    findOne: jest.fn().mockResolvedValue(loginUser),
    update: jest.fn().mockResolvedValue({}),
  };
  let app: INestApplication<App>;

  beforeAll(async () => {
    // ENT-03 (issue #984): InventoryMovementController carries
    // CapabilitiesGuard, so the module must provide the real
    // EntitlementsService. No guarded route is reached with passing
    // upstream guards in this suite (the 401s fire first), so no
    // entitlement rows are seeded.
    entitlementsFixture = await openEntitlementsFixture();

    loginUser.password_hash = await bcrypt.hash('correct-password', 4);
    const module = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: jwtEnvironment.JWT_SECRET,
          signOptions: {
            algorithm: jwtEnvironment.JWT_ALGORITHM,
            issuer: jwtEnvironment.JWT_ISSUER,
            audience: jwtEnvironment.JWT_AUDIENCE,
          },
        }),
      ],
      controllers: [
        AuthController,
        ReportsController,
        InventoryMovementController,
        CatalogController,
      ],
      providers: [
        AuthGuard,
        AuthoritativeCurrentUserGuard,
        RolesGuard,
        AuthService,
        // T2 (issue #879): AuthController now carries @Throttle, so the
        // harness must satisfy ThrottlerGuard's module options.
        { provide: getOptionsToken(), useValue: { throttlers: [] } },
        { provide: getStorageToken(), useValue: new Map() },
        // T4 (issue #879): AuthService records login/refresh events on the
        // hash-chained audit log; the harness stubs the best-effort sink.
        {
          provide: AuthAuditService,
          useValue: {
            recordLoginSuccess: jest.fn().mockResolvedValue(undefined),
            recordRefreshSuccess: jest.fn().mockResolvedValue(undefined),
            recordAuthFailure: jest.fn().mockResolvedValue(undefined),
          },
        },
        { provide: SupervisorOverrideService, useValue: {} },
        { provide: SalesReportsService, useValue: {} },
        { provide: FiscalReportsService, useValue: {} },
        { provide: VetExonerationReportService, useValue: {} },
        // G1 (issue #522 Finding 1): the /x and /z handlers now delegate to
        // SalesExportService, so the 200-expecting authoritative-route cases
        // need real resolvers behind the mocked service.
        {
          provide: SalesExportService,
          useValue: {
            getXReport: jest.fn().mockResolvedValue({
              generatedAt: '2026-08-26T18:00:00.000Z',
              closesShift: false,
              shifts: [],
            }),
            getZReport: jest.fn().mockResolvedValue({
              generatedAt: '2026-08-26T18:00:00.000Z',
              totalRecords: 0,
              records: [],
            }),
          },
        },
        { provide: CurrentUserAuthorizationService, useValue: { authorize } },
        { provide: ConfigService, useValue: {} },
        { provide: IDENTITY_JWT_CONFIG, useValue: jwtConfig },
        { provide: FxRateResolverService, useValue: {} },
        { provide: InventoryPurchaseService, useValue: purchaseService },
        { provide: ShrinkageService, useValue: {} },
        { provide: RecipeService, useValue: {} },
        { provide: CountSessionService, useValue: {} },
        { provide: ProductionService, useValue: {} },
        { provide: InventoryAdjustmentService, useValue: {} },
        {
          provide: InventoryReportsService,
          useValue: { getAlertsSummaryReport: jest.fn() },
        },
        { provide: CatalogService, useValue: catalogService },
        { provide: getRepositoryToken(User), useValue: users },
        {
          provide: ENTITLEMENTS_TEST_DATA_SOURCE,
          useValue: entitlementsFixture.dataSource,
        },
        entitlementsServiceProvider(),
        {
          // Issue #556 stage 12d: login resolves the tenant slug through
          // `query` and binds the user read through the transaction manager.
          provide: DataSource,
          useValue: {
            query: jest
              .fn()
              .mockResolvedValue([
                { id: 'tenant-A', slug: 'founder-slug', is_active: true },
              ]),
            transaction: jest.fn((operation: (manager: unknown) => unknown) => {
              const sessionQb = {
                delete: jest.fn().mockReturnThis(),
                update: jest.fn().mockReturnThis(),
                set: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                whereInIds: jest.fn().mockReturnThis(),
                execute: jest.fn().mockResolvedValue({ affected: 0 }),
              };
              const sessionRepo = {
                create: jest.fn((data: unknown) => data),
                save: jest.fn(async (data: unknown) => data),
                find: jest.fn().mockResolvedValue([]),
                findOne: jest.fn().mockResolvedValue(null),
                createQueryBuilder: jest.fn().mockReturnValue(sessionQb),
              };
              return operation({
                query: jest.fn().mockResolvedValue(undefined),
                getRepository: jest.fn((entity: unknown) =>
                  entity === UserSession ? sessionRepo : users,
                ),
              });
            }),
          },
        },
      ],
    })
      // The device transport guard is declared per-route on movements/sync and
      // shrinkage; this suite verifies route behavior, so the guard's token
      // validation is overridden while the dedicated spec in
      // inventory-movement.controller.spec.ts proves the guard for real.
      .overrideGuard(SyncTransportGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    currentUser.tenant_id = 'tenant-A';
    currentUser.role = UserRole.MANAGER;
    currentUser.is_active = true;
    currentUser.security_version = 1;
    authorize.mockClear();
    purchaseService.recordPurchase.mockClear();
    catalogService.seedDefaults.mockClear();
  });

  const tokenFor = (overrides: Record<string, unknown> = {}): string =>
    app.get(JwtService).sign({
      sub: 'user-1',
      email: currentUser.email,
      tenant_id: currentUser.tenant_id,
      role: currentUser.role,
      is_active: true,
      token_type: 'access',
      security_version: currentUser.security_version,
      ...overrides,
    });

  it('rejects stale and forged claims before owned route handlers', async () => {
    await request(app.getHttpServer())
      .get('/sales/reports/x')
      .set('Authorization', `Bearer ${tokenFor({ security_version: 2 })}`)
      .expect(401);
    // Re-pointed (ST-03, issue #478): /inventory/purchases moved to device
    // transport, so its authoritative human coverage moved to the purchase
    // correction route, which still carries AuthGuard,
    // AuthoritativeCurrentUserGuard and RolesGuard.
    await request(app.getHttpServer())
      .post('/inventory/purchases/purchase-doc-1/correction')
      .set('Authorization', `Bearer ${tokenFor({ tenant_id: 'tenant-B' })}`)
      .send({ reason: 'Wrong invoice entered' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/catalogs/seed-defaults')
      .set('Authorization', `Bearer ${tokenFor({ role: UserRole.OWNER })}`)
      .expect(401);

    expect(purchaseService.correctPurchase).not.toHaveBeenCalled();
    expect(catalogService.seedDefaults).not.toHaveBeenCalled();
  });

  it('rejects an active-looking token after the current user becomes inactive', async () => {
    currentUser.is_active = false;

    await request(app.getHttpServer())
      .get('/sales/reports/z')
      .set('Authorization', `Bearer ${tokenFor({ is_active: true })}`)
      .expect(401);
  });

  it('permits an active manager using an access token issued by login', async () => {
    const login = await request(app.getHttpServer())
      .post('/identity/login')
      .send({
        email: currentUser.email,
        pass: 'correct-password',
        tenantSlug: 'founder-slug',
      })
      .expect(201);
    const loginBody = login.body as { access_token: string };
    const accessToken = loginBody.access_token;

    await request(app.getHttpServer())
      .get('/sales/reports/x')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/catalogs/seed-defaults')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);

    expect(catalogService.seedDefaults).toHaveBeenCalledTimes(1);
  });

  it('passes the current role to RolesGuard for an insufficient current role', async () => {
    currentUser.role = UserRole.CASHIER;

    await request(app.getHttpServer())
      .get('/sales/reports/x')
      .set('Authorization', `Bearer ${tokenFor({ role: UserRole.CASHIER })}`)
      .expect(403);
  });

  afterAll(async () => {
    await app.close();
    await closeEntitlementsFixture(entitlementsFixture);
  });
});
