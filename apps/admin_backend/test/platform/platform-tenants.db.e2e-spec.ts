import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/core/app/app.module';
import {
  PLATFORM_ROLES,
  PlatformAdmin,
} from '../../src/modules/platform/entities/platform-admin.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';

describe('Platform Control Plane Tenants API (DB E2E)', () => {
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let app: INestApplication;
  let dataSource: DataSource;
  let previousDbUser: string | undefined;
  let previousDbPassword: string | undefined;
  let platformToken = '';

  const platformEmail = 'ops-tenants@nhilospos.com';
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

    await dataSource.getRepository(PlatformAdmin).save(
      dataSource.getRepository(PlatformAdmin).create({
        email: platformEmail,
        full_name: 'Operador Comercial',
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

  it('serves catalog and previews plan + add-ons', async () => {
    const http = app.getHttpServer() as Parameters<typeof request>[0];

    const catalogRes = await request(http)
      .get('/api/platform/catalog')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(
      catalogRes.body.plans.map((p: { planCode: string }) => p.planCode),
    ).toEqual(['ESENCIAL', 'OPERACION', 'PRO']);
    expect(catalogRes.body.gateable_keys).toContain('inventory.cooking');

    const previewRes = await request(http)
      .post('/api/platform/tenants/preview')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        plan_code: 'OPERACION',
        add_ons: ['pack.retail'],
      })
      .expect(200);

    expect(previewRes.body.plan_code).toBe('OPERACION');
    expect(previewRes.body.capabilities).toContain('inventory.retail');

    await request(http)
      .post('/api/platform/tenants/preview')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        plan_code: 'ESENCIAL',
        add_ons: ['bundle.convenio'],
      })
      .expect(400);
  });

  it('executes full tenant lifecycle: atomic create, list/detail, plan preview & upgrade, overrides, history, and cross-tenant 403', async () => {
    const http = app.getHttpServer() as Parameters<typeof request>[0];

    // 1. Atomic rollback when subscription fails snapshot/prerequisite check (bundle.convenio on ESENCIAL without promotions)
    await request(http)
      .post('/api/platform/tenants')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        name: 'Comercio Fallido',
        owner_name: 'Dueño Fallido',
        owner_email: 'fallido@soho.ni',
        owner_password: 'OwnerPassword#2026!',
        owner_pin: '654321',
        plan_code: 'ESENCIAL',
        add_ons: ['bundle.convenio'],
      })
      .expect(422);

    const orphanCount = await dataSource
      .getRepository(Tenant)
      .count({ where: { slug: 'comercio-fallido' } });
    expect(orphanCount).toBe(0);

    // 2. Atomic creation of valid tenant with mandatory ESENCIAL plan
    const createRes = await request(http)
      .post('/api/platform/tenants')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        name: 'Cafe La Loma',
        ruc: 'J0310000012345',
        owner_name: 'Carlos Mendoza',
        owner_email: 'carlos@laloma.ni',
        owner_password: 'OwnerPassword#2026!',
        owner_pin: '123456',
        plan_code: 'ESENCIAL',
      })
      .expect(201);

    const tenantId = createRes.body.tenant.id as string;
    expect(createRes.body.tenant.slug).toBe('cafe-la-loma');
    expect(createRes.body.snapshot.planCode).toBe('ESENCIAL');
    expect(createRes.body.seeded_catalog_count).toBeGreaterThan(0);

    // Duplicate slug/email returns 409
    await request(http)
      .post('/api/platform/tenants')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        name: 'Cafe La Loma',
        owner_name: 'Otro Dueño',
        owner_email: 'carlos@laloma.ni',
        owner_password: 'OwnerPassword#2026!',
        owner_pin: '123456',
        plan_code: 'ESENCIAL',
      })
      .expect(409);

    // 3. List & Detail
    const listRes = await request(http)
      .get('/api/platform/tenants?search=Loma&plan=ESENCIAL&status=active')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(listRes.body.total).toBe(1);
    expect(listRes.body.items[0].id).toBe(tenantId);

    const detailRes = await request(http)
      .get(`/api/platform/tenants/${tenantId}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(detailRes.body.quotas.owner_accounts.used).toBe(1);
    expect(detailRes.body.snapshot.planCode).toBe('ESENCIAL');
    expect(detailRes.body.operations.offline_license).toMatchObject({
      license_status: 'ACTIVE',
      grace_days: 15,
      lease_version: 1,
    });
    expect(detailRes.body.operations.hardware_ownership).toMatchObject({
      total_registered: 0,
    });

    // 4. Preview & Execute subscription upgrade ESENCIAL -> PRO
    const upgradePreviewRes = await request(http)
      .post(`/api/platform/tenants/${tenantId}/subscription/preview`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ plan_code: 'PRO' })
      .expect(200);

    expect(upgradePreviewRes.body.valid).toBe(true);
    expect(upgradePreviewRes.body.diff.gained_capabilities).toContain(
      'promotions',
    );

    const invalidPreviewRes = await request(http)
      .post(`/api/platform/tenants/${tenantId}/subscription/preview`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ plan_code: 'ESENCIAL', add_ons: ['bundle.convenio'] })
      .expect(200);

    expect(invalidPreviewRes.body.valid).toBe(false);

    const upgradeRes = await request(http)
      .post(`/api/platform/tenants/${tenantId}/subscription`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        plan_code: 'PRO',
        reason: 'Upgrade comercial aprobado por cierre de piloto',
      })
      .expect(200);

    expect(upgradeRes.body.snapshot.planCode).toBe('PRO');

    // 5. Overrides: reject core.*, grant gateable, reject duplicate, revoke
    await request(http)
      .post(`/api/platform/tenants/${tenantId}/overrides`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        capability_key: 'core.sales',
        value_json: { included: false },
        expires_at: new Date(Date.now() + 86400000).toISOString(),
        reason: 'No debe permitirse',
      })
      .expect(400);

    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const grantRes = await request(http)
      .post(`/api/platform/tenants/${tenantId}/overrides`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        capability_key: 'limits.terminals',
        value_json: { limit: 10 },
        expires_at: expiresAt,
        reason: 'Evento temporal de fin de semana',
      })
      .expect(201);

    const overrideId = grantRes.body.override.overrideId as string;
    expect(grantRes.body.snapshot.limits['limits.terminals']).toBe(10);

    // Duplicate active override -> 409
    await request(http)
      .post(`/api/platform/tenants/${tenantId}/overrides`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        capability_key: 'limits.terminals',
        value_json: { limit: 12 },
        expires_at: expiresAt,
        reason: 'Duplicado',
      })
      .expect(409);

    const revokeRes = await request(http)
      .post(`/api/platform/tenants/${tenantId}/overrides/${overrideId}/revoke`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ reason: 'Evento finalizado' })
      .expect(200);

    expect(revokeRes.body.revoked.overrideId).toBe(overrideId);

    // 6. Audit history
    const historyRes = await request(http)
      .get(
        `/api/platform/tenants/${tenantId}/entitlement-history?change_type=plan`,
      )
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(historyRes.body.items.length).toBeGreaterThanOrEqual(2);
    expect(historyRes.body.items[0].actor).toBe(platformEmail);

    // 7. Cross-tenant security: newly provisioned OWNER gets 403 on all control-plane routes
    const ownerLoginRes = await request(http)
      .post('/api/identity/login')
      .send({
        email: 'carlos@laloma.ni',
        pass: 'OwnerPassword#2026!',
        tenantSlug: 'cafe-la-loma',
      })
      .expect(201);

    const ownerToken = ownerLoginRes.body.access_token as string;

    await request(http)
      .get('/api/platform/tenants')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);

    await request(http)
      .post('/api/platform/tenants')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Auto Tenant',
        owner_name: 'Hacker',
        owner_email: 'hacker@laloma.ni',
        owner_password: 'OwnerPassword#2026!',
        owner_pin: '123456',
        plan_code: 'PRO',
      })
      .expect(403);

    await request(http)
      .post(`/api/platform/tenants/${tenantId}/subscription`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ plan_code: 'PRO', reason: 'Self upgrade' })
      .expect(403);

    await request(http)
      .post(`/api/platform/tenants/${tenantId}/overrides`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        capability_key: 'limits.terminals',
        value_json: { limit: 99 },
        expires_at: expiresAt,
        reason: 'Self override',
      })
      .expect(403);

    // 8. Tenant read-only "Mi plan" endpoints return 200 for OWNER
    const tenantSnapshotRes = await request(http)
      .get('/api/tenant/entitlements')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(tenantSnapshotRes.body.planCode).toBe('PRO');

    const tenantQuotasRes = await request(http)
      .get('/api/tenant/entitlements/quotas')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(tenantQuotasRes.body.owner_accounts.used).toBe(1);
    expect(tenantQuotasRes.body.terminals.grace_window_days).toBe(30);

    await request(http)
      .get('/api/tenant/entitlement-overrides')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
  });

  it('supports diacritic-aware slug availability, explicit collision rejection, status toggle, and platform linking codes (#883)', async () => {
    const http = app.getHttpServer() as Parameters<typeof request>[0];

    // 1. Live slug availability check transliterates Spanish diacritics
    const availRes = await request(http)
      .get('/api/platform/tenants/slug-availability')
      .query({ slug: 'Casa del Café' })
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(availRes.body).toEqual({
      slug: 'casa-del-cafe',
      available: true,
      conflict_tenant_name: null,
    });

    // 2. Provision tenant with Spanish diacritics (ñ + accent) -> clean ASCII slug
    const createRes = await request(http)
      .post('/api/platform/tenants')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        name: 'La Cabaña del Café',
        owner_name: 'María López',
        owner_email: 'maria@cabana.ni',
        owner_password: 'OwnerPassword#2026!',
        owner_pin: '654321',
        plan_code: 'OPERACION',
      })
      .expect(201);

    const tenantId = createRes.body.tenant.id as string;
    expect(createRes.body.tenant.slug).toBe('la-cabana-del-cafe');

    // 3. Slug availability now reports unavailable with conflict tenant name
    const takenRes = await request(http)
      .get('/api/platform/tenants/slug-availability')
      .query({ slug: 'la-cabana-del-cafe' })
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(takenRes.body).toEqual({
      slug: 'la-cabana-del-cafe',
      available: false,
      conflict_tenant_name: 'La Cabaña del Café',
    });

    // 4. Duplicate slug on manual provisioning fails with 409 Conflict (never silent -2)
    await request(http)
      .post('/api/platform/tenants')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        name: 'Otra Cabaña',
        slug: 'la-cabana-del-cafe',
        owner_name: 'Pedro Ruiz',
        owner_email: 'pedro@otracabana.ni',
        owner_password: 'OwnerPassword#2026!',
        owner_pin: '112233',
        plan_code: 'ESENCIAL',
      })
      .expect(409);

    // 5. Invalid slug that normalizes to empty fails with 400 Bad Request
    await request(http)
      .post('/api/platform/tenants')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        name: 'Negocio Valido',
        slug: '!!!',
        owner_name: 'Ana Gómez',
        owner_email: 'ana@valido.ni',
        owner_password: 'OwnerPassword#2026!',
        owner_pin: '445566',
        plan_code: 'ESENCIAL',
      })
      .expect(400);

    // 6. Toggle tenant active/suspended status
    const suspendRes = await request(http)
      .patch(`/api/platform/tenants/${tenantId}/status`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        is_active: false,
        reason: 'Suspensión temporal por falta de pago',
      })
      .expect(200);

    expect(suspendRes.body.is_active).toBe(false);

    const detailSuspendedRes = await request(http)
      .get(`/api/platform/tenants/${tenantId}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    expect(detailSuspendedRes.body.tenant.is_active).toBe(false);

    const reactivateRes = await request(http)
      .patch(`/api/platform/tenants/${tenantId}/status`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        is_active: true,
        reason: 'Pago confirmado por operador',
      })
      .expect(200);

    expect(reactivateRes.body.is_active).toBe(true);

    // 7. Generate and list terminal linking codes from Platform Control Plane, then claim via POS pre-auth seam
    const codeRes = await request(http)
      .post(`/api/platform/tenants/${tenantId}/linking-codes`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ expiry_minutes: 30 })
      .expect(201);

    const linkingCode = codeRes.body.code as string;
    expect(linkingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(codeRes.body.tenant_id).toBe(tenantId);
    expect(codeRes.body.slug).toBe('la-cabana-del-cafe');

    const listCodesRes = await request(http)
      .get(`/api/platform/tenants/${tenantId}/linking-codes`)
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(listCodesRes.body.items.length).toBeGreaterThanOrEqual(1);
    expect(listCodesRes.body.items[0].status).toBe('ACTIVE');

    const claimRes = await request(http)
      .post('/api/onboarding/activation/link')
      .send({
        code: linkingCode,
        deviceId: 'POS-TERM-CABANA-01',
      })
      .expect(200);

    expect(claimRes.body.tenantId).toBe(tenantId);
    expect(claimRes.body.slug).toBe('la-cabana-del-cafe');
    expect(claimRes.body.deviceId).toBe('POS-TERM-CABANA-01');
  });
});
