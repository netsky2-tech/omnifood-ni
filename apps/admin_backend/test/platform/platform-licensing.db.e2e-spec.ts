import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/core/app/app.module';
import {
  PLATFORM_ROLES,
  PlatformAdmin,
} from '../../src/modules/platform/entities/platform-admin.entity';
import { signIdentityJwtAccessToken } from '../support/identity-jwt-test.fixture';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';

describe('Platform Control Plane Licensing & Custody API (DB E2E, issue #1008)', () => {
  jest.setTimeout(180_000);

  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let app: INestApplication;
  let dataSource: DataSource;
  let jwtService: JwtService;
  let previousDbUser: string | undefined;
  let previousDbPassword: string | undefined;
  let platformToken = '';
  let tenantId = '';

  const platformEmail = 'ops-licensing@nhilospos.com';
  const platformPassword = 'PlatformAdmin#2026!';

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
    jwtService = app.get(JwtService);

    await dataSource.getRepository(PlatformAdmin).save(
      dataSource.getRepository(PlatformAdmin).create({
        email: platformEmail,
        full_name: 'Operador Licencias',
        password_hash: await bcrypt.hash(platformPassword, 10),
        role: PLATFORM_ROLES.PLATFORM_ADMIN,
        is_active: true,
        security_version: 1,
      }),
    );

    const http = app.getHttpServer() as Parameters<typeof request>[0];
    const loginRes = await request(http)
      .post('/api/platform/auth/login')
      .send({ email: platformEmail, password: platformPassword })
      .expect(200);
    platformToken = loginRes.body.access_token as string;

    const createRes = await request(http)
      .post('/api/platform/tenants')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        name: 'Café Licencias E2E',
        slug: 'cafe-licencias-e2e',
        owner_name: 'Owner Licencias',
        owner_email: 'owner-licencias@e2e.test',
        owner_password: 'Password#1234',
        owner_pin: '654321',
        plan_code: 'OPERACION',
      })
      .expect(201);

    tenantId = createRes.body.tenant.id as string;
  });

  afterAll(async () => {
    await app?.close();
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
    await fixture?.close();
  });

  it('rejects tenant OWNER JWT on platform license & custody endpoints (403)', async () => {
    const http = app.getHttpServer() as Parameters<typeof request>[0];
    const ownerToken = signIdentityJwtAccessToken(jwtService, {
      sub: '00000000-0000-4000-8000-000000000001',
      email: 'owner-licencias@e2e.test',
      tenant_id: tenantId,
      role: 'OWNER',
      is_active: true,
      security_version: 1,
    });

    await request(http)
      .post(`/api/platform/tenants/${tenantId}/license`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ license_status: 'ACTIVE', reason: 'auto-reactivación' })
      .expect(403);

    await request(http)
      .get(`/api/platform/tenants/${tenantId}/terminals`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);
  });

  it('populates operations.offline_license and hardware_ownership in tenant detail and supports full lifecycle', async () => {
    const http = app.getHttpServer() as Parameters<typeof request>[0];

    const initialDetail = await request(http)
      .get(`/api/platform/tenants/${tenantId}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(initialDetail.body.operations.offline_license).toMatchObject({
      license_status: 'ACTIVE',
      grace_days: 15,
      lease_version: 1,
      is_configured: false,
    });
    expect(initialDetail.body.operations.hardware_ownership).toEqual({
      total_registered: 0,
      counts: { BYOD: 0, SOLD: 0, FINANCED: 0, LOANED: 0 },
      financed_balance_total_nio: 0,
    });

    // Transition ACTIVE -> GRACE -> SUSPENDED -> ACTIVE
    const graceRes = await request(http)
      .post(`/api/platform/tenants/${tenantId}/license`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        license_status: 'GRACE',
        grace_days: 20,
        reason: 'Prórroga por falla eléctrica regional',
      })
      .expect(200);
    expect(graceRes.body.license_status).toBe('GRACE');
    expect(graceRes.body.lease_version).toBe(2);

    const suspendedRes = await request(http)
      .post(`/api/platform/tenants/${tenantId}/license`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        license_status: 'SUSPENDED',
        reason: 'Mora acumulada > 30 días',
      })
      .expect(200);
    expect(suspendedRes.body.license_status).toBe('SUSPENDED');
    expect(suspendedRes.body.lease_version).toBe(3);
    expect(suspendedRes.body.suspended_at).toBeTruthy();

    // Register LOANED and FINANCED terminals
    await request(http)
      .put(`/api/platform/tenants/${tenantId}/terminals/term-q80-01/custody`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        ownership_mode: 'LOANED',
        serial_number: 'SN-Q80-001',
        hardware_model: 'MIRAY Q80',
        reason: 'Entrega inicial en comodato',
      })
      .expect(200);

    await request(http)
      .put(`/api/platform/tenants/${tenantId}/terminals/term-fin-02/custody`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        ownership_mode: 'FINANCED',
        serial_number: 'SN-PRN-002',
        hardware_model: 'Impresora Térmica 80mm',
        financing_balance_nio: 4500.5,
        reason: 'Financiamiento 6 cuotas',
      })
      .expect(200);

    const terminalsRes = await request(http)
      .get(`/api/platform/tenants/${tenantId}/terminals`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    expect(terminalsRes.body.items).toHaveLength(2);

    const detailAfter = await request(http)
      .get(`/api/platform/tenants/${tenantId}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    expect(detailAfter.body.operations.offline_license.license_status).toBe(
      'SUSPENDED',
    );
    expect(detailAfter.body.operations.hardware_ownership).toEqual({
      total_registered: 2,
      counts: { BYOD: 0, SOLD: 0, FINANCED: 1, LOANED: 1 },
      financed_balance_total_nio: 4500.5,
    });

    const historyRes = await request(http)
      .get(`/api/platform/tenants/${tenantId}/license/history`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    expect(historyRes.body.items).toHaveLength(4);
  });
});
