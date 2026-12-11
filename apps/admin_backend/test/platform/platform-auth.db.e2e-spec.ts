import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/core/app/app.module';
import { runInTenantTransaction } from '../../src/core/database/tenant-transaction';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import {
  User,
  UserRole,
} from '../../src/modules/identity/entities/user.entity';
import {
  PLATFORM_ROLES,
  PlatformAdmin,
} from '../../src/modules/platform/entities/platform-admin.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';

describe('Platform Control Plane Auth (DB E2E)', () => {
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let app: INestApplication;
  let dataSource: DataSource;
  let previousDbUser: string | undefined;
  let previousDbPassword: string | undefined;

  const platformEmail = 'ops-admin@nhilospos.com';
  const platformPassword = 'PlatformAdmin#2026!';
  const tenantSlug = `cafe-platform-${randomUUID().slice(0, 8)}`;
  const ownerEmail = `owner-${randomUUID().slice(0, 8)}@soho.ni`;
  const ownerPassword = 'OwnerSecret#2026!';

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture();

    previousDbUser = process.env.DB_USERNAME;
    previousDbPassword = process.env.DB_PASSWORD;
    process.env.DB_USERNAME = fixture.runtimeRoleName;
    process.env.DB_PASSWORD = fixture.runtimeRolePassword;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    dataSource = app.get(DataSource);

    // Seed a PlatformAdmin directly in the global platform_admins table.
    const adminRepo = dataSource.getRepository(PlatformAdmin);
    await adminRepo.save(
      adminRepo.create({
        email: platformEmail,
        full_name: 'Operador Plataforma',
        password_hash: await bcrypt.hash(platformPassword, 10),
        role: PLATFORM_ROLES.PLATFORM_ADMIN,
        is_active: true,
        security_version: 1,
      }),
    );

    // Seed a real tenant + OWNER user inside a tenant-bound transaction.
    const tenantId = randomUUID();
    await runInTenantTransaction(dataSource, tenantId, async (manager) => {
      const tenantRepo = manager.getRepository(Tenant);
      await tenantRepo.save(
        tenantRepo.create({
          id: tenantId,
          name: `Cafe Platform ${tenantSlug}`,
          slug: tenantSlug,
          is_active: true,
        }),
      );

      const userRepo = manager.getRepository(User);
      const savedOwner = await userRepo.save(
        userRepo.create({
          tenant_id: tenantId,
          email: ownerEmail,
          name: 'Owner Comercio',
          password_hash: await bcrypt.hash(ownerPassword, 10),
          role: UserRole.OWNER,
          is_active: true,
          security_version: 1,
        }),
      );

      const profileRepo = manager.getRepository(SecurityProfile);
      await profileRepo.save(
        profileRepo.create({
          user_id: savedOwner.id,
          pin_hash: await bcrypt.hash('123456', 10),
          is_pin_enabled: true,
        }),
      );
    });
  }, 60000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (previousDbUser === undefined) {
      delete process.env.DB_USERNAME;
    } else {
      process.env.DB_USERNAME = previousDbUser;
    }
    if (previousDbPassword === undefined) {
      delete process.env.DB_PASSWORD;
    } else {
      process.env.DB_PASSWORD = previousDbPassword;
    }
    if (fixture) {
      await fixture.close();
    }
  }, 30000);

  it('rejects unauthenticated requests to /api/platform/auth/me with 401', async () => {
    const http = app.getHttpServer() as Parameters<typeof request>[0];
    await request(http).get('/api/platform/auth/me').expect(401);
  });

  it('authenticates PLATFORM_ADMIN, serves /me, rotates refresh tokens, and invalidates on reuse and logout', async () => {
    const http = app.getHttpServer() as Parameters<typeof request>[0];

    const loginRes = await request(http)
      .post('/api/platform/auth/login')
      .send({ email: platformEmail, password: platformPassword })
      .expect(200);

    expect(loginRes.body.access_token).toEqual(expect.any(String));
    expect(loginRes.body.refresh_token).toEqual(expect.any(String));
    expect(loginRes.body.admin).toMatchObject({
      email: platformEmail,
      full_name: 'Operador Plataforma',
      role: 'PLATFORM_ADMIN',
    });

    const firstAccessToken = loginRes.body.access_token as string;
    const firstRefreshToken = loginRes.body.refresh_token as string;

    const meRes = await request(http)
      .get('/api/platform/auth/me')
      .set('Authorization', `Bearer ${firstAccessToken}`)
      .expect(200);

    expect(meRes.body).toMatchObject({
      email: platformEmail,
      role: 'PLATFORM_ADMIN',
      is_active: true,
    });

    // Rotate refresh token
    const refreshRes = await request(http)
      .post('/api/platform/auth/refresh')
      .send({ refresh_token: firstRefreshToken })
      .expect(200);

    const secondAccessToken = refreshRes.body.access_token as string;
    const secondRefreshToken = refreshRes.body.refresh_token as string;
    expect(secondAccessToken).toEqual(expect.any(String));
    expect(secondRefreshToken).toEqual(expect.any(String));
    expect(secondRefreshToken).not.toBe(firstRefreshToken);

    // Reusing the old refresh token revokes the family and bumps security_version
    await request(http)
      .post('/api/platform/auth/refresh')
      .send({ refresh_token: firstRefreshToken })
      .expect(401);

    // Both previous access tokens are now invalid because security_version bumped
    await request(http)
      .get('/api/platform/auth/me')
      .set('Authorization', `Bearer ${secondAccessToken}`)
      .expect(401);

    // Re-login and test explicit logout invalidation
    const reloginRes = await request(http)
      .post('/api/platform/auth/login')
      .send({ email: platformEmail, password: platformPassword })
      .expect(200);

    const activeAccessToken = reloginRes.body.access_token as string;

    await request(http)
      .post('/api/platform/auth/logout')
      .set('Authorization', `Bearer ${activeAccessToken}`)
      .expect(200);

    await request(http)
      .get('/api/platform/auth/me')
      .set('Authorization', `Bearer ${activeAccessToken}`)
      .expect(401);
  });

  it('enforces cross-boundary isolation: tenant OWNER gets 403 on platform routes, PLATFORM_ADMIN gets 401 on tenant routes', async () => {
    const http = app.getHttpServer() as Parameters<typeof request>[0];

    const ownerLoginRes = await request(http)
      .post('/api/identity/login')
      .send({
        email: ownerEmail,
        pass: ownerPassword,
        tenantSlug,
      })
      .expect(201);

    const ownerAccessToken = ownerLoginRes.body.access_token as string;
    expect(ownerAccessToken).toEqual(expect.any(String));

    // Tenant OWNER must receive 403 Forbidden on platform endpoints
    await request(http)
      .get('/api/platform/auth/me')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(403);

    await request(http)
      .post('/api/platform/auth/logout')
      .set('Authorization', `Bearer ${ownerAccessToken}`)
      .expect(403);

    // PLATFORM_ADMIN token must receive 401 Unauthorized on tenant endpoints
    const platformLoginRes = await request(http)
      .post('/api/platform/auth/login')
      .send({ email: platformEmail, password: platformPassword })
      .expect(200);

    const platformAccessToken = platformLoginRes.body.access_token as string;

    await request(http)
      .get('/api/identity/me')
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .expect(401);

    await request(http)
      .get('/api/tenant/entitlements')
      .set('Authorization', `Bearer ${platformAccessToken}`)
      .expect(401);
  });
});
