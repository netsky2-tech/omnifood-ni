import { randomUUID } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { LoyaltyController } from '../../src/modules/loyalty/controllers/loyalty.controller';
import { LoyaltyService } from '../../src/modules/loyalty/services/loyalty.service';
import { TicketPaidHandler } from '../../src/modules/loyalty/services/ticket-paid.handler';
import { LegacyClassificationService } from '../../src/modules/loyalty/services/legacy-classification.service';
import { LoyaltyProgramBackfillService } from '../../src/modules/loyalty/services/loyalty-program-backfill.service';
import { LoyaltyProfitAwareService } from '../../src/modules/loyalty/services/loyalty-profit-aware.service';
import { RedemptionService } from '../../src/modules/loyalty/services/redemption.service';
import { LoyaltyLedgerService } from '../../src/modules/loyalty/services/loyalty-ledger.service';
import { TypeOrmInventoryCostQueryAdapter } from '../../src/modules/loyalty/services/inventory-cost-query.adapter';
import { INVENTORY_COST_QUERY_PORT } from '../../src/modules/loyalty/domain/inventory-cost-query.port';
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
import {
  CustomerPointTransaction,
  PointTransactionType,
} from '../../src/modules/customers/entities/customer-point-transaction.entity';
import { Product } from '../../src/modules/inventory/entities/product.entity';
import { Customer } from '../../src/modules/customers/entities/customer.entity';
import { Tenant } from '../../src/modules/tenant/entities/tenant.entity';
import { UserRole } from '../../src/modules/identity/entities/user.entity';
import { AuthGuard } from '../../src/modules/identity/guards/auth.guard';
import { RolesGuard } from '../../src/modules/identity/guards/roles.guard';
import { TenantInterceptor } from '../../src/core/database/rls.interceptor';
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

describe('LoyaltyProfitAware (Real DB E2E)', () => {
  // The migration-built fixture runs the full migration set (~10s).
  jest.setTimeout(180000);

  const jwtSecret = 'test-only-jwt-secret-with-at-least-thirty-two-bytes';
  let app: INestApplication;
  let jwtService: JwtService;
  let entitlementsFixture: EntitlementsFixture;
  let dataSource: DataSource;
  let schema: string;
  let fixture: Awaited<ReturnType<typeof createMigrationBuiltSchemaFixture>>;
  let tenantAId: string;
  let tenantBId: string;
  let customerAId: string;

  beforeAll(async () => {
    // ENT-03 (issue #984): LoyaltyController is class-level
    // @RequireCapability('loyalty'); both tenants that make HTTP requests
    // must really resolve as entitled (PRO), so the tenant-B isolation case
    // still reaches the handler and gets its handler-level 404.
    entitlementsFixture = await openEntitlementsFixture();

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
        'products',
        'loyalty_programs',
        'loyalty_rewards',
        'customer_point_transactions',
        'customer_loyalty_account_projection',
      ],
    });
    schema = fixture.schema;
    const bootstrap = new DataSource({
      type: 'postgres',
      ...postgresConnection,
      schema,
      extra: {
        max: 2,
        allowExitOnIdle: true,
        options: `-c search_path=${schema},public`,
      },
    });
    await bootstrap.initialize();

    tenantAId = randomUUID();
    tenantBId = randomUUID();

    await seedActiveSubscription(
      entitlementsFixture.dataSource,
      tenantAId,
      'PRO',
    );
    await seedActiveSubscription(
      entitlementsFixture.dataSource,
      tenantBId,
      'PRO',
    );
    await bootstrap.query(
      `INSERT INTO "${schema}".tenants (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6)`,
      [
        tenantAId,
        'Tenant A',
        'tenant-a-e2e',
        tenantBId,
        'Tenant B',
        'tenant-b-e2e',
      ],
    );

    customerAId = randomUUID();
    await bootstrap.query(
      `INSERT INTO "${schema}".customers (id, tenant_id, name) VALUES ($1, $2, $3)`,
      [customerAId, tenantAId, 'Alice'],
    );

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
        Product,
        LoyaltyProgram,
        RewardDefinition,
        CustomerPointTransaction,
        CustomerLoyaltyAccountProjection,
        Customer,
        Tenant,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    await bootstrap.destroy();

    const programRepo = dataSource.getRepository(LoyaltyProgram);
    const rewardRepo = dataSource.getRepository(RewardDefinition);
    const txRepo = dataSource.getRepository(CustomerPointTransaction);
    const projRepo = dataSource.getRepository(CustomerLoyaltyAccountProjection);
    const custRepo = dataSource.getRepository(Customer);

    const costAdapter = new TypeOrmInventoryCostQueryAdapter(dataSource);
    const profitAwareService = new LoyaltyProfitAwareService(
      rewardRepo,
      programRepo,
      txRepo,
      costAdapter,
      dataSource,
    );
    const loyaltyService = new LoyaltyService(
      programRepo,
      rewardRepo,
      projRepo,
      custRepo,
      dataSource,
    );

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        JwtModule.register({ secret: jwtSecret }),
      ],
      controllers: [LoyaltyController],
      providers: [
        { provide: LoyaltyService, useValue: loyaltyService },
        { provide: LoyaltyProfitAwareService, useValue: profitAwareService },
        { provide: TicketPaidHandler, useValue: { handle: jest.fn() } },
        {
          provide: LoyaltyProgramBackfillService,
          useValue: {
            previewBackfill: jest.fn(),
            commitBackfill: jest.fn(),
          },
        },
        {
          provide: LegacyClassificationService,
          useValue: {
            ensureLegacyProgram: jest.fn(),
            classifyLegacyTransactions: jest.fn(),
          },
        },
        {
          provide: RedemptionService,
          useValue: {
            createRedemptionIntent: jest.fn(),
            consolidateRedemption: jest.fn(),
            voidIntent: jest.fn(),
            reverseTicketLoyalty: jest.fn(),
          },
        },
        {
          provide: LoyaltyLedgerService,
          useValue: {
            appendTransaction: jest.fn(),
            rebuildProjection: jest.fn(),
          },
        },
        { provide: INVENTORY_COST_QUERY_PORT, useValue: costAdapter },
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
  });

  afterAll(async () => {
    if (app) await app.close();
    await closeEntitlementsFixture(entitlementsFixture);
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    if (fixture) await fixture.close();
  });

  function createToken(tenantId: string, role: UserRole): string {
    return signIdentityJwtAccessToken(jwtService, {
      sub: `user-${role.toLowerCase()}-${tenantId}`,
      email: `${role.toLowerCase()}@example.com`,
      role,
      tenant_id: tenantId,
    });
  }

  it('performs full E2E HTTP GET /loyalty/rewards/:rewardId/profit-aware with real DB data', async () => {
    const productRepo = dataSource.getRepository(Product);
    const programRepo = dataSource.getRepository(LoyaltyProgram);
    const rewardRepo = dataSource.getRepository(RewardDefinition);
    const txRepo = dataSource.getRepository(CustomerPointTransaction);

    // 1. Create real product with sellPrice=150 and averageCost=60.
    // Migrated products carries `uom varchar NOT NULL` with no DB default,
    // so the fixture supplies the unit of measure explicitly.
    const product = await productRepo.save({
      tenant_id: tenantAId,
      name: 'Special Combo',
      uom: 'UND',
      sellPrice: 150.0,
      averageCost: 60.0,
      stock: 25.0,
    });

    // 2. Create real loyalty program. The migrated loyalty_programs carries
    // `earning_rule`/`eligibility_rule` jsonb NOT NULL with no DB default,
    // so the fixture supplies empty rules explicitly.
    const program = await programRepo.save({
      tenant_id: tenantAId,
      name: 'E2E Program',
      program_type: LoyaltyProgramType.SPEND_POINTS,
      status: LoyaltyProgramStatus.ACTIVE,
      earning_rule: {},
      eligibility_rule: {},
    });

    // 3. Create real FREE_PRODUCT reward (quantity 2)
    const reward = await rewardRepo.save({
      tenant_id: tenantAId,
      loyalty_program_id: program.id,
      name: '2x Special Combo',
      reward_type: RewardType.FREE_PRODUCT,
      cost_units: 80,
      benefit_config: { productId: product.id, quantity: 2 },
      status: RewardStatus.ACTIVE,
    });

    const asOf = new Date('2026-09-02T12:00:00.000Z');

    // 4. Seed EARN transaction in real DB: C$15,000 qualified sales.
    // The migrated ledger requires EARN rows to carry ticket_id
    // (ck_loyalty_tx_type_semantics) and an idempotency_key for EVERY row
    // (ck_loyalty_tx_v1_shape_residual).
    await txRepo.save({
      tenant_id: tenantAId,
      customer_id: customerAId,
      loyalty_program_id: program.id,
      ticket_id: 'e2e-pa-earn-ticket',
      transaction_type: PointTransactionType.EARN,
      units: 1500,
      idempotency_key: 'e2e-pa-earn-idem',
      occurred_at: new Date('2026-08-20T12:00:00Z'),
      commercial_snapshot: { earningBaseNio: 15000 },
    });

    // 5. Seed REDEEM transaction in real DB: 1 redemption of this reward.
    // REDEEM rows require ticket_id (ck_loyalty_tx_type_semantics) and an
    // idempotency_key (ck_loyalty_tx_v1_shape_residual).
    await txRepo.save({
      tenant_id: tenantAId,
      customer_id: customerAId,
      loyalty_program_id: program.id,
      reward_id: reward.id,
      ticket_id: 'e2e-pa-redeem-ticket',
      transaction_type: PointTransactionType.REDEEM,
      units: -80,
      idempotency_key: 'e2e-pa-redeem-idem',
      occurred_at: new Date('2026-08-22T12:00:00Z'),
      commercial_snapshot: {
        rewardType: 'FREE_PRODUCT',
        rewardProductId: product.id,
        rewardQuantity: 2,
        estimatedUnitCostNioAtRedemption: 60,
      },
    });

    // 6. Make HTTP request with Owner token
    const token = createToken(tenantAId, UserRole.OWNER);
    const res = await request(app.getHttpServer())
      .get(
        `/loyalty/rewards/${reward.id}/profit-aware?as_of=${asOf.toISOString()}`,
      )
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);

    const body = res.body;
    expect(body.rewardId).toBe(reward.id);
    expect(body.programId).toBe(program.id);
    expect(body.window.label).toBe('LAST_30_DAYS');

    // Product retail price = 150
    expect(body.retailPriceNio.status).toBe('AVAILABLE');
    expect(body.retailPriceNio.value).toBe(150);

    // Product CPP = 60
    expect(body.estimatedCppNio.status).toBe('AVAILABLE');
    expect(body.estimatedCppNio.value).toBe(60);

    // Reward cost = 60 * 2 = 120
    expect(body.estimatedRewardCostNio.status).toBe('AVAILABLE');
    expect(body.estimatedRewardCostNio.value).toBe(120);

    // Qualified sales = 15,000
    expect(body.qualifiedSalesNio.status).toBe('AVAILABLE');
    expect(body.qualifiedSalesNio.value).toBe(15000);

    // Incentive cost in window = 60 * 2 = 120
    expect(body.estimatedIncentiveCostInWindowNio.status).toBe('AVAILABLE');
    expect(body.estimatedIncentiveCostInWindowNio.value).toBe(120);

    // Effective incentive rate = 120 / 15,000 * 100 = 0.80%
    expect(body.effectiveIncentiveRatePct.status).toBe('AVAILABLE');
    expect(body.effectiveIncentiveRatePct.value).toBe(0.8);

    // 7. Verify RBAC: CASHIER is forbidden (403)
    const cashierToken = createToken(tenantAId, UserRole.CASHIER);
    const cashierRes = await request(app.getHttpServer())
      .get(`/loyalty/rewards/${reward.id}/profit-aware`)
      .set('Authorization', `Bearer ${cashierToken}`);
    expect(cashierRes.status).toBe(403);

    // 8. Verify Tenant isolation: Tenant B cannot access Tenant A reward (404)
    const tenantBToken = createToken(tenantBId, UserRole.OWNER);
    const tenantBRes = await request(app.getHttpServer())
      .get(`/loyalty/rewards/${reward.id}/profit-aware`)
      .set('Authorization', `Bearer ${tenantBToken}`);
    expect(tenantBRes.status).toBe(404);
  });
});
