import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { IdentityJwtConfig } from '../../identity/config/identity-jwt.config';
import { JWT_TOKEN_TYPES } from '../../identity/security/jwt-token.types';
import type { PlatformJwtConfig } from '../config/platform-jwt.config';
import { PLATFORM_ROLES } from '../entities/platform-admin.entity';
import { PLATFORM_JWT_TOKEN_TYPES } from '../security/platform-jwt-token.types';
import {
  PlatformAuthGuard,
  type RequestWithPlatformAdmin,
} from './platform-auth.guard';

const platformJwtConfig: PlatformJwtConfig = {
  secret: 'platform-test-secret-with-at-least-thirty-two-bytes',
  issuer: 'omnifood-admin',
  audience: 'omnifood-platform-control-plane',
  accessTokenTtlSeconds: 900,
  refreshTokenTtlSeconds: 604800,
  clockToleranceSeconds: 5,
  algorithm: 'HS256',
};

const identityJwtConfig: IdentityJwtConfig = {
  secret: 'tenant-test-secret-with-at-least-thirty-two-bytes',
  issuer: 'omnifood-admin',
  audience: 'omnifood-pos',
  accessTokenTtlSeconds: 3600,
  refreshTokenTtlSeconds: 604800,
  clockToleranceSeconds: 5,
  algorithm: 'HS256',
};

function makeContext(authorization?: string): {
  context: ExecutionContext;
  request: RequestWithPlatformAdmin;
} {
  const request = {
    headers: authorization ? { authorization } : {},
  } as RequestWithPlatformAdmin;

  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as ExecutionContext;

  return { context, request };
}

describe('PlatformAuthGuard', () => {
  const jwtService = new JwtService();
  let findOneMock: jest.Mock;
  let guard: PlatformAuthGuard;

  beforeEach(() => {
    findOneMock = jest.fn();
    const dataSource = {
      getRepository: () => ({
        findOne: findOneMock,
      }),
    } as unknown as DataSource;

    guard = new PlatformAuthGuard(
      jwtService,
      platformJwtConfig,
      identityJwtConfig,
      dataSource,
    );
  });

  it('rejects missing Authorization header with 401', async () => {
    const { context } = makeContext();
    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects forged or invalid token with 401', async () => {
    const { context } = makeContext('Bearer not-a-valid-jwt');
    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects valid tenant OWNER access token with 403 Forbidden', async () => {
    const tenantToken = await jwtService.signAsync(
      {
        sub: '11111111-1111-4111-8111-111111111111',
        email: 'owner@soho.ni',
        tenant_id: '22222222-2222-4222-8222-222222222222',
        role: 'OWNER',
        is_active: true,
        token_type: JWT_TOKEN_TYPES.ACCESS,
        security_version: 1,
      },
      {
        secret: identityJwtConfig.secret,
        issuer: identityJwtConfig.issuer,
        audience: identityJwtConfig.audience,
        algorithm: identityJwtConfig.algorithm,
        expiresIn: 300,
      },
    );

    const { context } = makeContext(`Bearer ${tenantToken}`);
    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('rejects inactive admin or stale security_version with 401', async () => {
    const platformToken = await jwtService.signAsync(
      {
        sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        email: 'ops@nhilospos.com',
        role: PLATFORM_ROLES.PLATFORM_ADMIN,
        is_active: true,
        token_type: PLATFORM_JWT_TOKEN_TYPES.ACCESS,
        security_version: 1,
      },
      {
        secret: platformJwtConfig.secret,
        issuer: platformJwtConfig.issuer,
        audience: platformJwtConfig.audience,
        algorithm: platformJwtConfig.algorithm,
        expiresIn: 300,
      },
    );

    findOneMock.mockResolvedValueOnce({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      email: 'ops@nhilospos.com',
      full_name: 'Ops Admin',
      role: PLATFORM_ROLES.PLATFORM_ADMIN,
      is_active: false,
      security_version: 1,
    });
    await expect(
      guard.canActivate(makeContext(`Bearer ${platformToken}`).context),
    ).rejects.toThrow(UnauthorizedException);

    findOneMock.mockResolvedValueOnce({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      email: 'ops@nhilospos.com',
      full_name: 'Ops Admin',
      role: PLATFORM_ROLES.PLATFORM_ADMIN,
      is_active: true,
      security_version: 2,
    });
    await expect(
      guard.canActivate(makeContext(`Bearer ${platformToken}`).context),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('authorizes active PLATFORM_ADMIN and attaches request.platformAdmin', async () => {
    const platformToken = await jwtService.signAsync(
      {
        sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        email: 'ops@nhilospos.com',
        role: PLATFORM_ROLES.PLATFORM_ADMIN,
        is_active: true,
        token_type: PLATFORM_JWT_TOKEN_TYPES.ACCESS,
        security_version: 1,
      },
      {
        secret: platformJwtConfig.secret,
        issuer: platformJwtConfig.issuer,
        audience: platformJwtConfig.audience,
        algorithm: platformJwtConfig.algorithm,
        expiresIn: 300,
      },
    );

    findOneMock.mockResolvedValueOnce({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      email: 'ops@nhilospos.com',
      full_name: 'Ops Admin',
      role: PLATFORM_ROLES.PLATFORM_ADMIN,
      is_active: true,
      security_version: 1,
    });

    const { context, request } = makeContext(`Bearer ${platformToken}`);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.platformAdmin).toEqual({
      sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      email: 'ops@nhilospos.com',
      full_name: 'Ops Admin',
      role: PLATFORM_ROLES.PLATFORM_ADMIN,
      is_active: true,
      security_version: 1,
    });
  });
});
