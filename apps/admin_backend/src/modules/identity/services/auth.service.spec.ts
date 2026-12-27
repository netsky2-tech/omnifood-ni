import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  JwtService,
  type JwtSignOptions,
  type JwtVerifyOptions,
} from '@nestjs/jwt';
import { DataSource, type EntityManager } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { AuthService, DUMMY_PASSWORD_HASH } from './auth.service';
import { AuthAuditService, LoginAuditReason } from './auth-audit.service';
import { TENANT_CONTEXT_SET_CONFIG_SQL } from '../../../core/database/tenant-transaction';
import { User, UserRole } from '../entities/user.entity';
import { UserSession } from '../entities/user-session.entity';
import {
  IDENTITY_JWT_CONFIG,
  type IdentityJwtConfig,
} from '../config/identity-jwt.config';
import { JWT_TOKEN_TYPES } from '../security/jwt-token.types';
import * as refreshTokenVerifier from '../security/refresh-token-verifier';

const jwtConfig: IdentityJwtConfig = {
  secret: 'test-only-jwt-secret-with-at-least-thirty-two-bytes',
  issuer: 'omnifood-admin-test',
  audience: 'omnifood-pos-test',
  accessTokenTtlSeconds: 60 * 60,
  refreshTokenTtlSeconds: 7 * 24 * 60 * 60,
  clockToleranceSeconds: 5,
  algorithm: 'HS256',
};

const realJwtService = new JwtService();
const anyString = expect.any(String) as unknown as string;

const createRefreshJwt = (
  subject: string,
  overrides: Record<string, unknown> = {},
  options: {
    secret?: string;
    algorithm?: 'HS256' | 'HS384';
    issuer?: string;
    audience?: string;
    expiresIn?: number;
    jwtid?: string;
    includeJti?: boolean;
  } = {},
) =>
  realJwtService.signAsync(
    {
      sub: subject,
      token_type: JWT_TOKEN_TYPES.REFRESH,
      ...overrides,
    },
    {
      secret: options.secret ?? jwtConfig.secret,
      algorithm: options.algorithm ?? jwtConfig.algorithm,
      issuer: options.issuer ?? jwtConfig.issuer,
      audience: options.audience ?? jwtConfig.audience,
      ...(options.includeJti === false
        ? {}
        : { jwtid: options.jwtid ?? 'test-refresh-jti' }),
      ...(options.expiresIn === undefined
        ? {}
        : { expiresIn: options.expiresIn }),
    },
  );

const createSessionQb = () => ({
  delete: jest.fn().mockReturnThis(),
  update: jest.fn().mockReturnThis(),
  set: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  andWhere: jest.fn().mockReturnThis(),
  whereInIds: jest.fn().mockReturnThis(),
  execute: jest.fn().mockResolvedValue({ affected: 0 }),
});

const createMockSessionRepository = (
  sessionOverrides: Record<string, unknown> = {},
) => ({
  create: jest.fn((data: Record<string, unknown>) => ({ ...data })),
  save: jest.fn(async (data: Record<string, unknown>) => ({ ...data })),
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue({
    id: 'session-1',
    tenant_id: 'tenant-1',
    user_id: 'refresh-user',
    family_id: 'family-active',
    hashed_refresh_token: 'active-hash',
    expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    revoked_at: null,
    last_used_at: new Date(),
    ...sessionOverrides,
  }),
  createQueryBuilder: jest.fn(() => createSessionQb()),
});

const createLockedRepository = (overrides: Record<string, unknown>) => ({
  findOne: jest.fn().mockResolvedValue({
    id: 'refresh-user',
    email: 'refresh@omnifood.ni',
    tenant_id: 'tenant-1',
    role: UserRole.MANAGER,
    is_active: true,
    security_version: 1,
    hashed_refresh_token: 'active-hash',
    refresh_token_family_id: 'family-active',
    refresh_token_revoked_at: null,
    ...overrides,
  }),
  update: jest.fn().mockResolvedValue({ affected: 1 }),
});

type TransactionCallback = (manager: EntityManager) => unknown;

describe('AuthService', () => {
  let service: AuthService;
  let mockAuthAudit: {
    recordLoginSuccess: jest.Mock;
    recordRefreshSuccess: jest.Mock;
    recordAuthFailure: jest.Mock;
  };
  let mockUserRepository: {
    createQueryBuilder: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
  };
  let mockUserSessionRepository: ReturnType<typeof createMockSessionRepository>;
  let mockJwtService: {
    signAsync: jest.Mock;
    verifyAsync: jest.Mock;
  };
  let mockDataSource: {
    transaction: jest.Mock<unknown, [TransactionCallback]>;
    query: jest.Mock;
  };
  const useLockedRepository = (
    repository: ReturnType<typeof createLockedRepository>,
    sessionRepository: ReturnType<
      typeof createMockSessionRepository
    > = mockUserSessionRepository,
  ) =>
    mockDataSource.transaction.mockImplementation((callback) =>
      callback({
        // `query` accepts the tenant-context set_config binding issued at
        // the start of every tenant transaction.
        query: jest.fn().mockResolvedValue(undefined),
        getRepository: jest.fn((entity: unknown) =>
          entity === UserSession ? sessionRepository : repository,
        ),
      } as unknown as EntityManager),
    );

  // Issue #556 stage 12d: the slug path is THE path. Every login/refresh
  // resolves the tenant by slug on the global tenants table before the
  // bound transaction opens.
  const useResolvedTenant = (tenant: Record<string, unknown> = {}) =>
    mockDataSource.query.mockResolvedValue([
      { id: 'tenant-1', slug: 'mi-negocio', is_active: true, ...tenant },
    ]);

  beforeEach(async () => {
    mockAuthAudit = {
      recordLoginSuccess: jest.fn(async () => undefined),
      recordRefreshSuccess: jest.fn(async () => undefined),
      recordAuthFailure: jest.fn(async () => undefined),
    };
    mockUserRepository = {
      createQueryBuilder: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
    };
    mockUserSessionRepository = createMockSessionRepository();
    mockJwtService = {
      signAsync: jest.fn(),
      verifyAsync: jest.fn(),
    };
    mockDataSource = {
      transaction: jest.fn<unknown, [TransactionCallback]>(),
      query: jest.fn(),
    };
    // Default transaction fake: hands back a manager whose repository for
    // User is the same mock the pooled token provides, so existing behavior
    // assertions keep working unchanged. `query` accepts the tenant-context
    // set_config binding issued at the start of every tenant transaction.
    mockDataSource.transaction.mockImplementation((callback) =>
      callback({
        query: jest.fn().mockResolvedValue(undefined),
        getRepository: jest.fn((entity: unknown) =>
          entity === UserSession
            ? mockUserSessionRepository
            : mockUserRepository,
        ),
      } as unknown as EntityManager),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: AuthAuditService,
          useValue: mockAuthAudit,
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: JwtService,
          useValue: mockJwtService,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
        {
          provide: IDENTITY_JWT_CONFIG,
          useValue: jwtConfig,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns staff sync payload with security profile but no top-level credential fields', async () => {
    const getMany = jest.fn().mockResolvedValue([
      {
        id: 'u-1',
        name: 'Cashier One',
        role: UserRole.CASHIER,
        is_active: true,
        email: 'cashier@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'u-1',
          pin_hash: '$2b$10$hash',
          totp_secret_seed: 'seed-1',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
    ]);

    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getStaffForSync('tenant-1', UserRole.OWNER);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'u-1',
      role: UserRole.CASHIER,
      permissions: [],
      security_profile: {
        user_id: 'u-1',
        pin_hash: '$2b$10$hash',
        totp_secret_seed: 'seed-1',
        is_totp_enabled: true,
        is_pin_enabled: true,
      },
    });
    expect((result[0] as Record<string, unknown>).pin_hash).toBeUndefined();
  });

  it('hides security secrets when requester role is not privileged', async () => {
    const getMany = jest.fn().mockResolvedValue([
      {
        id: 'u-2',
        name: 'Waiter Two',
        role: UserRole.WAITER,
        is_active: true,
        email: 'waiter@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'u-2',
          pin_hash: '$2b$10$secret',
          totp_secret_seed: 'seed-secret',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
    ]);

    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = (await service.getStaffForSync(
      'tenant-1',
      UserRole.CASHIER,
    )) as unknown as Array<{
      security_profile: Record<string, unknown> | null;
    }>;

    expect(qb.addSelect).not.toHaveBeenCalledWith('security_profile.pin_hash');
    expect(result[0].security_profile).toMatchObject({
      user_id: 'u-2',
      pin_hash: null,
      totp_secret_seed: null,
      is_totp_enabled: true,
      is_pin_enabled: true,
    });
    expect(result[0]).toMatchObject({
      permissions: [],
    });
  });

  it('returns scoped sensitive profiles for offline continuity sync', async () => {
    const getMany = jest.fn().mockResolvedValue([
      {
        id: 'cashier-1',
        name: 'Cashier One',
        role: UserRole.CASHIER,
        is_active: true,
        email: 'cashier@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'cashier-1',
          pin_hash: '$2b$10$cashier',
          totp_secret_seed: 'seed-cashier',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
      {
        id: 'supervisor-1',
        name: 'Supervisor One',
        role: UserRole.MANAGER,
        is_active: true,
        email: 'manager@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'supervisor-1',
          pin_hash: '$2b$10$manager',
          totp_secret_seed: 'seed-manager',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
    ]);

    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getStaffForSync(
      'tenant-1',
      UserRole.CASHIER,
      'cashier-1',
      'pos-auth-continuity',
    );
    const scopedResult = result as unknown as {
      staff: Array<{ security_profile: Record<string, unknown> | null }>;
    };

    expect(scopedResult.staff).toHaveLength(2);
    expect(scopedResult.staff[0].security_profile).toMatchObject({
      user_id: 'cashier-1',
      pin_hash: '$2b$10$cashier',
      totp_secret_seed: null,
    });
    expect(scopedResult.staff[1].security_profile).toMatchObject({
      user_id: 'supervisor-1',
      pin_hash: '$2b$10$manager',
      totp_secret_seed: 'seed-manager',
    });
    expect(scopedResult.staff[1]).toMatchObject({
      permissions: expect.arrayContaining(['inventory.boh.shell']),
    });
  });

  it('keeps security_profile secrets masked for invalid requester role values', async () => {
    const getMany = jest.fn().mockResolvedValue([
      {
        id: 'u-3',
        name: 'Waiter Three',
        role: UserRole.WAITER,
        is_active: true,
        email: 'waiter3@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'u-3',
          pin_hash: '$2b$10$secret',
          totp_secret_seed: 'seed-secret',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
    ]);

    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = (await service.getStaffForSync(
      'tenant-1',
      'SUPERVISOR',
    )) as unknown as Array<{
      security_profile: Record<string, unknown> | null;
    }>;

    expect(qb.addSelect).not.toHaveBeenCalledWith('security_profile.pin_hash');
    expect(result[0].security_profile).toMatchObject({
      user_id: 'u-3',
      pin_hash: null,
      totp_secret_seed: null,
      is_totp_enabled: true,
      is_pin_enabled: true,
      scope: 'masked',
    });
  });

  it('does not enable continuity scope for unknown scope values', async () => {
    const getMany = jest.fn().mockResolvedValue([
      {
        id: 'u-4',
        name: 'Cashier Four',
        role: UserRole.CASHIER,
        is_active: true,
        email: 'cashier4@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'u-4',
          pin_hash: '$2b$10$secret',
          totp_secret_seed: 'seed-secret',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
    ]);

    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = (await service.getStaffForSync(
      'tenant-1',
      UserRole.CASHIER,
      'u-4',
      'all-users',
    )) as unknown as Array<{
      security_profile: Record<string, unknown> | null;
    }>;

    expect(qb.addSelect).not.toHaveBeenCalledWith('security_profile.pin_hash');
    expect(result[0].security_profile).toMatchObject({
      pin_hash: null,
      totp_secret_seed: null,
      scope: 'masked',
    });
  });

  it('masks peer cashier secrets during continuity scope while preserving self and authorizer data', async () => {
    const getMany = jest.fn().mockResolvedValue([
      {
        id: 'cashier-self',
        name: 'Cashier Self',
        role: UserRole.CASHIER,
        is_active: true,
        email: 'self@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'cashier-self',
          pin_hash: '$2b$10$self',
          totp_secret_seed: 'seed-self',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
      {
        id: 'cashier-peer',
        name: 'Cashier Peer',
        role: UserRole.CASHIER,
        is_active: true,
        email: 'peer@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'cashier-peer',
          pin_hash: '$2b$10$peer',
          totp_secret_seed: 'seed-peer',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
      {
        id: 'manager-1',
        name: 'Manager One',
        role: UserRole.MANAGER,
        is_active: true,
        email: 'manager@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: {
          user_id: 'manager-1',
          pin_hash: '$2b$10$manager',
          totp_secret_seed: 'seed-manager',
          is_totp_enabled: true,
          is_pin_enabled: true,
        },
      },
    ]);

    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getStaffForSync(
      'tenant-1',
      UserRole.CASHIER,
      'cashier-self',
      'pos-auth-continuity',
    );
    const scopedResult = result as unknown as {
      staff: Array<{ security_profile: Record<string, unknown> | null }>;
    };

    expect(scopedResult.staff).toHaveLength(3);
    expect(scopedResult.staff[0].security_profile).toMatchObject({
      pin_hash: '$2b$10$self',
      totp_secret_seed: null,
      scope: 'self',
    });
    expect(scopedResult.staff[1].security_profile).toMatchObject({
      pin_hash: null,
      totp_secret_seed: null,
      scope: 'masked',
    });
    expect(scopedResult.staff[2].security_profile).toMatchObject({
      pin_hash: '$2b$10$manager',
      totp_secret_seed: 'seed-manager',
      scope: 'authorizer',
    });
  });

  it('returns continuity wrapper with metadata when pos-auth-continuity scope is requested', async () => {
    const staffRows = [
      {
        id: 'cashier-1',
        name: 'Cashier One',
        role: UserRole.CASHIER,
        is_active: true,
        email: 'cashier@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: null,
      },
    ];

    const getMany = jest.fn().mockResolvedValue(staffRows);
    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = (await service.getStaffForSync(
      'tenant-1',
      UserRole.CASHIER,
      'cashier-1',
      'pos-auth-continuity',
    )) as {
      staff: Array<{ id: string; name: string }>;
      metadata: { snapshot_timestamp: string };
    };

    expect(result.staff).toMatchObject([
      {
        id: 'cashier-1',
        name: 'Cashier One',
      },
    ]);
    expect(typeof result.metadata.snapshot_timestamp).toBe('string');
  });

  it('returns raw staff array when continuity scope is not requested', async () => {
    const staffRows = [
      {
        id: 'cashier-2',
        name: 'Cashier Two',
        role: UserRole.CASHIER,
        is_active: true,
        email: 'cashier2@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: null,
      },
    ];

    const getMany = jest.fn().mockResolvedValue(staffRows);
    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = await service.getStaffForSync('tenant-1', UserRole.CASHIER);

    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(1);
    expect((result as Array<{ id: string }>)[0].id).toBe('cashier-2');
  });

  it('returns null security_profile when user has no profile relation', async () => {
    const getMany = jest.fn().mockResolvedValue([
      {
        id: 'u-5',
        name: 'No Profile User',
        role: UserRole.CASHIER,
        is_active: true,
        email: 'noprof@omnifood.ni',
        tenant_id: 'tenant-1',
        security_profile: null,
      },
    ]);

    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany,
    };
    mockUserRepository.createQueryBuilder.mockReturnValue(qb);

    const result = (await service.getStaffForSync(
      'tenant-1',
      UserRole.MANAGER,
    )) as unknown as Array<{
      security_profile: Record<string, unknown> | null;
    }>;

    expect(result[0].security_profile).toBeNull();
  });

  it('logs in successfully with valid credentials and persists refresh hash', async () => {
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'cashier@omnifood.ni',
      name: 'Cashier',
      password_hash: 'stored-hash',
      role: UserRole.CASHIER,
      tenant_id: 'tenant-1',
      is_active: true,
    });
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
    jest.spyOn(bcrypt, 'hash').mockResolvedValue('hashed-refresh' as never);
    mockJwtService.signAsync
      .mockResolvedValueOnce('access-token')
      .mockResolvedValueOnce('refresh-token');

    const result = await service.login(
      'cashier@omnifood.ni',
      'Password123!',
      'mi-negocio',
    );

    expect(result.access_token).toBe('access-token');
    expect(result.refresh_token).toBe('refresh-token');
    expect(result.user).toMatchObject({
      id: 'user-1',
      role: UserRole.CASHIER,
      tenant_id: 'tenant-1',
    });
    expect(mockUserSessionRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: 'tenant-1',
        user_id: 'user-1',
        hashed_refresh_token: 'hashed-refresh',
      }),
    );
    expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
      1,
      {
        sub: 'user-1',
        email: 'cashier@omnifood.ni',
        tenant_id: 'tenant-1',
        role: UserRole.CASHIER,
        is_active: true,
        token_type: JWT_TOKEN_TYPES.ACCESS,
        security_version: 1,
      },
      {
        expiresIn: 60 * 60,
        algorithm: 'HS256',
        issuer: 'omnifood-admin-test',
        audience: 'omnifood-pos-test',
      },
    );
    expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        sub: 'user-1',
        email: 'cashier@omnifood.ni',
        tenant_id: 'tenant-1',
        role: UserRole.CASHIER,
        is_active: true,
        token_type: JWT_TOKEN_TYPES.REFRESH,
      }),
      {
        expiresIn: 7 * 24 * 60 * 60,
        algorithm: 'HS256',
        issuer: 'omnifood-admin-test',
        audience: 'omnifood-pos-test',
        jwtid: anyString,
      },
    );
  });

  it('transparently re-hashes a legacy low-cost digest on successful login (S1)', async () => {
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'cashier@omnifood.ni',
      name: 'Cashier',
      password_hash: bcrypt.hashSync('Password123!', 4),
      role: UserRole.CASHIER,
      tenant_id: 'tenant-1',
      is_active: true,
    });
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
    const hashSpy = jest
      .spyOn(bcrypt, 'hash')
      .mockResolvedValue('upgraded-password-hash' as never);
    mockJwtService.signAsync
      .mockResolvedValueOnce('access-token')
      .mockResolvedValueOnce('refresh-token');

    await service.login('cashier@omnifood.ni', 'Password123!', 'mi-negocio');

    expect(hashSpy).toHaveBeenCalledWith('Password123!', 12);
    expect(mockUserRepository.update).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ password_hash: 'upgraded-password-hash' }),
    );
    hashSpy.mockRestore();
  });

  it('does not re-hash a digest already at the hardened cost (S1)', async () => {
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'cashier@omnifood.ni',
      name: 'Cashier',
      password_hash: 'stored-hash',
      role: UserRole.CASHIER,
      tenant_id: 'tenant-1',
      is_active: true,
    });
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
    jest.spyOn(bcrypt, 'getRounds').mockReturnValue(12);
    const hashSpy = jest
      .spyOn(bcrypt, 'hash')
      .mockResolvedValue('refresh-or-noise' as never);
    mockJwtService.signAsync
      .mockResolvedValueOnce('access-token')
      .mockResolvedValueOnce('refresh-token');

    await service.login('cashier@omnifood.ni', 'Password123!', 'mi-negocio');

    expect(hashSpy).not.toHaveBeenCalledWith('Password123!', 12);
    hashSpy.mockRestore();
  });
  it('routes login refresh persistence through the canonical verifier', async () => {
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'verifier-login-user',
      email: 'verifier-login@omnifood.ni',
      name: 'Verifier Login',
      password_hash: 'stored-password-hash',
      role: UserRole.CASHIER,
      tenant_id: 'tenant-1',
      is_active: true,
      security_version: 3,
    });
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
    const hash = jest
      .spyOn(refreshTokenVerifier, 'hashRefreshTokenVerifier')
      .mockResolvedValue('canonical-refresh-verifier');
    mockJwtService.signAsync
      .mockResolvedValueOnce('access-token')
      .mockResolvedValueOnce('login-refresh-token');

    await service.login(
      'verifier-login@omnifood.ni',
      'Password123!',
      'mi-negocio',
    );

    expect(hash).toHaveBeenCalledWith('login-refresh-token');
    expect(mockUserSessionRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'verifier-login-user',
        hashed_refresh_token: 'canonical-refresh-verifier',
      }),
    );
  });

  it('rejects inactive login with a generic error', async () => {
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-2',
      email: 'waiter@omnifood.ni',
      password_hash: 'stored-hash',
      role: UserRole.WAITER,
      tenant_id: 'tenant-1',
      is_active: false,
    });
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);

    await expect(
      service.login('waiter@omnifood.ni', 'password', 'mi-negocio'),
    ).rejects.toThrow('Credenciales inválidas');
  });

  const useRealJwtVerification = () => {
    mockJwtService.verifyAsync.mockImplementation(
      (token: string, options?: JwtVerifyOptions) =>
        realJwtService.verifyAsync<Record<string, unknown>>(token, options),
    );
  };

  const useRealJwtSigning = () => {
    const sign = (payload: Record<string, unknown>, options?: JwtSignOptions) =>
      realJwtService.signAsync(payload, {
        ...options,
        secret: jwtConfig.secret,
      });
    mockJwtService.signAsync.mockImplementation(sign);
  };

  it('issues distinct registered refresh jti values in the same second without changing access claims', async () => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-07-16T12:00:00.000Z'));
    try {
      useRealJwtSigning();

      const first = await service.getTokens(
        'same-second-user',
        'same-second@omnifood.ni',
        'tenant-1',
        UserRole.MANAGER,
        true,
        9,
        'family-same-second',
      );
      const second = await service.getTokens(
        'same-second-user',
        'same-second@omnifood.ni',
        'tenant-1',
        UserRole.MANAGER,
        true,
        9,
        'family-same-second',
      );

      const firstRefresh = await realJwtService.verifyAsync<
        Record<string, unknown>
      >(first.refresh_token, {
        secret: jwtConfig.secret,
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
      });
      const secondRefresh = await realJwtService.verifyAsync<
        Record<string, unknown>
      >(second.refresh_token, {
        secret: jwtConfig.secret,
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
      });
      const access = await realJwtService.verifyAsync<Record<string, unknown>>(
        first.access_token,
        {
          secret: jwtConfig.secret,
          issuer: jwtConfig.issuer,
          audience: jwtConfig.audience,
        },
      );

      expect(first.refresh_token).not.toBe(second.refresh_token);
      expect(firstRefresh.jti).toEqual(expect.any(String));
      expect(firstRefresh.jti).not.toBe('');
      expect(firstRefresh.jti).not.toBe(secondRefresh.jti);
      expect(access).toMatchObject({
        token_type: JWT_TOKEN_TYPES.ACCESS,
        security_version: 9,
        iss: jwtConfig.issuer,
        aud: jwtConfig.audience,
      });
      expect(access.jti).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['empty', () => createRefreshJwt('user-3', {}, { jwtid: '' })],
    ['whitespace', () => createRefreshJwt('user-3', {}, { jwtid: '   ' })],
    [
      'non-string',
      () =>
        realJwtService.signAsync(
          { sub: 'user-3', token_type: JWT_TOKEN_TYPES.REFRESH, jti: 4 },
          {
            secret: jwtConfig.secret,
            algorithm: jwtConfig.algorithm,
            issuer: jwtConfig.issuer,
            audience: jwtConfig.audience,
          },
        ),
    ],
  ])(
    'rejects %s refresh jti before repository, bcrypt, signing, or persistence',
    async (_caseName, createToken) => {
      useRealJwtVerification();
      const compare = jest.spyOn(bcrypt, 'compare');
      const token = await createToken();

      await expect(service.refreshTokens('user-3', token)).rejects.toThrow(
        'Acceso denegado',
      );

      expect(mockUserRepository.findOne).not.toHaveBeenCalled();
      expect(compare).not.toHaveBeenCalled();
      expect(mockJwtService.signAsync).not.toHaveBeenCalled();
      expect(mockUserRepository.update).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['malformed token', () => Promise.resolve('not-a-jwt')],
    [
      'invalid signature',
      () => createRefreshJwt('user-3', {}, { secret: 'different-test-secret' }),
    ],
    [
      'expired token beyond the configured clock tolerance',
      () => createRefreshJwt('user-3', {}, { expiresIn: -6 }),
    ],
    [
      'wrong issuer',
      () => createRefreshJwt('user-3', {}, { issuer: 'other-issuer' }),
    ],
    [
      'wrong audience',
      () => createRefreshJwt('user-3', {}, { audience: 'other-audience' }),
    ],
    [
      'non-HS256 algorithm',
      () => createRefreshJwt('user-3', {}, { algorithm: 'HS384' }),
    ],
  ])(
    'rejects %s before repository, bcrypt, signing, or persistence',
    async (_caseName, createToken) => {
      useRealJwtVerification();
      const compare = jest.spyOn(bcrypt, 'compare');
      const token = await createToken();

      await expect(service.refreshTokens('user-3', token)).rejects.toThrow(
        'Acceso denegado',
      );

      expect(mockJwtService.verifyAsync).toHaveBeenCalledWith(
        token,
        expect.objectContaining({
          secret: jwtConfig.secret,
          algorithms: ['HS256'],
          issuer: jwtConfig.issuer,
          audience: jwtConfig.audience,
          clockTolerance: jwtConfig.clockToleranceSeconds,
        }),
      );
      expect(mockUserRepository.findOne).not.toHaveBeenCalled();
      expect(compare).not.toHaveBeenCalled();
      expect(mockJwtService.signAsync).not.toHaveBeenCalled();
      expect(mockUserRepository.update).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      'access type',
      () => createRefreshJwt('user-3', { token_type: JWT_TOKEN_TYPES.ACCESS }),
    ],
    ['typeless', () => createRefreshJwt('user-3', { token_type: undefined })],
    ['empty subject', () => createRefreshJwt('')],
    ['mismatched subject', () => createRefreshJwt('other-user')],
  ])(
    'rejects %s refresh payload before repository, bcrypt, signing, or persistence',
    async (_caseName, createToken) => {
      useRealJwtVerification();
      const compare = jest.spyOn(bcrypt, 'compare');
      const token = await createToken();

      await expect(service.refreshTokens('user-3', token)).rejects.toThrow(
        'Acceso denegado',
      );

      expect(mockJwtService.verifyAsync).toHaveBeenCalledWith(
        token,
        expect.objectContaining({ secret: jwtConfig.secret }),
      );
      expect(mockUserRepository.findOne).not.toHaveBeenCalled();
      expect(compare).not.toHaveBeenCalled();
      expect(mockJwtService.signAsync).not.toHaveBeenCalled();
      expect(mockUserRepository.update).not.toHaveBeenCalled();
    },
  );

  it('refreshes tokens when a verified refresh JWT subject and refresh hash match', async () => {
    useRealJwtVerification();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-3',
      email: 'manager@omnifood.ni',
      tenant_id: 'tenant-1',
      role: UserRole.MANAGER,
      is_active: true,
    });
    mockUserSessionRepository.findOne.mockResolvedValue({
      id: 'session-3',
      tenant_id: 'tenant-1',
      user_id: 'user-3',
      family_id: 'family-3',
      hashed_refresh_token: 'stored-refresh',
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      revoked_at: null,
    });
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
    jest.spyOn(bcrypt, 'hash').mockResolvedValue('new-hash' as never);
    mockJwtService.signAsync
      .mockResolvedValueOnce('new-access')
      .mockResolvedValueOnce('new-refresh');

    const refreshToken = await createRefreshJwt('user-3', {
      refresh_token_family_id: 'family-3',
    });
    useResolvedTenant();
    const tokens = await service.refreshTokens(
      'user-3',
      refreshToken,
      'mi-negocio',
    );

    expect(tokens).toMatchObject({
      access_token: 'new-access',
      refresh_token: 'new-refresh',
    });
    expect(mockUserSessionRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'user-3',
        family_id: 'family-3',
        hashed_refresh_token: 'new-hash',
      }),
    );
  });

  it('routes modern rotation comparison and successor persistence through the canonical verifier', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    const lockedRepository = createLockedRepository({ id: 'modern-user' });
    const sessionRepository = createMockSessionRepository({
      user_id: 'modern-user',
      family_id: 'family-active',
      hashed_refresh_token: 'active-hash',
    });
    useLockedRepository(lockedRepository, sessionRepository);
    const compare = jest
      .spyOn(refreshTokenVerifier, 'compareRefreshTokenVerifier')
      .mockResolvedValue(true);
    const hash = jest
      .spyOn(refreshTokenVerifier, 'hashRefreshTokenVerifier')
      .mockResolvedValue('modern-successor-verifier');
    mockJwtService.signAsync
      .mockResolvedValueOnce('modern-access-token')
      .mockResolvedValueOnce('modern-successor-token');
    const refreshToken = await createRefreshJwt('modern-user', {
      refresh_token_family_id: 'family-active',
    });

    await expect(
      service.refreshTokens('modern-user', refreshToken, 'mi-negocio'),
    ).resolves.toEqual({
      access_token: 'modern-access-token',
      refresh_token: 'modern-successor-token',
    });

    expect(compare).toHaveBeenCalledWith(refreshToken, 'active-hash');
    expect(hash).toHaveBeenCalledWith('modern-successor-token');
    expect(sessionRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'modern-user',
        hashed_refresh_token: 'modern-successor-verifier',
      }),
    );
  });

  it('migrates a matching pre-jti bearer into the stable persisted refresh family', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    const lockedRepository = createLockedRepository({
      id: 'legacy-user',
      security_version: 8,
    });
    const sessionRepository = createMockSessionRepository({
      user_id: 'legacy-user',
      family_id: 'family-active',
      hashed_refresh_token: 'legacy-hash',
    });
    useLockedRepository(lockedRepository, sessionRepository);
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
    jest.spyOn(bcrypt, 'hash').mockResolvedValue('upgraded-hash' as never);
    mockJwtService.signAsync
      .mockResolvedValueOnce('upgraded-access')
      .mockResolvedValueOnce('upgraded-refresh');

    await expect(
      service.refreshTokens(
        'legacy-user',
        await createRefreshJwt(
          'legacy-user',
          { refresh_token_family_id: 'family-active' },
          { includeJti: false },
        ),
        'mi-negocio',
      ),
    ).resolves.toEqual({
      access_token: 'upgraded-access',
      refresh_token: 'upgraded-refresh',
    });
    expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ security_version: 8 }),
      expect.any(Object),
    );
    const refreshClaims = (
      Reflect.get(mockJwtService.signAsync.mock, 'calls') as [
        unknown,
        [{ refresh_token_family_id: string }],
      ]
    )[1][0];
    const saved = (
      Reflect.get(sessionRepository.save.mock, 'calls') as [
        [{ family_id: string }],
      ]
    )[0][0];
    expect(refreshClaims.refresh_token_family_id).toBe(saved.family_id);
    expect(saved.family_id).toBe('family-active');
  });

  it('routes pre-jti bridge comparison and successor persistence through the canonical verifier', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    const lockedRepository = createLockedRepository({
      id: 'legacy-verifier-user',
    });
    const sessionRepository = createMockSessionRepository({
      user_id: 'legacy-verifier-user',
      family_id: 'family-active',
      hashed_refresh_token: 'active-hash',
    });
    useLockedRepository(lockedRepository, sessionRepository);
    const compare = jest
      .spyOn(refreshTokenVerifier, 'compareRefreshTokenVerifier')
      .mockResolvedValue(true);
    const hash = jest
      .spyOn(refreshTokenVerifier, 'hashRefreshTokenVerifier')
      .mockResolvedValue('legacy-successor-verifier');
    mockJwtService.signAsync
      .mockResolvedValueOnce('legacy-access-token')
      .mockResolvedValueOnce('legacy-successor-token');
    const refreshToken = await createRefreshJwt(
      'legacy-verifier-user',
      { refresh_token_family_id: 'family-active' },
      { includeJti: false },
    );

    await service.refreshTokens(
      'legacy-verifier-user',
      refreshToken,
      'mi-negocio',
    );

    expect(compare).toHaveBeenCalledWith(refreshToken, 'active-hash');
    expect(hash).toHaveBeenCalledWith('legacy-successor-token');
  });

  it('rejects a family-less pre-jti token without rotating an active stored family', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    const lockedRepository = createLockedRepository({ id: 'isolated-user' });
    useLockedRepository(lockedRepository);
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);

    await expect(
      service.refreshTokens(
        'isolated-user',
        await createRefreshJwt('isolated-user', {}, { includeJti: false }),
        'mi-negocio',
      ),
    ).rejects.toThrow('Acceso denegado');

    expect(lockedRepository.update).not.toHaveBeenCalled();
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
    const activeUser = (await lockedRepository.findOne()) as {
      refresh_token_family_id: string;
    };
    expect(activeUser.refresh_token_family_id).toBe('family-active');
  });

  it('does not rotate a hash match when its signed family is foreign', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    const lockedRepository = createLockedRepository({ id: 'bound-user' });
    const sessionRepository = createMockSessionRepository();
    // Foreign family_id lookup returns no matching session row.
    sessionRepository.findOne.mockResolvedValue(null);
    useLockedRepository(lockedRepository, sessionRepository);
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);

    await expect(
      service.refreshTokens(
        'bound-user',
        await createRefreshJwt('bound-user', {
          refresh_token_family_id: 'family-foreign',
        }),
        'mi-negocio',
      ),
    ).rejects.toThrow('Acceso denegado');

    expect(sessionRepository.save).not.toHaveBeenCalled();
    expect(lockedRepository.update).not.toHaveBeenCalled();
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
  });

  it('serializes one pre-jti winner and revokes its replaying loser', async () => {
    useRealJwtVerification();
    useRealJwtSigning();
    useResolvedTenant();
    let committed = false;
    const consumed = await createRefreshJwt(
      'retry-user',
      { refresh_token_family_id: 'family-active' },
      { includeJti: false },
    );
    const lockedRepository = createLockedRepository({
      id: 'retry-user',
      security_version: 7,
    });
    let sessionState: Record<string, unknown> = {
      id: 'session-retry',
      tenant_id: 'tenant-1',
      user_id: 'retry-user',
      family_id: 'family-active',
      hashed_refresh_token:
        await refreshTokenVerifier.hashRefreshTokenVerifier(consumed),
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      revoked_at: null,
    };
    const sessionRepository = createMockSessionRepository();
    sessionRepository.findOne.mockImplementation(() =>
      Promise.resolve({ ...sessionState }),
    );
    mockDataSource.transaction.mockImplementation(async (callback) => {
      const before = { ...sessionState };
      let staged = { ...sessionState };
      sessionRepository.save.mockImplementation((entity) => {
        staged = { ...staged, ...entity };
        return Promise.resolve(staged);
      });
      try {
        const outcome = await callback({
          query: jest.fn().mockResolvedValue(undefined),
          getRepository: jest.fn((entity: unknown) =>
            entity === UserSession ? sessionRepository : lockedRepository,
          ),
        } as unknown as EntityManager);
        sessionState = staged;
        committed = true;
        return outcome;
      } catch (error: unknown) {
        sessionState = before;
        throw error;
      }
    });
    await service.refreshTokens('retry-user', consumed, 'mi-negocio');
    expect(sessionRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ security_version: 7 }),
      expect.any(Object),
    );
    committed = false;
    await expect(
      service.refreshTokens('retry-user', consumed, 'mi-negocio'),
    ).rejects.toThrow('Acceso denegado');
    expect(committed).toBe(true);
    expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ refresh_token_family_id: 'family-active' }),
      expect.objectContaining({ jwtid: anyString }),
    );
    expect(sessionState.revoked_at).toBeInstanceOf(Date);
  });

  it('rejects refresh when no stored refresh hash exists', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-4',
      email: 'owner@omnifood.ni',
      tenant_id: 'tenant-1',
      role: UserRole.OWNER,
      is_active: true,
      hashed_refresh_token: null,
    });

    const compare = jest.spyOn(bcrypt, 'compare');
    const refreshToken = await createRefreshJwt('user-4');

    await expect(
      service.refreshTokens('user-4', refreshToken, 'mi-negocio'),
    ).rejects.toThrow('Acceso denegado');

    expect(mockJwtService.verifyAsync).toHaveBeenCalledWith(
      refreshToken,
      expect.objectContaining({ secret: jwtConfig.secret }),
    );
    expect(mockUserRepository.findOne).toHaveBeenCalled();
    expect(compare).not.toHaveBeenCalled();
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
    expect(mockUserRepository.update).not.toHaveBeenCalled();
  });

  it('rejects inactive users before comparing, signing, or rotating refresh tokens', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'inactive-user',
      email: 'inactive@omnifood.ni',
      tenant_id: 'tenant-1',
      role: UserRole.CASHIER,
      is_active: false,
      hashed_refresh_token: 'stored-refresh',
    });
    const compare = jest.spyOn(bcrypt, 'compare');

    const refreshToken = await createRefreshJwt('inactive-user');

    await expect(
      service.refreshTokens('inactive-user', refreshToken, 'mi-negocio'),
    ).rejects.toThrow('Acceso denegado');

    expect(mockJwtService.verifyAsync).toHaveBeenCalledWith(
      refreshToken,
      expect.objectContaining({ secret: jwtConfig.secret }),
    );
    expect(mockUserRepository.findOne).toHaveBeenCalled();
    expect(compare).not.toHaveBeenCalled();
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
    expect(mockUserRepository.update).not.toHaveBeenCalled();
  });

  it('writes an anchored REFRESH_FAILURE when the refresh session is rejected (audit remediation S4, finding 4-1)', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'inactive-user',
      email: 'inactive@omnifood.ni',
      tenant_id: 'tenant-1',
      role: UserRole.CASHIER,
      is_active: false,
      hashed_refresh_token: 'stored-refresh',
    });

    const refreshToken = await createRefreshJwt('inactive-user');

    await expect(
      service.refreshTokens('inactive-user', refreshToken, 'mi-negocio'),
    ).rejects.toThrow('Acceso denegado');

    expect(mockAuthAudit.recordAuthFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'REFRESH_FAILURE',
        tenantId: 'tenant-1',
        userId: 'inactive-user',
        reason: LoginAuditReason.INACTIVE_USER,
      }),
    );
    // The generic rejection contract (issue #556) is untouched.
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
    expect(mockUserRepository.update).not.toHaveBeenCalled();
  });

  it('rejects a verified refresh token with a mismatched hash without an oracle or downstream update', async () => {
    useRealJwtVerification();
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'user-5',
      email: 'manager@omnifood.ni',
      tenant_id: 'tenant-1',
      role: UserRole.MANAGER,
      is_active: true,
    });
    mockUserSessionRepository.findOne.mockResolvedValue({
      id: 'session-5',
      tenant_id: 'tenant-1',
      user_id: 'user-5',
      family_id: 'family-5',
      hashed_refresh_token: 'stored-refresh',
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      revoked_at: null,
    });
    const compare = jest
      .spyOn(refreshTokenVerifier, 'compareRefreshTokenVerifier')
      .mockResolvedValue(false);
    const refreshToken = await createRefreshJwt('user-5', {
      refresh_token_family_id: 'family-5',
    });

    await expect(
      service.refreshTokens('user-5', refreshToken, 'mi-negocio'),
    ).rejects.toThrow('Acceso denegado');

    expect(mockJwtService.verifyAsync).toHaveBeenCalledWith(
      refreshToken,
      expect.objectContaining({ secret: jwtConfig.secret }),
    );
    expect(mockUserRepository.findOne).toHaveBeenCalled();
    expect(compare).toHaveBeenCalledWith(refreshToken, 'stored-refresh');
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
    expect(mockUserRepository.update).not.toHaveBeenCalled();
  });

  it('rejects inactive users before issuing login tokens', async () => {
    useResolvedTenant();
    mockUserRepository.findOne.mockResolvedValue({
      id: 'inactive-user',
      email: 'inactive@omnifood.ni',
      password_hash: 'stored-hash',
      role: UserRole.CASHIER,
      tenant_id: 'tenant-1',
      is_active: false,
    });

    await expect(
      service.login('inactive@omnifood.ni', 'Password123!', 'mi-negocio'),
    ).rejects.toThrow('Credenciales inválidas');
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
  });

  describe('getMe', () => {
    it('returns user and mapped tenant data when tenant row is valid', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-1',
        name: 'Jane Doe',
        email: 'jane@example.com',
        role: UserRole.MANAGER,
        tenant_id: 'tenant-123',
        is_active: true,
      });
      mockDataSource.query.mockResolvedValue([
        {
          id: 'tenant-123',
          name: 'Central Kitchen',
          slug: 'central-kitchen-provisioned',
          ruc: 'J0310000000000',
          is_active: true,
        },
      ]);

      const result = await service.getMe('user-1', 'tenant-123');
      expect(result.user).toEqual({
        id: 'user-1',
        name: 'Jane Doe',
        email: 'jane@example.com',
        role: UserRole.MANAGER,
        tenant_id: 'tenant-123',
        active: true,
        permissions: expect.any(Array),
      });
      expect(result.tenant).toEqual({
        id: 'tenant-123',
        name: 'Central Kitchen',
        // Issue #556 slice 11: the persisted provisioning slug.
        slug: 'central-kitchen-provisioned',
        ruc: 'J0310000000000',
        active: true,
      });
    });

    it('returns tenant as null when tenant query returns empty or malformed rows', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-1',
        name: 'Jane Doe',
        email: 'jane@example.com',
        role: UserRole.MANAGER,
        tenant_id: 'tenant-123',
        is_active: true,
      });
      mockDataSource.query.mockResolvedValue([]);

      const result = await service.getMe('user-1', 'tenant-123');
      expect(result.tenant).toBeNull();
    });

    it('returns tenant as null when tenant query returns non-array or invalid row shape', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-1',
        name: 'Jane Doe',
        email: 'jane@example.com',
        role: UserRole.MANAGER,
        tenant_id: 'tenant-123',
        is_active: true,
      });
      mockDataSource.query.mockResolvedValue({ notAnArray: true });

      const result = await service.getMe('user-1', 'tenant-123');
      expect(result.tenant).toBeNull();
    });

    it('throws UnauthorizedException when user is not found or inactive', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      await expect(service.getMe('non-existent', 'tenant-123')).rejects.toThrow(
        'Usuario no encontrado o inactivo',
      );

      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-1',
        is_active: false,
      });
      await expect(service.getMe('user-1', 'tenant-123')).rejects.toThrow(
        'Usuario no encontrado o inactivo',
      );
    });
  });

  // Issue #512 T3 slice 9 rework: security_profiles is now tenant-RLS
  // FORCE-protected, so the staff-sync JOIN must run inside the
  // tenant-bound transaction manager or the joined side collapses to null.
  // This guard has RUNTIME teeth: the pooled repository stands beside the
  // bound one as a tripwire, and any reverted access fails at runtime.
  describe('staff sync tenant transaction binding', () => {
    it('binds the staff JOIN through the tenant transaction; the pooled repository stays silent', async () => {
      const getMany = jest.fn().mockResolvedValue([]);
      const boundQb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany,
      };
      const boundUserRepository = {
        createQueryBuilder: jest.fn().mockReturnValue(boundQb),
      };
      // Pooled tripwire: any createQueryBuilder call here means the JOIN
      // escaped the bound transaction.
      const pooledUserRepository = { createQueryBuilder: jest.fn() };

      const setConfigCalls: Array<[string, string[]]> = [];
      const boundManager = {
        query: jest.fn(async (sql: string, params: string[]) => {
          setConfigCalls.push([sql, params]);
          return [];
        }),
        getRepository: jest.fn(() => boundUserRepository),
      };
      const boundDataSource = {
        transaction: jest.fn(
          async (work: (manager: unknown) => Promise<unknown>) =>
            work(boundManager),
        ),
        query: jest.fn(),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          AuthService,
          {
            provide: AuthAuditService,
            useValue: {
              recordLoginSuccess: jest.fn(async () => undefined),
              recordRefreshSuccess: jest.fn(async () => undefined),
              recordAuthFailure: jest.fn(async () => undefined),
            },
          },
          {
            provide: getRepositoryToken(User),
            useValue: pooledUserRepository,
          },
          { provide: JwtService, useValue: mockJwtService },
          { provide: DataSource, useValue: boundDataSource },
          { provide: IDENTITY_JWT_CONFIG, useValue: jwtConfig },
        ],
      }).compile();
      const bound = module.get<AuthService>(AuthService);

      await bound.getStaffForSync('tenant-1', UserRole.OWNER);

      // ONE transaction for the staff-sync read unit, binding the tenant
      // context exactly once with the production set_config SQL.
      expect(boundDataSource.transaction).toHaveBeenCalledTimes(1);
      expect(setConfigCalls).toHaveLength(1);
      expect(setConfigCalls[0][0]).toBe(TENANT_CONTEXT_SET_CONFIG_SQL);
      expect(setConfigCalls[0][1]).toEqual(['tenant-1']);

      // The JOIN resolved through the bound manager's repository.
      expect(boundUserRepository.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(boundQb.leftJoinAndSelect).toHaveBeenCalledWith(
        'user.security_profile',
        'security_profile',
      );

      // RUNTIME TEETH: the pooled tripwire stayed silent.
      expect(pooledUserRepository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });
});

describe('AuthService tenant-slug login context (issue #556 slice 11)', () => {
  let service: AuthService;
  let mockUserRepository: {
    createQueryBuilder: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
  };
  let mockJwtService: {
    signAsync: jest.Mock;
    verifyAsync: jest.Mock;
  };
  let mockDataSource: {
    transaction: jest.Mock<unknown, [TransactionCallback]>;
    query: jest.Mock;
  };

  const boundFindOne = jest.fn();
  const boundUpdate = jest.fn();
  const boundManagerQueries: Array<{ sql: string; parameters?: unknown[] }> =
    [];

  const useTenantBoundManager = (
    sessionOverrides: Record<string, unknown> = {},
  ) => {
    const sessionRepo = createMockSessionRepository({
      tenant_id: 'tenant-resolved',
      user_id: 'slug-user-1',
      family_id: 'family-1',
      hashed_refresh_token: 'active-hash',
      ...sessionOverrides,
    });
    const manager = {
      query: jest.fn((sql: string, parameters?: unknown[]) => {
        boundManagerQueries.push({ sql, parameters });
        return Promise.resolve([]);
      }),
      getRepository: jest.fn((entity: unknown) =>
        entity === UserSession
          ? sessionRepo
          : {
              findOne: boundFindOne,
              update: boundUpdate,
            },
      ),
    } as unknown as EntityManager;
    mockDataSource.transaction.mockImplementation((callback) =>
      callback(manager),
    );
    return manager;
  };

  const slugUser = (overrides: Record<string, unknown> = {}) => ({
    id: 'slug-user-1',
    email: 'cashier@omnifood.ni',
    name: 'Cashier',
    password_hash: 'stored-hash',
    role: UserRole.CASHIER,
    tenant_id: 'tenant-resolved',
    is_active: true,
    security_version: 1,
    ...overrides,
  });

  beforeEach(async () => {
    mockUserRepository = {
      createQueryBuilder: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
    };
    mockJwtService = {
      signAsync: jest.fn(),
      verifyAsync: jest.fn(),
    };
    mockDataSource = {
      transaction: jest.fn<unknown, [TransactionCallback]>(),
      query: jest.fn().mockResolvedValue([]),
    };
    // Default transaction fake (mirrors the main describe): the slug path's
    // bound manager resolves User through the shared repository mock.
    mockDataSource.transaction.mockImplementation((callback) =>
      callback({
        query: jest.fn().mockResolvedValue(undefined),
        getRepository: jest.fn().mockReturnValue(mockUserRepository),
      } as unknown as EntityManager),
    );
    boundFindOne.mockReset();
    boundUpdate.mockReset();
    boundManagerQueries.length = 0;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: AuthAuditService,
          useValue: {
            recordLoginSuccess: jest.fn(async () => undefined),
            recordRefreshSuccess: jest.fn(async () => undefined),
            recordAuthFailure: jest.fn(async () => undefined),
          },
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        { provide: JwtService, useValue: mockJwtService },
        { provide: DataSource, useValue: mockDataSource },
        { provide: IDENTITY_JWT_CONFIG, useValue: jwtConfig },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('resolves the tenant by slug, binds app.tenant_id, and looks the user up through the bound manager', async () => {
    mockDataSource.query.mockResolvedValue([
      { id: 'tenant-resolved', slug: 'mi-negocio', is_active: true },
    ]);
    const manager = useTenantBoundManager();
    boundFindOne.mockResolvedValue(slugUser());
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
    jest.spyOn(bcrypt, 'hash').mockResolvedValue('hashed-refresh' as never);
    mockJwtService.signAsync
      .mockResolvedValueOnce('access-token')
      .mockResolvedValueOnce('refresh-token');

    const result = await service.login(
      'cashier@omnifood.ni',
      'Password123!',
      'mi-negocio',
    );

    // Server-side slug resolution on the global tenants table, pre-bind.
    expect(mockDataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM tenants'),
      ['mi-negocio'],
    );
    // Bind BEFORE the user lookup: set_config runs first through the manager.
    expect(boundManagerQueries[0]).toEqual({
      sql: TENANT_CONTEXT_SET_CONFIG_SQL,
      parameters: ['tenant-resolved'],
    });
    expect(manager.getRepository).toHaveBeenCalledWith(User);
    expect(boundFindOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.arrayContaining([
          expect.objectContaining({ email: 'cashier@omnifood.ni' }),
        ]),
      }),
    );
    // Response shape unchanged: no slug added to the login response.
    expect(result.user).toMatchObject({
      id: 'slug-user-1',
      tenant_id: 'tenant-resolved',
    });
    expect(Object.keys(result)).toEqual(
      expect.arrayContaining(['access_token', 'refresh_token', 'user']),
    );
    expect(Object.keys(result.user)).not.toContain('slug');
  });

  it('never touches the pooled user repository on the slug path (pooled tripwire)', async () => {
    mockDataSource.query.mockResolvedValue([
      { id: 'tenant-resolved', slug: 'mi-negocio', is_active: true },
    ]);
    useTenantBoundManager();
    boundFindOne.mockResolvedValue(slugUser());
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);
    mockJwtService.signAsync
      .mockResolvedValueOnce('access-token')
      .mockResolvedValueOnce('refresh-token');

    await service.login('cashier@omnifood.ni', 'Password123!', 'mi-negocio');

    expect(mockUserRepository.findOne).not.toHaveBeenCalled();
    expect(mockUserRepository.update).not.toHaveBeenCalled();
    expect(mockUserRepository.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('returns the generic invalid-credentials failure for an unknown slug', async () => {
    mockDataSource.query.mockResolvedValue([]);
    useTenantBoundManager();

    await expect(
      service.login('cashier@omnifood.ni', 'Password123!', 'no-such-tenant'),
    ).rejects.toThrow('Credenciales inválidas');

    expect(mockDataSource.transaction).not.toHaveBeenCalled();
    expect(mockUserRepository.findOne).not.toHaveBeenCalled();
  });

  it('returns the generic invalid-credentials failure for an inactive tenant slug', async () => {
    mockDataSource.query.mockResolvedValue([
      { id: 'tenant-resolved', slug: 'mi-negocio', is_active: false },
    ]);
    useTenantBoundManager();

    await expect(
      service.login('cashier@omnifood.ni', 'Password123!', 'mi-negocio'),
    ).rejects.toThrow('Credenciales inválidas');

    expect(mockDataSource.transaction).not.toHaveBeenCalled();
    expect(mockUserRepository.findOne).not.toHaveBeenCalled();
  });

  it('returns the generic invalid-credentials failure when the user does not belong to the resolved tenant', async () => {
    mockDataSource.query.mockResolvedValue([
      { id: 'tenant-resolved', slug: 'mi-negocio', is_active: true },
    ]);
    useTenantBoundManager();
    boundFindOne.mockResolvedValue(slugUser({ tenant_id: 'another-tenant' }));
    jest.spyOn(bcrypt, 'compare').mockResolvedValue(true as never);

    await expect(
      service.login('cashier@omnifood.ni', 'Password123!', 'mi-negocio'),
    ).rejects.toThrow('Credenciales inválidas');

    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
  });

  it('rejects the removed no-slug legacy login generically without touching the pool or the database', async () => {
    // Issue #556 stage 12d: the migration window is closed. A login without
    // a tenant slug fails generically with equalized timing (one dummy
    // bcrypt compare), opens NO transaction, issues NO tenant query, and
    // never touches the pooled repository — there is no compatibility
    // branch for old POS builds (stage 12b links the terminal pre-login).
    const compareSpy = jest
      .spyOn(bcrypt, 'compare')
      .mockResolvedValue(false as never);

    await expect(
      service.login('cashier@omnifood.ni', 'Password123!'),
    ).rejects.toThrow('Credenciales inválidas');

    expect(compareSpy).toHaveBeenCalledTimes(1);
    expect(compareSpy).toHaveBeenCalledWith(
      'Password123!',
      DUMMY_PASSWORD_HASH,
    );
    expect(mockDataSource.transaction).not.toHaveBeenCalled();
    expect(mockDataSource.query).not.toHaveBeenCalled();
    expect(mockUserRepository.findOne).not.toHaveBeenCalled();
    expect(mockUserRepository.update).not.toHaveBeenCalled();
  });

  it('rejects the removed no-slug legacy refresh with the generic refresh rejection before any transaction', async () => {
    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'slug-user-1',
      token_type: JWT_TOKEN_TYPES.REFRESH,
    });

    await expect(
      service.refreshTokens('slug-user-1', 'refresh-token'),
    ).rejects.toThrow('Acceso denegado');

    expect(mockDataSource.transaction).not.toHaveBeenCalled();
    expect(mockDataSource.query).not.toHaveBeenCalled();
    expect(mockUserRepository.findOne).not.toHaveBeenCalled();
  });

  it('refresh with tenantSlug binds the tenant and filters the user read by the resolved tenant id', async () => {
    jest.useFakeTimers();
    try {
      const refreshPayload = {
        sub: 'slug-user-1',
        token_type: JWT_TOKEN_TYPES.REFRESH,
        refresh_token_family_id: 'family-1',
      };
      mockJwtService.verifyAsync.mockResolvedValue(refreshPayload);
      mockDataSource.query.mockResolvedValue([
        { id: 'tenant-resolved', slug: 'mi-negocio', is_active: true },
      ]);
      const manager = useTenantBoundManager();
      boundFindOne.mockResolvedValue({
        id: 'slug-user-1',
        email: 'cashier@omnifood.ni',
        tenant_id: 'tenant-resolved',
        role: UserRole.CASHIER,
        is_active: true,
        security_version: 1,
        hashed_refresh_token: 'active-hash',
        refresh_token_family_id: 'family-1',
        refresh_token_revoked_at: null,
      });
      jest
        .spyOn(refreshTokenVerifier, 'compareRefreshTokenVerifier')
        .mockResolvedValue(true);
      jest.spyOn(bcrypt, 'hash').mockResolvedValue('hashed-refresh' as never);
      mockJwtService.signAsync
        .mockResolvedValueOnce('access-token')
        .mockResolvedValueOnce('refresh-token');

      const result = await service.refreshTokens(
        'slug-user-1',
        'refresh-token',
        'mi-negocio',
      );

      expect(result.access_token).toBe('access-token');
      expect(mockDataSource.query).toHaveBeenCalledWith(
        expect.stringContaining('FROM tenants'),
        ['mi-negocio'],
      );
      expect(boundManagerQueries[0]).toEqual({
        sql: TENANT_CONTEXT_SET_CONFIG_SQL,
        parameters: ['tenant-resolved'],
      });
      expect(boundFindOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'slug-user-1',
            tenant_id: 'tenant-resolved',
          }),
        }),
      );
      expect(manager.getRepository).toHaveBeenCalledWith(User);
    } finally {
      jest.useRealTimers();
    }
  });

  it('refresh with an unknown slug fails with the generic refresh rejection before any transaction', async () => {
    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'slug-user-1',
      token_type: JWT_TOKEN_TYPES.REFRESH,
    });
    mockDataSource.query.mockResolvedValue([]);
    useTenantBoundManager();

    await expect(
      service.refreshTokens('slug-user-1', 'refresh-token', 'no-such-tenant'),
    ).rejects.toThrow('Acceso denegado');

    expect(mockDataSource.transaction).not.toHaveBeenCalled();
  });

  it('getMe binds the tenant transaction and returns the persisted slug from the tenants row', async () => {
    useTenantBoundManager();
    boundFindOne.mockResolvedValue({
      id: 'user-1',
      name: 'Jane Doe',
      email: 'jane@example.com',
      role: UserRole.MANAGER,
      tenant_id: 'tenant-123',
      is_active: true,
    });
    mockDataSource.query.mockResolvedValue([
      {
        id: 'tenant-123',
        name: 'Renamed Tenant',
        slug: 'stored-provisioned-slug',
        ruc: 'J0310000000000',
        is_active: true,
      },
    ]);

    const result = await service.getMe('user-1', 'tenant-123');

    // The self read ran inside the tenant-bound transaction (RUNTIME TEETH:
    // the pooled tripwire stayed silent — set_config ran before the read).
    expect(mockDataSource.transaction).toHaveBeenCalledTimes(1);
    expect(boundManagerQueries[0]).toEqual({
      sql: TENANT_CONTEXT_SET_CONFIG_SQL,
      parameters: ['tenant-123'],
    });
    expect(boundFindOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'user-1',
          tenant_id: 'tenant-123',
        }),
      }),
    );
    expect(result.tenant).toMatchObject({
      id: 'tenant-123',
      slug: 'stored-provisioned-slug',
    });
    // The persisted slug, not an ad-hoc recomputation from the current name.
    expect(result.tenant?.slug).not.toBe('renamed-tenant');
  });
});

describe('AuthService slug-path timing equalization (F1 regression, issue #556)', () => {
  let service: AuthService;
  let mockUserRepository: {
    createQueryBuilder: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
  };
  let mockJwtService: {
    signAsync: jest.Mock;
    verifyAsync: jest.Mock;
  };
  let mockDataSource: {
    transaction: jest.Mock<unknown, [TransactionCallback]>;
    query: jest.Mock;
  };

  beforeEach(async () => {
    mockUserRepository = {
      createQueryBuilder: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
    };
    mockJwtService = {
      signAsync: jest.fn(),
      verifyAsync: jest.fn(),
    };
    mockDataSource = {
      transaction: jest.fn<unknown, [TransactionCallback]>(),
      query: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: AuthAuditService,
          useValue: {
            recordLoginSuccess: jest.fn(async () => undefined),
            recordRefreshSuccess: jest.fn(async () => undefined),
            recordAuthFailure: jest.fn(async () => undefined),
          },
        },
        { provide: getRepositoryToken(User), useValue: mockUserRepository },
        { provide: JwtService, useValue: mockJwtService },
        { provide: DataSource, useValue: mockDataSource },
        { provide: IDENTITY_JWT_CONFIG, useValue: jwtConfig },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('burns exactly one bcrypt compare on a valid slug with a nonexistent email', async () => {
    // Valid, ACTIVE tenant slug resolves; the email does not exist. The
    // generic failure must still cost one bcrypt compare, otherwise
    // response timing enumerates active tenant slugs.
    mockDataSource.query.mockResolvedValue([
      { id: 'tenant-resolved', slug: 'mi-negocio', is_active: true },
    ]);
    mockDataSource.transaction.mockImplementation((callback) =>
      callback({
        query: jest.fn().mockResolvedValue([]),
        getRepository: jest.fn().mockReturnValue({
          findOne: jest.fn().mockResolvedValue(null),
          update: jest.fn(),
        }),
      } as unknown as EntityManager),
    );
    const compareSpy = jest
      .spyOn(bcrypt, 'compare')
      .mockResolvedValue(false as never);

    await expect(
      service.login('ghost@omnifood.ni', 'Password123!', 'mi-negocio'),
    ).rejects.toThrow('Credenciales inválidas');

    expect(compareSpy).toHaveBeenCalledTimes(1);
    expect(compareSpy).toHaveBeenCalledWith(
      'Password123!',
      DUMMY_PASSWORD_HASH,
    );
  });

  it('burns exactly one bcrypt compare when the slug-path user is inactive', async () => {
    mockDataSource.query.mockResolvedValue([
      { id: 'tenant-resolved', slug: 'mi-negocio', is_active: true },
    ]);
    mockDataSource.transaction.mockImplementation((callback) =>
      callback({
        query: jest.fn().mockResolvedValue([]),
        getRepository: jest.fn().mockReturnValue({
          findOne: jest.fn().mockResolvedValue({
            id: 'inactive-user',
            email: 'inactive@omnifood.ni',
            name: 'Inactive',
            password_hash: 'stored-hash',
            role: UserRole.CASHIER,
            tenant_id: 'tenant-resolved',
            is_active: false,
          }),
          update: jest.fn(),
        }),
      } as unknown as EntityManager),
    );
    const compareSpy = jest
      .spyOn(bcrypt, 'compare')
      .mockResolvedValue(false as never);

    await expect(
      service.login('inactive@omnifood.ni', 'Password123!', 'mi-negocio'),
    ).rejects.toThrow('Credenciales inválidas');

    expect(compareSpy).toHaveBeenCalledTimes(1);
    expect(compareSpy).toHaveBeenCalledWith(
      'Password123!',
      DUMMY_PASSWORD_HASH,
    );
  });
});
