import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { LoyaltyController } from '../../src/modules/loyalty/controllers/loyalty.controller';
import { CustomersController } from '../../src/modules/customers/controllers/customers.controller';
import { LoyaltyService } from '../../src/modules/loyalty/services/loyalty.service';
import { CustomersService } from '../../src/modules/customers/services/customers.service';
import { TicketPaidHandler } from '../../src/modules/loyalty/services/ticket-paid.handler';
import { LegacyClassificationService } from '../../src/modules/loyalty/services/legacy-classification.service';
import { LoyaltyProgramBackfillService } from '../../src/modules/loyalty/services/loyalty-program-backfill.service';
import { LoyaltyProfitAwareService } from '../../src/modules/loyalty/services/loyalty-profit-aware.service';
import { RedemptionService } from '../../src/modules/loyalty/services/redemption.service';
import { LoyaltyLedgerService } from '../../src/modules/loyalty/services/loyalty-ledger.service';
import {
  LoyaltyProgram,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
} from '../../src/modules/loyalty/entities/loyalty-program.entity';
import {
  RewardDefinition,
  RewardStatus,
  RewardType,
} from '../../src/modules/loyalty/entities/reward-definition.entity';
import { CustomerLoyaltyAccountProjection } from '../../src/modules/loyalty/entities/customer-loyalty-account-projection.entity';
import { CustomerPointTransaction } from '../../src/modules/customers/entities/customer-point-transaction.entity';
import { Product } from '../../src/modules/inventory/entities/product.entity';
import { Customer } from '../../src/modules/customers/entities/customer.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
import { INVENTORY_COST_QUERY_PORT } from '../../src/modules/loyalty/domain/inventory-cost-query.port';
import { normalizeTenantSlug } from '../../src/modules/tenant/tenant-slug';
import {
  createIdentityJwtConfigProvider,
  signIdentityJwtAccessToken,
} from '../support/identity-jwt-test.fixture';
import { createMigrationBuiltSchemaFixture } from '../support/migration-built-schema.helper';
import {
  closeEntitlementsFixture,
  ENTITLEMENTS_TEST_DATA_SOURCE,
  entitlementsServiceProvider,
  openEntitlementsFixture,
  seedActiveSubscription,
  type EntitlementsFixture,
} from '../support/entitlements-fixture';

const postgresConnection = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: Number(process.env.DB_PORT ?? '5432'),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_DATABASE ?? 'omnifood',
};

describe('Loyalty Cutover & Writers E2E (LV1.7A / M7 & M8 Real PostgreSQL)', () => {
  // The migration-built fixture runs the full migration set (~10s).
  jest.setTimeout(180000);

  const jwtSecret = 'test-only-jwt-secret-with-at-least-thirty-two-bytes';
  let app: INestApplication;
  let jwtService: JwtService;
  let dataSource: DataSource;
  let schema: string;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;

  // Migrated columns are uuid: the tenant id must be a real UUID used
  // consistently by seeding, JWT claims, and every assertion.
  const tenantId = randomUUID();
  let customerId: string;
  let programId: string;
  let rewardId: string;

  let ownerToken: string;
  let cashierToken: string;
  let entitlementsFixture: EntitlementsFixture;

  beforeAll(async () => {
    // ENT-03 (issue #984): LoyaltyController is class-level
    // @RequireCapability('loyalty') — the tenant must really resolve as
    // entitled through the real resolver against the fixture's contract
    // tables.
    entitlementsFixture = await openEntitlementsFixture();
    await seedActiveSubscription(
      entitlementsFixture.dataSource,
      tenantId,
      'PRO',
    );

    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = jwtSecret;
    process.env.JWT_ISSUER = 'omnifood-admin';
    process.env.JWT_AUDIENCE = 'omnifood-pos';
    process.env.JWT_ACCESS_TTL_SECONDS = '3600';
    process.env.JWT_REFRESH_TTL_SECONDS = '604800';
    process.env.JWT_CLOCK_TOLERANCE_SECONDS = '5';
    process.env.JWT_ALGORITHM = 'HS256';

    // Schema comes from the real migration set (issue #955): no hand-copied
    // CREATE TABLE. The suite names the tables it depends on and the helper
    // fails in setup if a migration stops creating them.
    fixture = await createMigrationBuiltSchemaFixture({
      requiredTables: [
        'tenants',
        'customers',
        'loyalty_programs',
        'loyalty_rewards',
        'customer_point_transactions',
        'customer_loyalty_account_projection',
        'products',
      ],
    });
    schema = fixture.schema;

    dataSource = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema,
      extra: {
        max: 2,
        allowExitOnIdle: true,
        options: `-c search_path=${schema},public`,
      },
      entities: [
        Tenant,
        Customer,
        LoyaltyProgram,
        RewardDefinition,
        CustomerPointTransaction,
        CustomerLoyaltyAccountProjection,
        Product,
      ],
      synchronize: false,
    });
    await dataSource.initialize();

    const progRepo = dataSource.getRepository(LoyaltyProgram);
    const rewardRepo = dataSource.getRepository(RewardDefinition);
    const projRepo = dataSource.getRepository(CustomerLoyaltyAccountProjection);
    const txRepo = dataSource.getRepository(CustomerPointTransaction);
    const custRepo = dataSource.getRepository(Customer);
    const tenantRepo = dataSource.getRepository(Tenant);

    await tenantRepo.save({
      id: tenantId,
      name: 'Cutover E2E Tenant',
      slug: normalizeTenantSlug('Cutover E2E Tenant'),
      is_active: true,
    });

    const customer = await custRepo.save({
      tenant_id: tenantId,
      name: 'Cutover Carlos',
      points_balance: 0,
      is_active: true,
    });
    customerId = customer.id;

    const program = await progRepo.save({
      tenant_id: tenantId,
      name: 'Cutover Program',
      program_type: LoyaltyProgramType.SPEND_POINTS,
      status: LoyaltyProgramStatus.ACTIVE,
      earning_rule: { pointsPerBlock: 1, spendBlockNio: 10 },
      eligibility_rule: {},
    });
    programId = program.id;

    const reward = await rewardRepo.save({
      tenant_id: tenantId,
      loyalty_program_id: programId,
      name: 'Cutover Free Soda',
      reward_type: RewardType.FREE_PRODUCT,
      cost_units: 20,
      benefit_config: { productId: 'prod-soda' },
      status: RewardStatus.ACTIVE,
    });
    rewardId = reward.id;

    const ledgerService = new LoyaltyLedgerService(
      txRepo,
      projRepo,
      dataSource,
    );
    const loyaltyService = new LoyaltyService(
      progRepo,
      rewardRepo,
      projRepo,
      custRepo,
      dataSource,
    );
    const ticketPaidHandler = new TicketPaidHandler(
      progRepo,
      custRepo,
      ledgerService,
      dataSource,
    );
    const legacyClassificationService = new LegacyClassificationService(
      progRepo,
      txRepo,
      projRepo,
      custRepo,
      dataSource,
    );
    const redemptionService = new RedemptionService(
      progRepo,
      rewardRepo,
      custRepo,
      txRepo,
      ledgerService,
      loyaltyService,
      dataSource,
    );
    const profitAwareService = new LoyaltyProfitAwareService(
      rewardRepo,
      progRepo,
      txRepo,
      {
        getCurrentEstimatedCostAndPrice: jest.fn().mockResolvedValue({
          status: 'AVAILABLE',
          estimatedCppNio: 10,
          canonicalBasePriceNio: 25,
        }),
      },
      dataSource,
    );
    const customersService = new CustomersService(custRepo, txRepo, dataSource);

    // Initial seed: 100 units in customer account. The migrated ledger
    // requires EARN rows to carry ticket_id (ck_loyalty_tx_type_semantics);
    // it uses its own ticket, distinct from the redemption ticket below.
    await ledgerService.appendTransaction({
      tenantId,
      customerId,
      loyaltyProgramId: programId,
      ticketId: 'seed-cutover-earn',
      transactionType: 'EARN',
      units: 100,
      idempotencyKey: `seed:${tenantId}:${customerId}`,
      origin: 'POS',
      occurredAt: new Date(),
    });

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({ secret: jwtSecret }),
      ],
      controllers: [LoyaltyController, CustomersController],
      providers: [
        { provide: LoyaltyService, useValue: loyaltyService },
        { provide: LoyaltyProfitAwareService, useValue: profitAwareService },
        { provide: TicketPaidHandler, useValue: ticketPaidHandler },
        {
          provide: LoyaltyProgramBackfillService,
          useValue: {
            previewBackfill: jest.fn(),
            commitBackfill: jest.fn(),
          },
        },
        {
          provide: LegacyClassificationService,
          useValue: legacyClassificationService,
        },
        { provide: RedemptionService, useValue: redemptionService },
        { provide: LoyaltyLedgerService, useValue: ledgerService },
        { provide: CustomersService, useValue: customersService },
        {
          provide: INVENTORY_COST_QUERY_PORT,
          useValue: { getProductCostHistory: jest.fn() },
        },
        AuthGuard,
        RolesGuard,
        Reflector,
        JwtService,
        TenantInterceptor,
        createIdentityJwtConfigProvider(),
        {
          provide: ENTITLEMENTS_TEST_DATA_SOURCE,
          useValue: entitlementsFixture.dataSource,
        },
        entitlementsServiceProvider(),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    jwtService = moduleRef.get<JwtService>(JwtService);
    await app.init();

    ownerToken = signIdentityJwtAccessToken(jwtService, {
      sub: randomUUID(),
      email: 'owner@omnifood.ni',
      role: UserRole.OWNER,
      tenant_id: tenantId,
    });

    cashierToken = signIdentityJwtAccessToken(jwtService, {
      sub: randomUUID(),
      email: 'cashier@omnifood.ni',
      role: UserRole.CASHIER,
      tenant_id: tenantId,
    });
  });

  afterAll(async () => {
    if (app) await app.close();
    await closeEntitlementsFixture(entitlementsFixture);
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    if (fixture) await fixture.close();
  });

  describe('Redemption HTTP Workflow (LV1.7A / M7)', () => {
    let intentId: string;
    const ticketId = 'ticket-e2e-cutover-01';

    it('POST /loyalty/redemptions/intent — Cashier creates intent (does not debit balance yet)', async () => {
      const res = await request(app.getHttpServer())
        .post('/loyalty/redemptions/intent')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          customerId,
          ticketId,
          loyaltyProgramId: programId,
          rewardId,
        })
        .expect(201);

      expect(res.body.id).toBeDefined();
      expect(res.body.status).toBe('PENDING');
      expect(res.body.application.costUnits).toBe(20);
      intentId = res.body.id;

      // Verify balance is STILL 100 (Intent does NOT consume units!)
      const balRes = await request(app.getHttpServer())
        .get(`/loyalty/customers/${customerId}/balance?program_id=${programId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      expect(balRes.body.balanceUnits).toBe(100);
    });

    it('POST /loyalty/redemptions/consolidate — Cashier consolidates intent at ticket PAID', async () => {
      const res = await request(app.getHttpServer())
        .post('/loyalty/redemptions/consolidate')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          intentId,
          snapshot: {
            tenantId,
            branchId: 'branch-main',
            terminalId: 'pos-term-01',
            ticketId,
            customerId,
            paidAt: new Date(),
            lines: [],
          },
        })
        .expect(201);

      expect(res.body.alreadyConsolidated).toBe(false);
      expect(res.body.redeemTransaction).toBeDefined();
      expect(res.body.redeemTransaction.units).toBe(-20);

      // Verify projection is now 100 - 20 = 80
      const balRes = await request(app.getHttpServer())
        .get(`/loyalty/customers/${customerId}/balance?program_id=${programId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      expect(balRes.body.balanceUnits).toBe(80);
    });

    it('POST /loyalty/reversals — Cashier triggers ticket void reversal compensations', async () => {
      const res = await request(app.getHttpServer())
        .post('/loyalty/reversals')
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          ticketId,
          customerId,
        })
        .expect(201);

      expect(res.body.processed).toBe(1);
      expect(res.body.reversals[0].units).toBe(20); // Compensated +20

      // Verify projection is restored back to 100
      const balRes = await request(app.getHttpServer())
        .get(`/loyalty/customers/${customerId}/balance?program_id=${programId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      expect(balRes.body.balanceUnits).toBe(100);
    });
  });

  describe('Manual Adjustment RBAC (LV1.7A & AV-10)', () => {
    it('rejects Cashier with 403 on POST /loyalty/customers/:id/adjust', async () => {
      await request(app.getHttpServer())
        .post(`/loyalty/customers/${customerId}/adjust`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          loyaltyProgramId: programId,
          units: 10,
          reason: 'Cashier trying to adjust points',
        })
        .expect(403);
    });

    it('allows Owner on POST /loyalty/customers/:id/adjust and records audit provenance', async () => {
      const res = await request(app.getHttpServer())
        .post(`/loyalty/customers/${customerId}/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          loyaltyProgramId: programId,
          units: -25,
          reason: 'Owner corrected miscredited points',
        })
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.transaction.units).toBe(-25);
      expect(res.body.transaction.origin).toBe('CLOUD');

      // Verify balance is now 100 - 25 = 75
      const balRes = await request(app.getHttpServer())
        .get(`/loyalty/customers/${customerId}/balance?program_id=${programId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      expect(balRes.body.balanceUnits).toBe(75);
    });

    it('rejects Cashier with 403 on legacy POST /customers/:id/points/adjust', async () => {
      await request(app.getHttpServer())
        .post(`/customers/${customerId}/points/adjust`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          points_delta: 10,
          reason: 'Cashier trying legacy adjust',
        })
        .expect(403);
    });

    it('allows Owner on POST /customers/:id/points/adjust and updates ledger + projection', async () => {
      const res = await request(app.getHttpServer())
        .post(`/customers/${customerId}/points/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          points_delta: 25,
          loyalty_program_id: programId,
          reason: 'Owner legacy compensation',
        })
        .expect(201);

      expect(res.body.transaction.points).toBe(25);
      expect(res.body.transaction.units).toBe(25);

      // Verify projection is now 75 + 25 = 100
      const balRes = await request(app.getHttpServer())
        .get(`/loyalty/customers/${customerId}/balance?program_id=${programId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      expect(balRes.body.balanceUnits).toBe(100);
    });
  });
});
