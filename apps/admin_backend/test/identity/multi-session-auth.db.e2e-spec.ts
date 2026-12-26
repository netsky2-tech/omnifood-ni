import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UnauthorizedException } from '@nestjs/common';
import { TENANT_CONTEXT_SET_CONFIG_SQL } from '../../src/core/database/tenant-transaction';
import { User } from '../../src/modules/identity/entities/user.entity';
import { UserSession } from '../../src/modules/identity/entities/user-session.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { AuditLog } from '../../src/modules/identity/entities/audit-log.entity';
import { AuthService } from '../../src/modules/identity/services/auth.service';
import { AuthAuditService } from '../../src/modules/identity/services/auth-audit.service';
import { CurrentUserAuthorizationService } from '../../src/modules/identity/services/current-user-authorization.service';
import type { IdentityJwtConfig } from '../../src/modules/identity/config/identity-jwt.config';
import type { JwtAccessPayload } from '../../src/modules/identity/security/jwt-token.types';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const poolCleanupExtra = { extra: { allowExitOnIdle: true } };

const jwtConfig: IdentityJwtConfig = {
  secret: 'test-only-jwt-secret-with-at-least-thirty-two-bytes',
  issuer: 'omnifood-admin-test',
  audience: 'omnifood-pos-test',
  accessTokenTtlSeconds: 3600,
  refreshTokenTtlSeconds: 604800,
  clockToleranceSeconds: 5,
  algorithm: 'HS256',
};

describe('Multi-session auth & user_sessions RLS (Real PostgreSQL DB)', () => {
  jest.setTimeout(180000);

  let admin: DataSource;
  let runtime: DataSource;
  let schema: string;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let jwtService: JwtService;
  let authService: AuthService;
  let currentUserAuth: CurrentUserAuthorizationService;

  const tenantAId = randomUUID();
  const tenantBId = randomUUID();
  const tenantASlug = normalizeTenantSlug(`multi-a-${tenantAId.slice(0, 8)}`);
  const tenantBSlug = normalizeTenantSlug(`multi-b-${tenantBId.slice(0, 8)}`);
  const userAId = randomUUID();
  const userBId = randomUUID();
  const userAEmail = `accountant-${userAId.slice(0, 8)}@example.com`;
  const userBEmail = `other-${userBId.slice(0, 8)}@example.com`;
  const password = 'Password123!';

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();
    schema = fixture.schema;

    admin = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema,
      ...poolCleanupExtra,
      extra: {
        ...poolCleanupExtra.extra,
        options: `-c search_path=${schema},public`,
      },
    });
    await admin.initialize();

    await admin.query(
      `INSERT INTO tenants (id, name, slug, is_active) VALUES ($1, 'Tenant A', $2, true), ($3, 'Tenant B', $4, true)`,
      [tenantAId, tenantASlug, tenantBId, tenantBSlug],
    );
    const passwordHash = await bcrypt.hash(password, 10);
    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, role, is_active, security_version)
       VALUES ($1, $2, 'Accountant A', $3, $4, 'OWNER', true, 1),
              ($5, $6, 'Owner B', $7, $4, 'OWNER', true, 1)`,
      [
        userAId,
        tenantAId,
        userAEmail,
        passwordHash,
        userBId,
        tenantBId,
        userBEmail,
      ],
    );

    runtime = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      username: fixture.runtimeRoleName,
      password: fixture.runtimeRolePassword,
      schema,
      entities: [Tenant, User, UserSession, SecurityProfile, AuditLog],
      ...poolCleanupExtra,
      extra: {
        ...poolCleanupExtra.extra,
        options: `-c search_path=${schema},public`,
      },
    });
    await runtime.initialize();

    jwtService = new JwtService({ secret: jwtConfig.secret });
    authService = new AuthService(
      runtime.getRepository(User),
      jwtService,
      runtime,
      jwtConfig,
      new AuthAuditService(runtime.getRepository(AuditLog), runtime),
    );
    currentUserAuth = new CurrentUserAuthorizationService(runtime);
  });

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) await admin.destroy();
    if (fixture) await fixture.close();
  });

  it('allows two concurrent logins for the same user to refresh independently without evicting each other', async () => {
    const sessionA = await authService.login(
      userAEmail,
      password,
      tenantASlug,
      {
        userAgent: 'Browser-A',
        ipAddress: '10.0.0.1',
      },
    );
    const sessionB = await authService.login(
      userAEmail,
      password,
      tenantASlug,
      {
        userAgent: 'Browser-B',
        ipAddress: '10.0.0.2',
      },
    );

    const payloadA = await jwtService.verifyAsync<{
      refresh_token_family_id: string;
    }>(sessionA.refresh_token, { secret: jwtConfig.secret });
    const payloadB = await jwtService.verifyAsync<{
      refresh_token_family_id: string;
    }>(sessionB.refresh_token, { secret: jwtConfig.secret });
    expect(payloadA.refresh_token_family_id).not.toBe(
      payloadB.refresh_token_family_id,
    );

    const refreshedA = await authService.refreshTokens(
      userAId,
      sessionA.refresh_token,
      tenantASlug,
    );
    const refreshedB = await authService.refreshTokens(
      userAId,
      sessionB.refresh_token,
      tenantASlug,
    );
    expect(refreshedA.access_token).toBeTruthy();
    expect(refreshedB.access_token).toBeTruthy();
  });

  it('revokes only the compromised session family on refresh-token reuse while leaving sibling sessions active', async () => {
    const sessionA = await authService.login(userAEmail, password, tenantASlug);
    const sessionB = await authService.login(userAEmail, password, tenantASlug);

    // Rotate session A once.
    const rotatedA = await authService.refreshTokens(
      userAId,
      sessionA.refresh_token,
      tenantASlug,
    );

    // Replay the stale token from session A -> triggers reuse detection.
    await expect(
      authService.refreshTokens(userAId, sessionA.refresh_token, tenantASlug),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    // Even the rotated token of session A is now revoked.
    await expect(
      authService.refreshTokens(userAId, rotatedA.refresh_token, tenantASlug),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    // Session B MUST remain completely unaffected.
    const refreshedB = await authService.refreshTokens(
      userAId,
      sessionB.refresh_token,
      tenantASlug,
    );
    expect(refreshedB.access_token).toBeTruthy();
  });

  it('logout with refreshToken revokes only that session, leaving other sessions active', async () => {
    const sessionA = await authService.login(userAEmail, password, tenantASlug);
    const sessionB = await authService.login(userAEmail, password, tenantASlug);

    await authService.logout(userAId, tenantAId, {
      refreshToken: sessionA.refresh_token,
    });

    await expect(
      authService.refreshTokens(userAId, sessionA.refresh_token, tenantASlug),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const refreshedB = await authService.refreshTokens(
      userAId,
      sessionB.refresh_token,
      tenantASlug,
    );
    expect(refreshedB.access_token).toBeTruthy();
  });

  it('enforces strict RLS isolation on user_sessions across tenants', async () => {
    await authService.login(userBEmail, password, tenantBSlug);

    const runner = runtime.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query(TENANT_CONTEXT_SET_CONFIG_SQL, [tenantAId]);
      const rows = (await runner.query(
        'SELECT tenant_id FROM user_sessions',
      )) as Array<{ tenant_id: string }>;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.tenant_id === tenantAId)).toBe(true);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });

  it('logout with allSessions:true bumps security_version, invalidates active access tokens, and revokes all sessions', async () => {
    const sessionA = await authService.login(userAEmail, password, tenantASlug);
    const sessionB = await authService.login(userAEmail, password, tenantASlug);

    const accessPayload = await jwtService.verifyAsync<JwtAccessPayload>(
      sessionA.access_token,
      { secret: jwtConfig.secret },
    );
    await expect(
      currentUserAuth.authorize(accessPayload),
    ).resolves.toMatchObject({
      tenant_id: tenantAId,
    });

    await authService.logout(userAId, tenantAId, { allSessions: true });

    await expect(
      currentUserAuth.authorize(accessPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      authService.refreshTokens(userAId, sessionA.refresh_token, tenantASlug),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      authService.refreshTokens(userAId, sessionB.refresh_token, tenantASlug),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
