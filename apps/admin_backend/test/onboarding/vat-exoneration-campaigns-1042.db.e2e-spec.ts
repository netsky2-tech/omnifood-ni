import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import * as ExcelJS from 'exceljs';
import type { App } from 'supertest/types';

import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import { createIdentityJwtConfigProvider } from '../support/identity-jwt-test.fixture';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { TenantBrandAsset } from '../../src/modules/tenant/entities/tenant-brand-asset.entity';
import {
  User,
  UserRole,
} from '../../src/modules/identity/entities/user.entity';
import { SecurityProfile } from '../../src/modules/identity/entities/security-profile.entity';
import { JWT_TOKEN_TYPES } from '../../src/modules/identity/security/jwt-token.types';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { AuthoritativeCurrentUserGuard } from '../../src/modules/identity/guards/authoritative-current-user.guard';
import { CurrentUserAuthorizationService } from '../../src/modules/identity/services/current-user-authorization.service';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { PermissionsGuard } from '../../src/modules/identity/guards/permissions.guard';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import {
  SystemParametersConfig,
  SystemParametersConfigActiveView,
} from '../../src/modules/inventory/entities/system-parameters-config.entity';
import { FiscalConfigRevision } from '../../src/modules/onboarding/entities/fiscal-config-revision.entity';
import { VatExonerationCampaign } from '../../src/modules/onboarding/entities/vat-exoneration-campaign.entity';
import { VatExonerationCampaignController } from '../../src/modules/onboarding/controllers/vat-exoneration-campaign.controller';
import { VatExonerationCampaignService } from '../../src/modules/onboarding/services/vat-exoneration-campaign.service';
import { FiscalConfigVersionService } from '../../src/modules/onboarding/services/fiscal-config-version.service';
import {
  FISCAL_PARAM_KEYS,
  FiscalRegime,
} from '../../src/modules/onboarding/services/fiscal-setup.service';
import { Invoice } from '../../src/modules/sales/entities/invoice.entity';
import { InvoiceItem } from '../../src/modules/sales/entities/invoice-item.entity';
import { Payment } from '../../src/modules/sales/entities/payment.entity';
import { InvoiceItemModifier } from '../../src/modules/sales/entities/invoice-item-modifier.entity';
import { Insumo } from '../../src/modules/inventory/entities/insumo.entity';
import { UomConversion } from '../../src/modules/inventory/entities/uom-conversion.entity';
import { Product } from '../../src/modules/inventory/entities/product.entity';
import { ProductInventoryMappingVersion } from '../../src/modules/inventory/entities/product-inventory-mapping-version.entity';
import { ReportsController } from '../../src/modules/sales/controllers/reports.controller';
import { VetExonerationReportService } from '../../src/modules/sales/services/vet-exoneration-report.service';
import { SalesReportsService } from '../../src/modules/sales/services/sales-reports.service';
import { FiscalReportsService } from '../../src/modules/sales/services/fiscal-reports.service';
import { SalesExportService } from '../../src/modules/sales/services/sales-export.service';
import {
  REPORTS_PER_TENANT_LIMIT,
  REPORT_THROTTLE_TTL_MS,
  TENANT_REPORT_THROTTLER_NAME,
} from '../../src/modules/sales/security/report-throttle.config';

const postgresConnection = {
  host: process.env.DB_HOST?.trim() ?? '127.0.0.1',
  port: Number(process.env.DB_PORT?.trim() ?? 5432),
  username: process.env.DB_USERNAME?.trim() ?? 'postgres',
  password: process.env.DB_PASSWORD?.trim() ?? 'postgres',
  database: process.env.DB_DATABASE?.trim() ?? 'omnifood',
};

const jwtSecret = 'test-only-jwt-secret-with-at-least-thirty-two-bytes';

const ENTITIES = [
  Tenant,
  TenantBrandAsset,
  User,
  SecurityProfile,
  SystemParametersConfig,
  SystemParametersConfigActiveView,
  FiscalConfigRevision,
  VatExonerationCampaign,
  Invoice,
  InvoiceItem,
  InvoiceItemModifier,
  Payment,
  Insumo,
  UomConversion,
  Product,
  ProductInventoryMappingVersion,
];

describe('VAT Exoneration Campaigns & VET Report (#1042, real PG + NOSUPERUSER NOBYPASSRLS)', () => {
  jest.setTimeout(240000);

  let app: INestApplication<App>;
  let jwtService: JwtService;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let admin: DataSource;
  let runtimeDataSource: DataSource;
  let fiscalConfigVersionService: FiscalConfigVersionService;

  const tenantGeneralId = randomUUID();
  const tenantGeneralPricesExclId = randomUUID();
  const tenantCuotaFijaId = randomUUID();
  const ownerGeneralId = randomUUID();
  const cashierGeneralId = randomUUID();
  const ownerExclId = randomUUID();
  const ownerCuotaId = randomUUID();

  function createToken(
    userId: string,
    tenantId: string,
    role: UserRole = UserRole.OWNER,
  ): string {
    return jwtService.sign(
      {
        sub: userId,
        email: `${role.toLowerCase()}@test.local`,
        tenant_id: tenantId,
        role,
        is_active: true,
        token_type: JWT_TOKEN_TYPES.ACCESS,
        security_version: 1,
      },
      {
        secret: jwtSecret,
        issuer: 'omnifood-admin',
        audience: 'omnifood-pos',
        expiresIn: '1h',
      },
    );
  }

  const auth = (
    tenantId: string,
    role: UserRole = UserRole.OWNER,
    userId = tenantId === tenantGeneralId
      ? role === UserRole.CASHIER
        ? cashierGeneralId
        : ownerGeneralId
      : tenantId === tenantGeneralPricesExclId
        ? ownerExclId
        : ownerCuotaId,
  ) => {
    const token = createToken(userId, tenantId, role);
    return {
      get: (url: string) =>
        request(app.getHttpServer())
          .get(url)
          .set('Authorization', `Bearer ${token}`),
      post: (url: string) =>
        request(app.getHttpServer())
          .post(url)
          .set('Authorization', `Bearer ${token}`),
      patch: (url: string) =>
        request(app.getHttpServer())
          .patch(url)
          .set('Authorization', `Bearer ${token}`),
      delete: (url: string) =>
        request(app.getHttpServer())
          .delete(url)
          .set('Authorization', `Bearer ${token}`),
    };
  };

  async function seedFiscalParams(
    tenantId: string,
    userId: string,
    regime: FiscalRegime,
    pricesIncludeTax: boolean,
  ): Promise<void> {
    const taxRate = regime === FiscalRegime.REGIMEN_GENERAL ? 0.15 : 0.0;
    const entries: Array<[string, unknown]> = [
      [FISCAL_PARAM_KEYS.FISCAL_REGIME, regime],
      [FISCAL_PARAM_KEYS.TAX_RATE_IVA, taxRate],
      [FISCAL_PARAM_KEYS.PRICES_INCLUDE_TAX, pricesIncludeTax],
    ];
    for (const [key, value] of entries) {
      await admin.query(
        `INSERT INTO sys_parametros_config
           (tenant_id, param_key, param_value, version, is_active, created_by)
         VALUES ($1, $2, $3::jsonb, 1, true, $4)`,
        [tenantId, key, JSON.stringify(value), userId],
      );
    }
  }

  beforeAll(async () => {
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'vat_exoneration_campaigns',
        'fiscal_config_revisions',
        'invoices',
      ],
    });

    admin = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema: fixture.schema,
      synchronize: false,
      logging: false,
      extra: {
        allowExitOnIdle: true,
        options: `-c search_path=${fixture.schema},public`,
      },
    });
    await admin.initialize();

    await admin.query(
      `INSERT INTO tenants (id, name, slug, ruc)
       VALUES ($1, $2, $3, $4), ($5, $6, $7, $8), ($9, $10, $11, $12)`,
      [
        tenantGeneralId,
        'Café Sol Managua',
        normalizeTenantSlug(`cafe-sol-${fixture.schema}`),
        'J0310000104201',
        tenantGeneralPricesExclId,
        'Bistro Excluyente',
        normalizeTenantSlug(`bistro-excl-${fixture.schema}`),
        'J0310000104202',
        tenantCuotaFijaId,
        'Kiosco Cuota Fija',
        normalizeTenantSlug(`kiosco-cf-${fixture.schema}`),
        'J0310000104203',
      ],
    );

    await admin.query(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, role, is_active, security_version)
       VALUES
         ($1, $2, 'Owner General', 'owner-gen@test.local', 'hash', 'OWNER', true, 1),
         ($3, $2, 'Cashier General', 'cashier-gen@test.local', 'hash', 'CASHIER', true, 1),
         ($4, $5, 'Owner Excl', 'owner-excl@test.local', 'hash', 'OWNER', true, 1),
         ($6, $7, 'Owner Cuota', 'owner-cf@test.local', 'hash', 'OWNER', true, 1)`,
      [
        ownerGeneralId,
        tenantGeneralId,
        cashierGeneralId,
        ownerExclId,
        tenantGeneralPricesExclId,
        ownerCuotaId,
        tenantCuotaFijaId,
      ],
    );

    await seedFiscalParams(
      tenantGeneralId,
      ownerGeneralId,
      FiscalRegime.REGIMEN_GENERAL,
      true,
    );
    await seedFiscalParams(
      tenantGeneralPricesExclId,
      ownerExclId,
      FiscalRegime.REGIMEN_GENERAL,
      false,
    );
    await seedFiscalParams(
      tenantCuotaFijaId,
      ownerCuotaId,
      FiscalRegime.CUOTA_FIJA,
      true,
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          {
            name: TENANT_REPORT_THROTTLER_NAME,
            ttl: REPORT_THROTTLE_TTL_MS,
            limit: REPORTS_PER_TENANT_LIMIT,
          },
        ]),
        TypeOrmModule.forRoot({
          type: 'postgres',
          ...postgresConnection,
          username: fixture.runtimeRoleName,
          password: fixture.runtimeRolePassword,
          entities: ENTITIES,
          synchronize: false,
          extra: {
            allowExitOnIdle: true,
            options: `-c search_path=${fixture.schema},public`,
          },
        }),
        TypeOrmModule.forFeature([
          Tenant,
          TenantBrandAsset,
          User,
          SecurityProfile,
          SystemParametersConfig,
          SystemParametersConfigActiveView,
          FiscalConfigRevision,
          VatExonerationCampaign,
          Invoice,
        ]),
      ],
      controllers: [VatExonerationCampaignController, ReportsController],
      providers: [
        VatExonerationCampaignService,
        FiscalConfigVersionService,
        VetExonerationReportService,
        { provide: SalesReportsService, useValue: {} },
        { provide: FiscalReportsService, useValue: {} },
        { provide: SalesExportService, useValue: {} },
        AuthGuard,
        AuthoritativeCurrentUserGuard,
        CurrentUserAuthorizationService,
        RolesGuard,
        PermissionsGuard,
        Reflector,
        JwtService,
        TenantInterceptor,
        createIdentityJwtConfigProvider(),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    jwtService = app.get(JwtService);
    runtimeDataSource = app.get(DataSource);
    fiscalConfigVersionService = app.get(FiscalConfigVersionService);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (admin?.isInitialized) await admin.destroy();
    await fixture.close();
  });

  describe('Auth & RBAC (401 / 403)', () => {
    it('returns 401 without token on campaign CRUD and VET report', async () => {
      await request(app.getHttpServer())
        .get('/onboarding/fiscal-exoneration-campaigns')
        .expect(401);

      await request(app.getHttpServer())
        .get(
          '/sales/reports/vet-exoneration?startDate=2027-03-24&endDate=2027-03-28',
        )
        .expect(401);
    });

    it('returns 403 for CASHIER role on campaign CRUD and VET report', async () => {
      await auth(tenantGeneralId, UserRole.CASHIER)
        .get('/onboarding/fiscal-exoneration-campaigns')
        .expect(403);

      await auth(tenantGeneralId, UserRole.CASHIER)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'Acuerdo 01-2027',
          startsAt: '2027-03-24',
          endsAt: '2027-03-28',
          vetEnrollmentConfirmed: true,
        })
        .expect(403);

      await auth(tenantGeneralId, UserRole.CASHIER)
        .get(
          '/sales/reports/vet-exoneration?startDate=2027-03-24&endDate=2027-03-28',
        )
        .expect(403);
    });
  });

  describe('Campaign CRUD, Validations, RLS & Fiscal Payload Sync', () => {
    let createdId = '';

    it('rejects Cuota Fija tenant with NOT_ELIGIBLE_TAX_REGIME (400)', async () => {
      const res = await auth(tenantCuotaFijaId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'Acuerdo MHCP-INTUR-DGI 01-2027',
          startsAt: '2027-03-24',
          endsAt: '2027-03-28',
          vetEnrollmentConfirmed: true,
        })
        .expect(400);

      expect((res.body as { code?: string }).code).toBe(
        'NOT_ELIGIBLE_TAX_REGIME',
      );
    });

    it('rejects vetEnrollmentConfirmed=false, empty acuerdo, >200 acuerdo, and inverted dates (400)', async () => {
      await auth(tenantGeneralId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'Acuerdo 01-2027',
          startsAt: '2027-03-24',
          endsAt: '2027-03-28',
          vetEnrollmentConfirmed: false,
        })
        .expect(400);

      await auth(tenantGeneralId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: '   ',
          startsAt: '2027-03-24',
          endsAt: '2027-03-28',
          vetEnrollmentConfirmed: true,
        })
        .expect(400);

      await auth(tenantGeneralId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'A'.repeat(201),
          startsAt: '2027-03-24',
          endsAt: '2027-03-28',
          vetEnrollmentConfirmed: true,
        })
        .expect(400);

      await auth(tenantGeneralId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'Acuerdo 01-2027',
          startsAt: '2027-03-28',
          endsAt: '2027-03-24',
          vetEnrollmentConfirmed: true,
        })
        .expect(400);
    });

    it('creates, lists, updates, rejects overlap, and soft-deletes while syncing FiscalConfigSnapshot', async () => {
      const beforeSnapshot =
        await fiscalConfigVersionService.getFiscalConfigSnapshot(
          tenantGeneralId,
        );
      expect(beforeSnapshot.vatExonerationCampaigns).toEqual([]);

      const createRes = await auth(tenantGeneralId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial:
            'Acuerdo Interinstitucional MHCP-INTUR-DGI 01-2027',
          startsAt: '2027-03-24',
          endsAt: '2027-03-28',
          vetEnrollmentConfirmed: true,
        })
        .expect(201);

      const created = createRes.body as {
        id: string;
        acuerdoMinisterial: string;
        startsAt: string;
        endsAt: string;
        isActive: boolean;
      };
      createdId = created.id;
      expect(created.isActive).toBe(true);
      // Managua UTC-6 bounds: 2027-03-24 00:00-06:00 = 06:00Z, 2027-03-29 00:00-06:00 = 06:00Z
      expect(created.startsAt).toBe('2027-03-24T06:00:00.000Z');
      expect(created.endsAt).toBe('2027-03-29T06:00:00.000Z');

      const afterCreateSnapshot =
        await fiscalConfigVersionService.getFiscalConfigSnapshot(
          tenantGeneralId,
        );
      expect(afterCreateSnapshot.configVersion.revision).toBeGreaterThan(
        beforeSnapshot.configVersion.revision,
      );
      expect(afterCreateSnapshot.configVersion.fingerprint).not.toBe(
        beforeSnapshot.configVersion.fingerprint,
      );
      expect(afterCreateSnapshot.vatExonerationCampaigns).toEqual([
        {
          id: createdId,
          acuerdoMinisterial:
            'Acuerdo Interinstitucional MHCP-INTUR-DGI 01-2027',
          startsAt: '2027-03-24T06:00:00.000Z',
          endsAt: '2027-03-29T06:00:00.000Z',
        },
      ]);

      // Overlapping campaign must fail with CAMPAIGN_OVERLAP (400)
      const overlapRes = await auth(tenantGeneralId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'Acuerdo Duplicado',
          startsAt: '2027-03-26',
          endsAt: '2027-03-30',
          vetEnrollmentConfirmed: true,
        })
        .expect(400);
      expect((overlapRes.body as { code?: string }).code).toBe(
        'CAMPAIGN_OVERLAP',
      );

      // Adjacent non-overlapping campaign starting on 2027-03-29 succeeds
      const adjacentRes = await auth(tenantGeneralId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'Acuerdo Pascua 02-2027',
          startsAt: '2027-03-29',
          endsAt: '2027-03-30',
          vetEnrollmentConfirmed: true,
        })
        .expect(201);
      const adjacentId = (adjacentRes.body as { id: string }).id;

      // Update first campaign's agreement — and prove the revision bumps
      // on PATCH too (D2: every campaign mutation records a revision).
      const afterCreateRevision =
        afterCreateSnapshot.configVersion.revision;
      const patchRes = await auth(tenantGeneralId)
        .patch(`/onboarding/fiscal-exoneration-campaigns/${createdId}`)
        .send({
          acuerdoMinisterial: 'Acuerdo MHCP-INTUR-DGI 01-2027 (Modificado)',
        })
        .expect(200);
      expect(
        (patchRes.body as { acuerdoMinisterial: string }).acuerdoMinisterial,
      ).toBe('Acuerdo MHCP-INTUR-DGI 01-2027 (Modificado)');

      const afterPatchSnapshot =
        await fiscalConfigVersionService.getFiscalConfigSnapshot(
          tenantGeneralId,
        );
      expect(afterPatchSnapshot.configVersion.revision).toBeGreaterThan(
        afterCreateRevision,
      );
      expect(afterPatchSnapshot.configVersion.fingerprint).not.toBe(
        afterCreateSnapshot.configVersion.fingerprint,
      );
      const afterPatchRevision = afterPatchSnapshot.configVersion.revision;

      // Soft-delete adjacent campaign
      const delRes = await auth(tenantGeneralId)
        .delete(`/onboarding/fiscal-exoneration-campaigns/${adjacentId}`)
        .expect(200);
      expect((delRes.body as { isActive: boolean }).isActive).toBe(false);

      // Row still exists in DB (soft delete)
      const dbRows: Array<{ is_active: boolean }> = await admin.query(
        `SELECT is_active FROM vat_exoneration_campaigns WHERE id = $1`,
        [adjacentId],
      );
      expect(dbRows).toHaveLength(1);
      expect(dbRows[0].is_active).toBe(false);

      // Deactivated campaign is removed from fiscal snapshot — and the
      // revision bumps on DELETE (soft delete) too.
      const afterDeleteSnapshot =
        await fiscalConfigVersionService.getFiscalConfigSnapshot(
          tenantGeneralId,
        );
      expect(afterDeleteSnapshot.configVersion.revision).toBeGreaterThan(
        afterPatchRevision,
      );
      expect(afterDeleteSnapshot.vatExonerationCampaigns).toHaveLength(1);
      expect(afterDeleteSnapshot.vatExonerationCampaigns?.[0].id).toBe(
        createdId,
      );
    });

    it('enforces FORCED RLS isolation across tenants and without tenant context', async () => {
      // Tenant B cannot see, patch, or delete Tenant A's campaign
      const listExcl = await auth(tenantGeneralPricesExclId)
        .get('/onboarding/fiscal-exoneration-campaigns')
        .expect(200);
      expect(listExcl.body).toEqual([]);

      await auth(tenantGeneralPricesExclId)
        .patch(`/onboarding/fiscal-exoneration-campaigns/${createdId}`)
        .send({ acuerdoMinisterial: 'Hijack' })
        .expect(404);

      await auth(tenantGeneralPricesExclId)
        .delete(`/onboarding/fiscal-exoneration-campaigns/${createdId}`)
        .expect(404);

      // Direct query on NOSUPERUSER NOBYPASSRLS connection scoped to another tenant returns 0 rows
      const otherTenantRows: unknown[] = await runtimeDataSource.transaction(
        async (mgr) => {
          await mgr.query(`SELECT set_config('app.tenant_id', $1, true)`, [
            tenantCuotaFijaId,
          ]);
          return mgr.query(`SELECT id FROM vat_exoneration_campaigns`);
        },
      );
      expect(otherTenantRows).toEqual([]);
    });

    it('orders fiscal payload campaigns by startsAt ASC when created out of order', async () => {
      const before =
        await fiscalConfigVersionService.getFiscalConfigSnapshot(
          tenantGeneralPricesExclId,
        );
      expect(before.vatExonerationCampaigns).toEqual([]);

      // Created FIRST but starting LATER (non-overlapping windows).
      const laterRes = await auth(tenantGeneralPricesExclId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'Acuerdo Fiestas Patrias 02-2027',
          startsAt: '2027-09-14',
          endsAt: '2027-09-16',
          vetEnrollmentConfirmed: true,
        })
        .expect(201);
      const laterId = (laterRes.body as { id: string }).id;

      const earlierRes = await auth(tenantGeneralPricesExclId)
        .post('/onboarding/fiscal-exoneration-campaigns')
        .send({
          acuerdoMinisterial: 'Acuerdo Verano 01-2027',
          startsAt: '2027-05-01',
          endsAt: '2027-05-05',
          vetEnrollmentConfirmed: true,
        })
        .expect(201);
      const earlierId = (earlierRes.body as { id: string }).id;

      const snapshot =
        await fiscalConfigVersionService.getFiscalConfigSnapshot(
          tenantGeneralPricesExclId,
        );
      expect(
        (snapshot.vatExonerationCampaigns ?? []).map((c) => c.id),
      ).toEqual([earlierId, laterId]);

      // Leave the tenant without active campaigns for the VET report cases.
      await auth(tenantGeneralPricesExclId)
        .delete(`/onboarding/fiscal-exoneration-campaigns/${earlierId}`)
        .expect(200);
      await auth(tenantGeneralPricesExclId)
        .delete(`/onboarding/fiscal-exoneration-campaigns/${laterId}`)
        .expect(200);
    });
  });

  describe('VET Exoneration Report (GET /api/sales/reports/vet-exoneration)', () => {
    beforeAll(async () => {
      // Seed invoices for tenantGeneralId (pricesIncludeTax = true, 15% IVA)
      // Range tested: 2027-03-24 .. 2027-03-28 Managua
      //   => [2027-03-24T06:00:00.000Z, 2027-03-29T06:00:00.000Z)
      const insertInvoice = async (params: {
        tenantId: string;
        userId: string;
        number: string;
        createdAt: string;
        subtotal: number;
        totalTax: number;
        total: number;
        globalTaxOverride: boolean;
        isCanceled?: boolean;
        customerName?: string | null;
        customerTaxId?: string | null;
      }): Promise<string> => {
        const invoiceId = randomUUID();
        await admin.query(
          `INSERT INTO invoices
             (id, tenant_id, invoice_number, created_at, user_id, subtotal, total_tax, total,
              is_canceled, payment_status, payment_condition, global_tax_override, type,
              customer_name, customer_tax_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'paid', 'CONTADO', $10, 'regular', $11, $12)`,
          [
            invoiceId,
            params.tenantId,
            params.number,
            params.createdAt,
            params.userId,
            params.subtotal,
            params.totalTax,
            params.total,
            params.isCanceled ?? false,
            params.globalTaxOverride,
            params.customerName ?? null,
            params.customerTaxId ?? null,
          ],
        );
        return invoiceId;
      };

      // 1. Last non-canceled invoice BEFORE range (2027-03-23 23:59:59 Managua = 2027-03-24T05:59:59Z)
      await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00099',
        createdAt: '2027-03-24T05:59:59.000Z',
        subtotal: 100,
        totalTax: 15,
        total: 115,
        globalTaxOverride: false,
      });

      // 2. Canceled invoice even closer to start (2027-03-24T05:59:59.500Z) — must be IGNORED
      await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00100',
        createdAt: '2027-03-24T05:59:59.500Z',
        subtotal: 200,
        totalTax: 30,
        total: 230,
        globalTaxOverride: false,
        isCanceled: true,
      });

      // 3. First exonerated invoice at exact start (2027-03-24 00:00:00 Managua = 06:00:00Z)
      //    pricesIncludeTax = true: C$ 115.00 catalog => exonerated VAT = C$ 15.00
      //    (its UUID is captured as the credit note's provenance origin.)
      const originF00101Id = await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00101',
        createdAt: '2027-03-24T06:00:00.000Z',
        subtotal: 115,
        totalTax: 0,
        total: 115,
        globalTaxOverride: true,
        customerName: 'Turista Uno',
        customerTaxId: '001-010190-0001A',
      });

      // 4. Non-exempt invoice inside range (must NOT be in exonerated list)
      await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00102',
        createdAt: '2027-03-25T18:00:00.000Z',
        subtotal: 100,
        totalTax: 15,
        total: 115,
        globalTaxOverride: false,
      });

      // 5. Canceled exonerated invoice inside range (must be IGNORED)
      await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00103',
        createdAt: '2027-03-26T18:00:00.000Z',
        subtotal: 230,
        totalTax: 0,
        total: 230,
        globalTaxOverride: true,
        isCanceled: true,
      });

      // 6. Last exonerated invoice at 2027-03-28 23:59:59 Managua = 2027-03-29T05:59:59Z
      //    pricesIncludeTax = true: C$ 230.00 catalog => exonerated VAT = C$ 30.00
      await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00104',
        createdAt: '2027-03-29T05:59:59.000Z',
        subtotal: 230,
        totalTax: 0,
        total: 230,
        globalTaxOverride: true,
      });

      // 7. Exonerated invoice at exact exclusive end (2027-03-29 00:00:00 Managua = 06:00:00Z) — OUTSIDE range
      await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00105',
        createdAt: '2027-03-29T06:00:00.000Z',
        subtotal: 115,
        totalTax: 0,
        total: 115,
        globalTaxOverride: true,
      });

      // Seed for tenantGeneralPricesExclId (pricesIncludeTax = false, 15% IVA)
      // C$ 100.00 pre-tax => exonerated VAT = C$ 15.00
      await insertInvoice({
        tenantId: tenantGeneralPricesExclId,
        userId: ownerExclId,
        number: 'B-00001',
        createdAt: '2027-03-25T18:00:00.000Z',
        subtotal: 100,
        totalTax: 0,
        total: 100,
        globalTaxOverride: true,
      });

      // 8. Credit note with global_tax_override = true INSIDE range — must be
      //    EXCLUDED from the exonerated list/total (D6: only non-canceled
      //    REGULAR invoices; a credit note reverses inventory discharge, it
      //    is never a VET-exonerated sale).
      await admin.query(
        `INSERT INTO invoices
           (id, tenant_id, invoice_number, created_at, user_id, subtotal, total_tax, total,
            is_canceled, payment_status, payment_condition, global_tax_override, type,
            customer_name, origin_invoice_id, refund_reason_code, refund_reason_policy,
            authorized_by_user_id, authorized_by_role)
         VALUES ($1, $2, 'CN-00001', '2027-03-27T18:00:00.000Z', $3, 115, 0, 115,
                 false, 'paid', 'CONTADO', true, 'creditNote', 'Cliente Devolucion',
                 '${originF00101Id}', 'DEVOLUCION', 'FINANCIAL_ONLY', $4, 'owner')`,
        [randomUUID(), tenantGeneralId, ownerGeneralId, ownerGeneralId],
      );

      // #1042 A1 numeric cases — separate 2027-04-01..02 Managua range so the
      // existing 2027-03 range totals stay untouched. pricesIncludeTax=true.
      const insertInvoiceItem = async (params: {
        invoiceId: string;
        lineTotal: number;
        originalTaxRate: number;
      }) => {
        await admin.query(
          `INSERT INTO invoice_items
             (id, tenant_id, invoice_id, product_id, product_name, quantity, unit_price,
              original_tax_rate, applied_tax_rate, tax_amount, total, discount)
           VALUES ($1, $2, $3, $4, 'Producto Exonerado', 1, $5, $6, 0, 0, $5, 0)`,
          [
            randomUUID(),
            tenantGeneralId,
            params.invoiceId,
            randomUUID(),
            params.lineTotal,
            params.originalTaxRate,
          ],
        );
      };

      // Single line C$115.00 charged -> exonerated VAT C$15.00
      const singleLineInvoiceId = await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00106',
        createdAt: '2027-04-01T18:00:00.000Z',
        subtotal: 115,
        totalTax: 0,
        total: 115,
        globalTaxOverride: true,
      });
      await insertInvoiceItem({
        invoiceId: singleLineInvoiceId,
        lineTotal: 115,
        originalTaxRate: 0.15,
      });

      // Two lines of C$10.00 charged -> per line round2(10/1.15)=8.70 ->
      // 1.30 + 1.30 = C$2.60 (document-level extraction would drift to 2.61)
      const multiLineInvoiceId = await insertInvoice({
        tenantId: tenantGeneralId,
        userId: ownerGeneralId,
        number: 'F-00107',
        createdAt: '2027-04-02T18:00:00.000Z',
        subtotal: 20,
        totalTax: 0,
        total: 20,
        globalTaxOverride: true,
      });
      await insertInvoiceItem({
        invoiceId: multiLineInvoiceId,
        lineTotal: 10,
        originalTaxRate: 0.15,
      });
      await insertInvoiceItem({
        invoiceId: multiLineInvoiceId,
        lineTotal: 10,
        originalTaxRate: 0.15,
      });
    });

    it('exports exact CSV with Managua boundaries, excluded canceled rows, and NIO total (pricesIncludeTax=true)', async () => {
      const res = await auth(tenantGeneralId)
        .get(
          '/sales/reports/vet-exoneration?startDate=2027-03-24&endDate=2027-03-28&format=csv',
        )
        .expect(200);

      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain(
        'reporte-vet-exoneracion-2027-03-24-a-2027-03-28.csv',
      );

      const csv = res.text;
      expect(csv).toContain('Café Sol Managua');
      expect(csv).toContain('J0310000104201');
      expect(csv).toContain('Acuerdo MHCP-INTUR-DGI 01-2027 (Modificado)');
      expect(csv).toContain('"Ultima factura antes de la feria","F-00099"');
      expect(csv).toContain('"Primera factura exonerada del rango","F-00101"');
      expect(csv).toContain('"Ultima factura exonerada del rango","F-00104"');
      expect(csv).toContain('"Total IVA exonerado (NIO)","","","45.00"');

      // Included exonerated rows
      expect(csv).toContain(
        '"F-00101","2027-03-24 00:00:00","Turista Uno","001-010190-0001A","115.00","115.00","15.00"',
      );
      expect(csv).toContain(
        '"F-00104","2027-03-28 23:59:59","CONSUMIDOR FINAL","","230.00","230.00","30.00"',
      );

      // Excluded rows (canceled, non-exempt, out-of-range)
      expect(csv).not.toContain('F-00100');
      expect(csv).not.toContain('F-00102');
      expect(csv).not.toContain('F-00103');
      expect(csv).not.toContain('F-00105');
    });

    it('exports valid XLSX workbook with exact VET summary and NIO total', async () => {
      const res = await auth(tenantGeneralId)
        .get(
          '/sales/reports/vet-exoneration?startDate=2027-03-24&endDate=2027-03-28&format=xlsx',
        )
        .buffer(true)
        .parse((resStream, callback) => {
          const chunks: Buffer[] = [];
          resStream.on('data', (chunk: Buffer) => chunks.push(chunk));
          resStream.on('end', () => callback(null, Buffer.concat(chunks)));
        })
        .expect(200);

      expect(res.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(
        new Uint8Array(res.body as Buffer) as unknown as ExcelJS.Buffer,
      );
      const sheet = workbook.getWorksheet('Reporte VET');
      expect(sheet).toBeDefined();

      const values: string[] = [];
      sheet.eachRow((row) => {
        const cells = Array.isArray(row.values) ? row.values.slice(1) : [];
        values.push(
          cells
            .map((v) =>
              typeof v === 'string' ||
              typeof v === 'number' ||
              typeof v === 'boolean'
                ? String(v)
                : JSON.stringify(v ?? ''),
            )
            .join('|'),
        );
      });
      const joined = values.join('\n');
      expect(joined).toContain('Ultima factura antes de la feria|F-00099');
      expect(joined).toContain('Primera factura exonerada del rango|F-00101');
      expect(joined).toContain('Ultima factura exonerada del rango|F-00104');
      expect(joined).toContain('Total IVA exonerado (NIO)|||45');
    });

    it('computes exact exonerated VAT NIO for pricesIncludeTax=false (C$100 -> C$15)', async () => {
      const res = await auth(tenantGeneralPricesExclId)
        .get(
          '/sales/reports/vet-exoneration?startDate=2027-03-24&endDate=2027-03-28&format=csv',
        )
        .expect(200);

      expect(res.text).toContain(
        '"B-00001","2027-03-25 12:00:00","CONSUMIDOR FINAL","","100.00","100.00","15.00"',
      );
      expect(res.text).toContain('"Total IVA exonerado (NIO)","","","15.00"');
    });

    it('excludes a credit note with global_tax_override=true inside the range (D6)', async () => {
      const res = await auth(tenantGeneralId)
        .get(
          '/sales/reports/vet-exoneration?startDate=2027-03-24&endDate=2027-03-28&format=csv',
        )
        .expect(200);

      // The credit note never appears in the exonerated list...
      expect(res.text).not.toContain('CN-00001');
      // ...and its VAT never leaks into the exonerated total.
      expect(res.text).toContain('"Total IVA exonerado (NIO)","","","45.00"');
    });

    it('rejects inverted, impossible and malformed date ranges with 400 (B1)', async () => {
      // Inverted range -> 400 (ReportingPeriodValidationError -> BadRequest).
      await auth(tenantGeneralId)
        .get(
          '/sales/reports/vet-exoneration?startDate=2027-03-28&endDate=2027-03-24',
        )
        .expect(400);

      // Impossible calendar date -> 400 (2026-02-30 does not exist).
      await auth(tenantGeneralId)
        .get(
          '/sales/reports/vet-exoneration?startDate=2026-02-30&endDate=2026-02-28',
        )
        .expect(400);

      // Malformed input -> 400 at the DTO (strict YYYY-MM-DD), never a 200
      // with a full-range report.
      await auth(tenantGeneralId)
        .get(
          '/sales/reports/vet-exoneration?startDate=not-a-date&endDate=2027-03-24',
        )
        .expect(400);
    });

    it('mirrors InvoiceFiscalCalculator per-line IVA extraction for pricesIncludeTax=true (A1)', async () => {
      const res = await auth(tenantGeneralId)
        .get(
          '/sales/reports/vet-exoneration?startDate=2027-04-01&endDate=2027-04-02&format=csv',
        )
        .expect(200);

      // Single line C$115.00 -> implied base round2(115/1.15) = 100 -> 15.00
      expect(res.text).toContain(
        '"F-00106","2027-04-01 12:00:00","CONSUMIDOR FINAL","","115.00","115.00","15.00"',
      );
      // Two lines of C$10.00 -> per line round2(10/1.15) = 8.70 ->
      // 1.30 + 1.30 = 2.60 (document-level extraction would drift to 2.61).
      expect(res.text).toContain(
        '"F-00107","2027-04-02 12:00:00","CONSUMIDOR FINAL","","20.00","20.00","2.60"',
      );
      expect(res.text).toContain('"Total IVA exonerado (NIO)","","","17.60"');
    });
  });
});
