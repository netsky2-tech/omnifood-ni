import {
  ExecutionContext,
  Global,
  Module,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { PATH_METADATA } from '@nestjs/common/constants';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from './entities/user.entity';
import { UserSession } from './entities/user-session.entity';
import { AuditIntegrityAlert } from './entities/audit-integrity-alert.entity';
import { AuditLog } from './entities/audit-log.entity';
import { TenantCapabilityEvent } from './entities/tenant-capability-event.entity';
import { SecurityProfile } from './entities/security-profile.entity';
import { AuthGuard } from './guards/auth.guard';
import { IdentityModule } from './identity.module';
import { AuthService } from './services/auth.service';
import { ThrottlerModule } from '@nestjs/throttler';
import { authThrottlers } from './security/auth-throttle.config';
import { AuthController } from './controllers/auth.controller';
import { AuditMetricsService } from './services/audit-metrics.service';

interface LoginPayload {
  sub: string;
  email: string;
  tenant_id: string;
  role: string;
  iat: number;
  exp: number;
  iss?: string;
  aud?: string;
  token_type: 'access';
  is_active: boolean;
  security_version: number;
}

interface GuardRequest {
  headers: { authorization?: string };
  user?: unknown;
}

const jwtEnvironment: Record<string, string> = {
  NODE_ENV: 'test',
  JWT_SECRET: 'test-only-jwt-secret-with-at-least-thirty-two-bytes',
  JWT_ISSUER: 'omnifood-admin-test',
  JWT_AUDIENCE: 'omnifood-pos-test',
  JWT_ACCESS_TTL_SECONDS: '3600',
  JWT_REFRESH_TTL_SECONDS: '604800',
  JWT_CLOCK_TOLERANCE_SECONDS: '5',
  JWT_ALGORITHM: 'HS256',
};

@Global()
@Module({
  // Issue #556 stage 12d: every login resolves the tenant slug through
  // `query` and binds the user read through the transaction manager, so the
  // fake DataSource must expose both seams.
  providers: [
    {
      provide: DataSource,
      useValue: {
        query: jest.fn().mockResolvedValue([]),
        transaction: jest.fn((operation: (manager: unknown) => unknown) =>
          operation({
            query: jest.fn().mockResolvedValue(undefined),
            getRepository: jest.fn(),
          }),
        ),
      },
    },
  ],
  exports: [DataSource],
})
class TestDatabaseModule {}

const createContext = (request: GuardRequest): ExecutionContext =>
  ({
    switchToHttp: () => ({
      getRequest: <T>() => request as T,
    }),
  }) as unknown as ExecutionContext;

describe('IdentityModule strict typed access-token ownership', () => {
  let module: TestingModule;
  let authService: AuthService;
  let authGuard: AuthGuard;
  let jwtService: JwtService;
  let userRepository: Pick<Repository<User>, 'findOne' | 'update'>;
  let userSessionRepository: {
    create: jest.Mock;
    save: jest.Mock;
    find: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  const originalJwtEnvironment = new Map<string, string | undefined>();

  beforeAll(async () => {
    for (const key of Object.keys(jwtEnvironment)) {
      originalJwtEnvironment.set(key, process.env[key]);
    }
    Object.assign(process.env, jwtEnvironment);
    userRepository = {
      findOne: jest.fn(),
      update: jest.fn(),
    };
    const mockQb = {
      delete: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      whereInIds: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 0 }),
    };
    userSessionRepository = {
      create: jest.fn((data: unknown) => data),
      save: jest.fn(async (data: unknown) => data),
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn().mockReturnValue(mockQb),
    };

    module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        EventEmitterModule.forRoot(),
        // The login routes carry a method-level ThrottlerGuard; this
        // module-only harness must register the auth throttlers it resolves.
        ThrottlerModule.forRoot(authThrottlers()),
        TestDatabaseModule,
        IdentityModule,
      ],
    })
      .overrideProvider(getRepositoryToken(User))
      .useValue(userRepository)
      .overrideProvider(getRepositoryToken(UserSession))
      .useValue(userSessionRepository)
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})
      .overrideProvider(getRepositoryToken(SecurityProfile))
      .useValue({})
      .overrideProvider(getRepositoryToken(AuditIntegrityAlert))
      .useValue({})
      .overrideProvider(getRepositoryToken(TenantCapabilityEvent))
      .useValue({})
      .compile();

    authService = module.get(AuthService);
    authGuard = module.get(AuthGuard);
    jwtService = module.get(JwtService);
  });

  const closeModuleAndRestoreJwtEnvironment = async (): Promise<void> => {
    try {
      await module.close();
    } finally {
      for (const [key, value] of originalJwtEnvironment) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
      for (const [key, value] of originalJwtEnvironment) {
        expect(process.env[key]).toBe(value);
      }
    }
  };

  afterAll(async () => {
    await closeModuleAndRestoreJwtEnvironment();
  });

  it('authenticates the real login access token through the strict guard', async () => {
    const user = Object.assign(new User(), {
      id: 'legacy-user-id',
      name: 'Legacy User',
      email: 'legacy@example.com',
      password_hash: await bcrypt.hash('password', 10),
      role: UserRole.MANAGER,
      tenant_id: 'legacy-tenant-id',
      is_active: true,
    });
    jest.mocked(userRepository.findOne).mockResolvedValue(user);
    jest.mocked(userRepository.update).mockResolvedValue({
      affected: 1,
      generatedMaps: [],
      raw: {},
    });

    // Issue #556 stage 12d: the slug path is THE path — resolve the tenant,
    // bind, then read the user through the bound manager.
    const dataSource = module.get<{
      query: jest.Mock;
      transaction: jest.Mock;
    }>(DataSource);
    dataSource.query.mockResolvedValue([
      { id: 'legacy-tenant-id', slug: 'legacy-slug', is_active: true },
    ]);
    dataSource.transaction.mockImplementation(
      (
        operation: (manager: {
          query: jest.Mock;
          getRepository: jest.Mock;
        }) => unknown,
      ) =>
        operation({
          query: jest.fn().mockResolvedValue(undefined),
          getRepository: jest.fn((entity: unknown) =>
            entity === UserSession ? userSessionRepository : userRepository,
          ),
        }),
    );

    const login = await authService.login(
      'legacy@example.com',
      'password',
      'legacy-slug',
    );
    const request: GuardRequest = {
      headers: { authorization: `Bearer ${login.access_token}` },
    };

    await expect(authGuard.canActivate(createContext(request))).resolves.toBe(
      true,
    );

    const payload = request.user as LoginPayload;
    expect(payload).toMatchObject({
      sub: user.id,
      email: user.email,
      tenant_id: user.tenant_id,
      role: user.role,
    });
    expect(payload).toMatchObject({
      iss: jwtEnvironment.JWT_ISSUER,
      aud: jwtEnvironment.JWT_AUDIENCE,
      token_type: 'access',
      is_active: true,
      security_version: 1,
    });
    expect(payload.exp - payload.iat).toBe(60 * 60);
    const refresh = await jwtService.verifyAsync<LoginPayload>(
      login.refresh_token,
      {
        issuer: jwtEnvironment.JWT_ISSUER,
        audience: jwtEnvironment.JWT_AUDIENCE,
      },
    );
    expect(refresh).toMatchObject({
      sub: user.id,
      email: user.email,
      tenant_id: user.tenant_id,
      role: user.role,
      is_active: true,
      token_type: 'refresh',
      iss: jwtEnvironment.JWT_ISSUER,
      aud: jwtEnvironment.JWT_AUDIENCE,
    });
    expect(refresh.exp - refresh.iat).toBe(7 * 24 * 60 * 60);
  });

  it('uses the canonical typed JWT configuration for JwtModule defaults', async () => {
    const token = await jwtService.signAsync({
      sub: 'canonical-default-expiry',
    });
    const payload = await jwtService.verifyAsync<LoginPayload>(token);

    expect(payload.exp - payload.iat).toBeGreaterThanOrEqual(60 * 60 - 1);
    expect(payload.exp - payload.iat).toBeLessThanOrEqual(60 * 60 + 1);
    expect(payload.iss).toBe(jwtEnvironment.JWT_ISSUER);
    expect(payload.aud).toBe(jwtEnvironment.JWT_AUDIENCE);
  });

  it('registers the dormant audit metrics provider without changing module wiring', () => {
    expect(module.get(AuditMetricsService)).toBeInstanceOf(AuditMetricsService);
    expect(module.get(AuthService)).toBe(authService);
    expect(module.get(AuthGuard)).toBe(authGuard);
  });

  it('exposes the authenticated identity logout route', () => {
    const controllerPrototype = AuthController.prototype as unknown as Record<
      string,
      object
    >;
    const routes = Object.getOwnPropertyNames(controllerPrototype)
      .map((method) => {
        const path: unknown = Reflect.getMetadata(
          PATH_METADATA,
          controllerPrototype[method],
        );
        return path;
      })
      .filter((path): path is string => typeof path === 'string');

    expect(routes).toEqual([
      'identity',
      'login',
      'logout',
      'refresh',
      'auth/supervisor-override',
      'me',
      'staff',
    ]);
    expect(routes).toContain('logout');
  });

  it('rejects a previously issued typeless access token', async () => {
    const token = await jwtService.signAsync({
      sub: 'legacy-access-user',
      email: 'legacy-access@example.com',
      tenant_id: 'legacy-tenant-id',
      role: UserRole.MANAGER,
    });
    const request: GuardRequest = {
      headers: { authorization: `Bearer ${token}` },
    };

    await expect(
      authGuard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(request.user).toBeUndefined();
  });

  it('rejects refresh and typeless tokens through the strict guard', async () => {
    const refreshToken = await jwtService.signAsync({
      sub: 'refresh-user',
      token_type: 'refresh',
    });
    const legacyToken = await jwtService.signAsync({ sub: 'legacy-user' });

    const refreshRequest: GuardRequest = {
      headers: { authorization: `Bearer ${refreshToken}` },
    };
    const legacyRequest: GuardRequest = {
      headers: { authorization: `Bearer ${legacyToken}` },
    };

    await expect(
      authGuard.canActivate(createContext(refreshRequest)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      authGuard.canActivate(createContext(legacyRequest)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('restores and deletes JWT environment values when module closure rejects', async () => {
    const closeError = new Error('module close failed');
    jest.spyOn(module, 'close').mockRejectedValueOnce(closeError);

    await expect(closeModuleAndRestoreJwtEnvironment()).rejects.toThrow(
      closeError,
    );

    for (const [key, value] of originalJwtEnvironment) {
      expect(process.env[key]).toBe(value);
      if (value === undefined) {
        expect(key in process.env).toBe(false);
      }
    }
  });
});
